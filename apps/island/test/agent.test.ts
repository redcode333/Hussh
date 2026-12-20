import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { networkInterfaces, tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAgentGuard } from '../src/main/logic/agent/bridge.ts';
import { agentSetup, installGuard, removeGuard, uninstallGuard } from '../src/main/logic/agent/install.ts';
import { PASSWORD } from '../../../fixtures/make-files.ts';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), '../../../hooks/hussh-pretooluse.mjs');

let dir: string;
let repo: string;
const events: Record<string, unknown>[] = [];
let failClosed = false;
let guard: ReturnType<typeof createAgentGuard>;
let agentFile: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hussh-bridge-'));
  repo = join(dir, 'payments-api');
  mkdirSync(repo);
  writeFileSync(join(repo, '.env'), `DB_PASSWORD=${PASSWORD}\n`);
  writeFileSync(join(repo, 'routes.ts'), 'export const a = 1;\n');
  agentFile = join(dir, 'home', 'agent.json');
  guard = createAgentGuard({
    file: agentFile,
    port: 0,
    rules: () => ({ failClosed }),
    report: (e) => events.push(e),
    now: Date.now,
    changed: () => {},
  });
  await guard.start();
});
afterAll(async () => {
  await guard.stop();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  events.length = 0;
});

const config = () => JSON.parse(readFileSync(agentFile, 'utf8')) as { port: number; token: string; failClosed: boolean };

function call(path: string, { headers = {}, body, host = '127.0.0.1' }: { headers?: Record<string, string>; body?: unknown; host?: string } = {}) {
  return new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
    const req = request(
      { host, port: config().port, path, method: body === undefined ? 'GET' : 'POST', headers, timeout: 2000 },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : {} }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
const auth = () => ({ authorization: `Bearer ${config().token}` });

const hook = (input: unknown, file = agentFile) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    const child = execFile(process.execPath, [HOOK], { env: { ...process.env, HUSSH_AGENT_FILE: file }, timeout: 8000 }, (error, stdout) =>
      resolve({ code: error ? Number(error.code ?? 1) : 0, out: stdout }),
    );
    child.stdin!.end(typeof input === 'string' ? input : JSON.stringify(input));
  });

const preToolUse = (tool_name: string, tool_input: object) => ({
  session_id: 'demo-session', cwd: repo, permission_mode: 'default', hook_event_name: 'PreToolUse', tool_name, tool_input, tool_use_id: 'toolu_demo',
});

