/**
 * The island's side of Agent Guard: a server on 127.0.0.1 that the Claude Code
 * hook asks before a tool runs. Only this user can read the token it wants.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { userInfo } from 'node:os';
import { dirname } from 'node:path';
import { detect, mask, type CompanyList } from '@hussh/engine';
import { NO_AGENT, type AgentLine, type AgentView } from '../../../shared/agent.ts';
import { decide, type ToolCall, type Verdict } from './rules.ts';

export const AGENT_PORT = 47821;
const AGENT = 'Claude Code';
const SCORE = { critical: 95, high: 75, medium: 50, low: 20 } as const;
const MAX_BODY = 5 * 1024 * 1024;
const LOG = 3;
const HELD_MS = 10 * 60_000;
const ALERT_MS = 8000;
const SUMMARY_MS = 5 * 60_000;

export interface AgentRules {
  companyList?: CompanyList;
  failClosed?: boolean;
}

export interface AgentGuardDeps {
  /** Where the hook finds the port, the token and what to do without us. */
  file: string;
  port?: number;
  /** How often the allowed calls are reported, as one count. */
  summaryMs?: number;
  rules(): AgentRules;
  report(event: Record<string, unknown>): void;
  now(): number;
  changed(): void;
}

/** A file only the current user can read. Windows ignores the mode, so its access list is set too. */
function writePrivate(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, content, { mode: 0o600 });
  if (process.platform === 'win32') {
    try {
      const domain = process.env['USERDOMAIN'];
      const user = domain ? `${domain}\\${userInfo().username}` : userInfo().username;
      execFileSync('icacls', [temporary, '/inheritance:r', '/grant:r', `${user}:F`], { stdio: 'ignore', windowsHide: true });
    } catch {
      // The profile folder is private already.
    }
  } else chmodSync(temporary, 0o600);
  renameSync(temporary, path);
}

function heldTitle(tool: string, summary: string): string {
  if (tool === 'Read' || tool === 'NotebookRead') return `Held a ${summary.replace(/^read /, 'read of ')}`;
  if (tool === 'Bash' || tool === 'PowerShell') return 'Held a command';
  if (tool === 'Grep' || tool === 'Glob') return 'Held a search';
  if (tool === 'WebFetch') return 'Held a web request';
  return 'Held a tool call';
}

