import type { Notice } from '../../shared/types.ts';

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

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The server answered ${response.status}`);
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

export const fetchPolicy = (base: string, token: string) =>
  call<{ fingerprintSalt: string }>(`${base}/v1/policy`, auth(token));

export const fetchNotices = async (base: string, token: string): Promise<Notice[]> =>
  (await call<{ notices: Notice[] }>(`${base}/v1/notices`, auth(token))).notices;

export const sendEvent = (base: string, token: string, event: unknown) =>
  call<{ id: string }>(`${base}/v1/events`, json(event, token));