describe('the bridge', () => {
  it('answers only with the token', async () => {
    expect((await call('/health')).status).toBe(401);
    expect((await call('/health', { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    expect(await call('/health', { headers: auth() })).toMatchObject({ status: 200, body: { ok: true } });
    expect((await call('/tool', { body: { tool_name: 'Read', tool_input: {} } })).status).toBe(401);
    expect(config().token).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps the token in a file only this user can read', () => {
    if (process.platform !== 'win32') return expect(statSync(agentFile).mode & 0o077).toBe(0);
    // One entry, and not inherited from the folder.
    const entries = execFileSync('icacls', [agentFile], { encoding: 'utf8' }).split('\n').filter((l) => /:\(/.test(l));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.toLowerCase()).toContain(`${userInfo().username.toLowerCase()}:(f)`);
  });

  it('refuses a web page, and a name that only points here', async () => {
    expect((await call('/health', { headers: { ...auth(), origin: 'https://evil.example.test' } })).status).toBe(403);
    expect((await call('/health', { headers: { ...auth(), host: 'evil.example.test' } })).status).toBe(403);
  });

  it('listens on 127.0.0.1 only', async () => {
    const outside = Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === 'IPv4');
    expect(guard.address()).toBe('127.0.0.1');
    if (outside) await expect(call('/health', { headers: auth(), host: outside.address })).rejects.toThrow();
  });

  it('sends the count by itself after a while, and what is left when it stops', async () => {
    const sent: Record<string, unknown>[] = [];
    const short = createAgentGuard({
      file: join(dir, 'short', 'agent.json'), port: 0, summaryMs: 100, rules: () => ({}), report: (e) => sent.push(e), now: Date.now, changed: () => {},
    });
    await short.start();
    const file = join(dir, 'short', 'agent.json');
    const read = () => hook(preToolUse('Read', { file_path: join(repo, 'routes.ts') }), file);
    await read();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sent).toHaveLength(1);
    await read();
    await short.stop();
    expect(sent).toHaveLength(2);
  });

  it('keeps the same token when restarted', async () => {
    const before = config().token;
    const again = createAgentGuard({ file: agentFile, port: 0, rules: () => ({ failClosed: false }), report: () => {}, now: Date.now, changed: () => {} });
    await again.start();
    expect(config().token).toBe(before);
    await again.stop();
    guard.syncFile();
  });
});

describe('the hook against a running island', () => {
  it('lets an ordinary read through without saying anything, so Claude’s own prompts still apply', async () => {
    const result = await hook(preToolUse('Read', { file_path: join(repo, 'routes.ts') }));
    expect(result).toEqual({ code: 0, out: '' });
  });

  it('sends allowed calls only as a count, and a held one at once', async () => {
    guard.flush();
    events.length = 0;
    for (const file of ['routes.ts', 'routes.ts']) await hook(preToolUse('Read', { file_path: join(repo, file) }));
    await hook(preToolUse('Bash', { command: 'npm test' }));
    expect(events).toEqual([]);
    await hook(preToolUse('Read', { file_path: join(repo, '.env') }));
    expect(events).toEqual([expect.objectContaining({ action: 'held' })]);
    guard.flush();
    expect(events[1]).toMatchObject({
      kind: 'agent', action: 'allowed', score: 0, band: 'allow', findings: [],
      agent: { counts: {}, calls: { Read: 2, Bash: 1 } },
    });
    guard.flush();
    expect(events).toHaveLength(2);
  });

  it('holds a read of .env in the documented form, and records it', async () => {
    const result = await hook(preToolUse('Read', { file_path: join(repo, '.env') }));
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'Hussh held this: .env contains 1 secret. Ask the user to share only what’s needed.',
      },
    });
    const view = guard.view();
    expect(view.folder).toBe('payments-api');
    expect(view.held).toMatchObject({ title: 'Held a read of .env', detail: '1 secret inside.' });
    expect(view.log.at(-1)).toMatchObject({ summary: 'read .env', held: true });
    expect(events.at(-1)).toMatchObject({
      kind: 'agent', action: 'held', band: 'hold', score: 95,
      agent: { tool: 'Read', counts: { 'secret-assignment': 1 } },
      destination: { app: 'Claude Code' },
    });
    expect(JSON.stringify([events, view, result.out])).not.toContain(PASSWORD);
  });

  it('never sends what is being written', async () => {
    guard.flush();
    await hook(preToolUse('Write', { file_path: join(repo, 'new.ts'), content: PASSWORD }));
    guard.flush();
    expect(events.at(-1)).toMatchObject({ action: 'allowed', agent: { calls: { Write: 1 } } });
    expect(JSON.stringify([events, guard.view()])).not.toContain(PASSWORD);
  });
});

describe('the hook without an island', () => {
  const away = (closed: boolean): string => {
    const file = join(dir, `away-${closed}`, 'agent.json');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ port: 9, token: 'x', failClosed: closed }));
    return file;
  };

  it('fails open with a warning, and logs it', async () => {
    const file = away(false);
    const result = await hook(preToolUse('Read', { file_path: join(repo, '.env') }), file);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toEqual({ systemMessage: expect.stringContaining('not checked') });
    expect(readFileSync(join(dirname(file), 'agent-hook.log'), 'utf8')).toContain('Read allowed: the island did not answer');
  });

  it('denies when policy says fail closed', async () => {
    const result = await hook(preToolUse('Bash', { command: 'ls' }), away(true));
    expect(JSON.parse(result.out).hookSpecificOutput).toMatchObject({ permissionDecision: 'deny', permissionDecisionReason: expect.stringContaining('not running') });
  });

  it('writes the policy where the hook reads it', () => {
    failClosed = true;
    guard.syncFile();
    expect(config().failClosed).toBe(true);
    failClosed = false;
    guard.syncFile();
    expect(config().failClosed).toBe(false);
  });

  it('copes with input it cannot read', async () => {
    expect((await hook('not json')).code).toBe(0);
  });
});

