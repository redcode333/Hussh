import type { JudgeLabel } from '../../shared/judge.ts';
import type { DeviceSummary, Notice } from '../../shared/types.ts';

/** HTTPS only, except for a server on this machine. Returns the base URL or null. */
export function serverUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  return url.origin;
}

export class ServerError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ServerError(body.error ?? `The server answered ${response.status}`, response.status);
  return body as T;
}

const json = (body: unknown, token?: string): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const auth = (token: string): RequestInit => ({ headers: { authorization: `Bearer ${token}` } });

export const register = (base: string, body: { enrolmentCode: string; deviceName: string; osUserHash: string }) =>
  call<{ token: string }>(`${base}/v1/devices/register`, json(body));

/** Null when the server says the cached copy is still current. */
export async function fetchCached(url: string, token: string, etag?: string): Promise<{ etag: string; body: unknown } | null> {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, ...(etag ? { 'if-none-match': etag } : {}) },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 304) return null;
  if (!response.ok) throw new ServerError(`The server answered ${response.status}`, response.status);
  return { etag: response.headers.get('etag') ?? '', body: (await response.json()) as unknown };
}

export const fetchSummary = (base: string, token: string, since: string) =>
  call<Omit<DeviceSummary, 'syncedAt' | 'offline'>>(`${base}/v1/me/summary?since=${encodeURIComponent(since)}`, auth(token));

export const fetchNotices = async (base: string, token: string): Promise<Notice[]> =>
  (await call<{ notices: Notice[] }>(`${base}/v1/notices`, auth(token))).notices;

export const askJudge = (base: string, token: string, maskedText: string) =>
  // The server gives the model 4 seconds, twice.
  call<{ labels: JudgeLabel[] }>(`${base}/v1/judge`, json({ maskedText }, token), 10_000);

export const sendEvent = (base: string, token: string, event: unknown) =>
  call<{ id: string }>(`${base}/v1/events`, json(event, token));
