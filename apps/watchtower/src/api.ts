/** The server's admin API. The session is an httpOnly cookie; changes carry the CSRF token. */
import type { JudgeInput, JudgeProvider, Policy, TrustEntry } from '../../../server/src/services/schemas.ts';

export type { JudgeInput, JudgeProvider, Policy, TrustEntry };

/** The key itself never comes back: only whether one is set, and its end. */
export interface JudgeSettings {
  provider: JudgeProvider;
  model: string;
  baseUrl: string;
  enabled: boolean;
  apiKey: 'set' | 'not set';
  apiKeyLast4?: string;
  defaults: Record<JudgeProvider, { model: string; baseUrl: string }>;
}
export type JudgeTest = { ok: true; model: string; ms: number } | { ok: false; error: string };

export type TermCategory = 'customer' | 'project' | 'codename' | 'person';
export interface WordInput {
  term: string;
  category: TermCategory | null;
}
export interface CompanyWords {
  version: number;
  updatedAt: string | null;
  terms: WordInput[];
}

export type Status = 'open' | 'watching' | 'closed';
export type Action = 'request-key-rotation' | 'nudge' | 'approve-cleaned' | 'mark-expected' | 'close' | 'reopen' | 'open-investigation';
export type Range = 'week' | 'month';

export interface CaseView {
  id: string;
  kind: 'whispers' | 'event';
  pseudonymousUser: string;
  destination: string;
  assets: string[];
  status: Status;
  expected: boolean;
  score: number;
  shared: number;
  total: number;
  createdAt: string;
  updatedAt: string;
  team: string;
  trigger: 'whispers' | 'held' | 'blocked' | 'exception' | 'allowed' | 'cleaned';
  eventKind: 'paste' | 'file' | 'agent' | 'exception';
  findingTypes: string[];
  account: 'company' | 'consumer' | 'personal' | 'unknown';
}

export interface LogData {
  kind?: string;
  action?: string;
  score?: number;
  pseudonymousUser?: string;
  destination?: string | { app: string; domain: string };
  findings?: (string | { type: string })[];
  reason?: string;
  maskedPreview?: string;
  /** Categories the context judge named. */
  judge?: (string | { category: string })[];
  /** A file cleaned in the drop zone, not sent anywhere. */
  file?: { type: string; size: string; before: number; counts: Record<string, number> };
  /** A held tool call, or a count of allowed ones. Never their input. */
  agent?: { tool?: string; counts: Record<string, number>; calls?: Record<string, number> };
  note?: string;
  caseId?: string;
  changed?: string;
  route?: string;
  types?: string[];
  /** When it happened on the laptop, which may have been offline until later. */
  ts?: string;
}

export interface TimelineItem {
  id: string;
  type: string;
  receivedAt: string;
  data: LogData;
}
export interface CaseDetail extends CaseView {
  timeline: TimelineItem[];
}
export interface LogRow extends TimelineItem {
  seq: number;
}
export interface Identity {
  pseudonymousUser: string;
  devices: { name: string; team: string; registeredAt: string }[];
}
export interface Stats {
  exposure: number;
  total: number;
  allowed: number;
  cleaned: number;
  held: number;
  blocked: number;
  delta: number;
  /** Cleaned in the drop zone, not sent anywhere: apart from pastes. */
  filesCleaned: number;
}
export interface Asset {
  name: string;
  criticality: number;
  pieces: { name: string; kind: string; pattern?: string }[];
  furthest: { shared: number; destination: string } | null;
}
export interface NewTool {
  match: string;
  name: string;
  firstSeen: string;
  retention: string;
  trainsOnInputs: 'yes' | 'no' | 'unknown';
  exposure: number;
  people: number;
  pastes: number;
  topScore: number;
}
export interface Verification {
  ok: boolean;
  count: number;
  firstBrokenId: string | null;
  brokenAnchor: string | null;
}
export interface Anchor {
  date: string;
  count: number;
  hash: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createApi(fetcher: typeof fetch = (input, init) => fetch(input, init)) {
  let csrf = '';
  let signedOut = (): void => {};

  async function call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method !== 'GET' && csrf) headers['x-csrf-token'] = csrf;
    let reply: Response;
    try {
      reply = await fetcher(path, { method, headers, credentials: 'same-origin', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch {
      throw new ApiError(0, 'Cannot reach the server.');
    }
    const json = (await reply.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!reply.ok || json === null) {
      // A wrong password is also a 401, but there was no session to lose.
      if (reply.status === 401 && path !== '/v1/admin/login') signedOut();
      throw new ApiError(reply.status, json?.error ?? `The server answered ${reply.status}.`);
    }
    return json;
  }

  const get = <T>(path: string) => call<T>('GET', path);

  return {
    onSignedOut: (listener: () => void): void => {
      signedOut = listener;
    },
    async login(password: string): Promise<void> {
      csrf = (await call<{ csrfToken: string }>('POST', '/v1/admin/login', { password })).csrfToken;
    },
    /** After a reload the cookie is still there; this fetches its CSRF token. */
    async session(): Promise<void> {
      csrf = (await get<{ csrfToken: string }>('/v1/admin/session')).csrfToken;
    },
    async logout(): Promise<void> {
      await call('POST', '/v1/admin/logout', {});
      csrf = '';
    },
    stats: (range: Range) => get<Stats>(`/v1/stats?range=${range}`),
    cases: async () => (await get<{ cases: CaseView[] }>('/v1/cases')).cases,
    caseDetail: (id: string) => get<CaseDetail>(`/v1/cases/${id}`),
    act: (id: string, action: Action, note?: string) =>
      call<{ case: CaseView; auditId: string; identity?: Identity }>('POST', `/v1/cases/${id}/actions`, { action, ...(note ? { note } : {}) }),
    assets: async () => (await get<{ assets: Asset[] }>('/v1/assets')).assets,
    newTools: async () => (await get<{ tools: NewTool[] }>('/v1/tools/new')).tools,
    org: () => get<{ devices: number; teams: string[] }>('/v1/org'),
    policy: () => get<Policy & { version: number }>('/v1/policy'),
    /** The version is the server's to set, so one that came with the policy is left out. */
    savePolicy(policy: Policy & { version?: number }) {
      const body = { ...policy };
      delete body.version;
      return call<Policy & { version: number }>('PUT', '/v1/policy', body);
    },
    trust: async () => (await get<{ entries: TrustEntry[] }>('/v1/trust')).entries,
    saveTrust: async (entries: TrustEntry[]) => (await call<{ entries: TrustEntry[] }>('PUT', '/v1/trust', { entries })).entries,
    verify: () => get<Verification>('/v1/audit/verify'),
    anchors: async () => (await get<{ anchors: (Anchor | null)[] }>('/v1/audit/anchors')).anchors,
    log: async () => (await get<{ events: LogRow[] }>('/v1/audit/events?limit=100')).events,
    judge: () => get<JudgeSettings>('/v1/settings/judge'),
    saveJudge: (settings: JudgeInput) => call<JudgeSettings>('PUT', '/v1/settings/judge', settings),
    testJudge: () => call<JudgeTest>('POST', '/v1/settings/judge/test', {}),
    words: () => get<CompanyWords>('/v1/company-words'),
    addWords: (terms: WordInput[]) => call<{ added: number; skipped: string[] }>('POST', '/v1/company-words', { terms }),
    removeWords: (terms: string[]) => call<{ removed: number }>('POST', '/v1/company-words/remove', { terms }),
    enrolment: async () => (await get<{ code: string }>('/v1/admin/enrolment')).code,
  };
}

export type Api = ReturnType<typeof createApi>;