export function createAgentGuard(deps: AgentGuardDeps) {
  let token = '';
  let port = deps.port ?? AGENT_PORT;
  let state: AgentView['state'] = 'off';
  let folder: string | null = null;
  let log: AgentLine[] = [];
  let held: { ts: number; title: string; detail: string } | null = null;
  let alert: NodeJS.Timeout | undefined;
  /** Allowed calls since the last report, by tool. */
  let calls = new Map<string, number>();
  let summary: NodeJS.Timeout | undefined;

  const event = (action: 'allowed' | 'held', rest: Record<string, unknown>) => ({
    kind: 'agent',
    destination: { app: AGENT, domain: '', accountType: 'unknown' },
    findings: [],
    score: 0,
    band: action === 'held' ? 'hold' : 'allow',
    action,
    ts: new Date(deps.now()).toISOString(),
    ...rest,
  });

  function flush(): void {
    if (calls.size === 0) return;
    const counted = Object.fromEntries(calls);
    calls = new Map();
    deps.report(event('allowed', { agent: { counts: {}, calls: counted } }));
  }

  function syncFile(): void {
    if (!token) return;
    writePrivate(deps.file, `${JSON.stringify({ port, token, failClosed: deps.rules().failClosed === true })}\n`);
  }

  function record(call: ToolCall, verdict: Verdict): void {
    const ts = deps.now();
    const { companyList } = deps.rules();
    const name = (call.cwd ?? '').replaceAll('\\', '/').replace(/\/+$/, '').split('/').pop() ?? '';
    folder = name ? mask(name, detect(name, { companyList })).text : null;
    const denied = verdict.decision === 'deny';
    log = [...log, { ts, summary: verdict.summary, held: denied }].slice(-LOG);
    if (denied) {
      const many = Object.values(verdict.counts).reduce((sum, n) => sum + n, 0);
      held = {
        ts,
        title: heldTitle(call.tool_name, verdict.summary),
        detail: many ? `${many} ${many === 1 ? 'secret' : 'secrets'} inside.` : `${(verdict.detail ?? '').replace(/^that is /, 'It is ')}.`,
      };
      clearTimeout(alert);
      alert = setTimeout(() => {
        alert = undefined;
        deps.changed();
      }, ALERT_MS);
      alert.unref();
    }
    const tool = /^[\w.:-]{1,80}$/.test(call.tool_name) ? call.tool_name : 'other';
    if (!denied) calls.set(tool, (calls.get(tool) ?? 0) + 1);
    else {
      // Held calls are told at once.
      const severity = verdict.severity ?? 'high';
      deps.report(event('held', {
        findings: Object.keys(verdict.counts).map((type) => ({ type, severity })),
        score: SCORE[severity],
        agent: { tool, counts: verdict.counts },
      }));
    }
    deps.changed();
  }

  const allowed = (request: IncomingMessage): number => {
    const from = request.socket.remoteAddress ?? '';
    const host = request.headers.host ?? '';
    // A browser sends Origin, and a rebound name arrives with another Host.
    if (!/^(::ffff:)?127\./.test(from) || request.headers.origin !== undefined || host !== `127.0.0.1:${port}`) return 403;
    const given = Buffer.from(request.headers.authorization ?? '');
    const wanted = Buffer.from(`Bearer ${token}`);
    return given.length === wanted.length && timingSafeEqual(given, wanted) ? 200 : 401;
  };

  async function body(request: IncomingMessage): Promise<ToolCall> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) throw new Error('too large');
      chunks.push(chunk as Buffer);
    }
    const call = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Partial<ToolCall>;
    if (typeof call.tool_name !== 'string' || typeof call.tool_input !== 'object' || call.tool_input === null) throw new Error('not a tool call');
    return { tool_name: call.tool_name, tool_input: call.tool_input, cwd: typeof call.cwd === 'string' ? call.cwd : undefined };
  }

  const send = (response: ServerResponse, status: number, value: object): void => {
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  };

  const server = createServer((request, response) => {
    void (async () => {
      const status = allowed(request);
      if (status !== 200) return send(response, status, {});
      if (request.method === 'GET' && request.url === '/health') return send(response, 200, { ok: true });
      if (request.method !== 'POST' || request.url !== '/tool') return send(response, 404, {});
      const call = await body(request);
      const verdict = await decide(call, { companyList: deps.rules().companyList });
      record(call, verdict);
      return send(response, 200, { decision: verdict.decision, reason: verdict.reason });
    })().catch((error: unknown) => {
      // Never the input: only what failed.
      console.error('Agent Guard could not check a tool call', error instanceof Error ? error.name : typeof error);
      if (!response.headersSent) send(response, 500, {});
    });
  });

  return {
    async start(): Promise<void> {
      try {
        const kept = (JSON.parse(readFileSync(deps.file, 'utf8')) as { token?: unknown }).token;
        if (typeof kept === 'string' && /^[0-9a-f]{64}$/.test(kept)) token = kept;
      } catch {
        // First start.
      }
      token ||= randomBytes(32).toString('hex');
      await new Promise<void>((resolve) => {
        server.once('error', () => {
          state = 'error';
          resolve();
        });
        server.listen(deps.port ?? AGENT_PORT, '127.0.0.1', () => {
          const at = server.address();
          if (at && typeof at === 'object') port = at.port;
          state = 'listening';
          resolve();
        });
      });
      // Someone else has the port: the hook must not be sent to them with our token.
      if (state === 'listening') syncFile();
      summary = setInterval(flush, deps.summaryMs ?? SUMMARY_MS);
      summary.unref();
      deps.changed();
    },
    flush,
    syncFile(): void {
      if (state === 'listening') syncFile();
    },
    address(): string | null {
      const at = server.address();
      return at && typeof at === 'object' ? at.address : null;
    },
    view(): AgentView {
      const recent = held && deps.now() - held.ts < HELD_MS ? held : null;
      return { ...NO_AGENT, state, folder, log, held: recent && { title: recent.title, detail: recent.detail }, alert: alert !== undefined };
    },
    async stop(): Promise<void> {
      clearTimeout(alert);
      clearInterval(summary);
      flush();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      state = 'off';
    },
  };
}