describe('installing into Claude Code', () => {
  let n = 0;
  const paths = (content?: string) => {
    const home = join(dir, `claude-${++n}`);
    mkdirSync(join(home, '.claude'), { recursive: true });
    const settings = join(home, '.claude', 'settings.json');
    if (content !== undefined) writeFileSync(settings, content);
    return { settings, script: join(home, '.hussh', 'hussh-pretooluse.mjs'), source: 'console.log(1);\n' };
  };
  const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
  const theirs = JSON.stringify({
    model: 'demo', permissions: { allow: ['Bash(ls)'] },
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'their-check' }] }], Stop: [] },
  }, null, 4);

  it('shows what it will add before adding it', () => {
    const at = paths(theirs);
    const setup = agentSetup(at);
    expect(setup).toMatchObject({ settingsPath: at.settings, installed: false });
    expect(JSON.parse(setup.addition).hooks.PreToolUse[0]).toEqual({
      matcher: '*', hooks: [{ type: 'command', command: 'node', args: [at.script], timeout: 10 }],
    });
    expect(readFileSync(at.settings, 'utf8')).toBe(theirs);
  });

  it('keeps everything else, backs the file up, and adds itself once', () => {
    const at = paths(theirs);
    installGuard(at);
    installGuard(at);
    const after = json(at.settings);
    expect(after).toMatchObject({ model: 'demo', permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [] } });
    expect(after.hooks.PreToolUse).toHaveLength(2);
    expect(after.hooks.PreToolUse[0]).toEqual(JSON.parse(theirs).hooks.PreToolUse[0]);
    expect(readFileSync(`${at.settings}.hussh-backup`, 'utf8')).toBe(theirs);
    expect(readFileSync(at.script, 'utf8')).toBe(at.source);
    expect(agentSetup(at).installed).toBe(true);
  });

  it('is removed to exactly what was there', () => {
    const at = paths(theirs);
    installGuard(at);
    removeGuard(at);
    expect(readFileSync(at.settings, 'utf8')).toBe(theirs);
    expect(agentSetup(at).installed).toBe(false);
  });

  it('keeps changes made after installing', () => {
    const at = paths(theirs);
    installGuard(at);
    writeFileSync(at.settings, JSON.stringify({ ...json(at.settings), model: 'changed' }));
    removeGuard(at);
    expect(json(at.settings)).toEqual({ ...JSON.parse(theirs), model: 'changed' });
  });

  it('creates the file if there is none, and takes it away again', () => {
    const at = paths();
    installGuard(at);
    expect(json(at.settings).hooks.PreToolUse).toHaveLength(1);
    removeGuard(at);
    expect(existsSync(at.settings)).toBe(false);
  });

  it('leaves nothing behind when Hussh is uninstalled', () => {
    const at = paths(theirs);
    installGuard(at);
    writeFileSync(join(dirname(at.script), 'agent.json'), '{"token":"x"}');
    uninstallGuard(at);
    expect(readFileSync(at.settings, 'utf8')).toBe(theirs);
    expect(existsSync(dirname(at.script))).toBe(false);
    uninstallGuard(at);
  });

  it('keeps the hook on disk if the settings that name it cannot be rewritten', () => {
    const at = paths(theirs);
    installGuard(at);
    writeFileSync(at.settings, '{ // edited since\n}');
    uninstallGuard(at);
    expect(existsSync(at.script)).toBe(true);
  });

  it('leaves a file it cannot read exactly as it is', () => {
    for (const bad of ['{ // a comment\n}', '[]', '{"hooks":{"PreToolUse":{}}}']) {
      const at = paths(bad);
      expect(agentSetup(at).problem).toBeTruthy();
      expect(() => installGuard(at)).toThrow();
      expect(readFileSync(at.settings, 'utf8')).toBe(bad);
    }
  });
});
