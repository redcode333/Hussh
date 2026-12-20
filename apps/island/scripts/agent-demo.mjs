// Runs the built app with a throwaway home folder, so the real ~/.claude is never
// touched. Installs Agent Guard from Settings, then runs the installed hook as
// Claude Code would, and saves docs/screens/agent-guard.png.
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron } from 'playwright-core';

const require = createRequire(import.meta.url);
const appDir = resolve(import.meta.dirname, '..');
const root = resolve(appDir, '../..');
const out = join(root, 'docs/screens');
const work = mkdtempSync(join(tmpdir(), 'hussh-agent-demo-'));
const home = join(work, 'home');
const repo = join(work, 'payments-api');
mkdirSync(join(home, '.claude'), { recursive: true });
mkdirSync(join(repo, 'src'), { recursive: true });
copyFileSync(join(root, 'fixtures/agent-env.txt'), join(repo, '.env'));
writeFileSync(join(repo, 'src/routes.ts'), 'export const routes = [];\n');
const settingsFile = join(home, '.claude/settings.json');
const theirs = `${JSON.stringify({ model: 'demo' }, null, 2)}\n`;
writeFileSync(settingsFile, theirs);

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const env = { ...process.env, USERPROFILE: home, HOME: home };

let app;
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [appDir, `--user-data-dir=${join(work, 'hussh')}`], env, cwd: work });
  const island = await app.firstWindow();
  const problems = [];
  const watch = (page) => {
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
  };
  watch(island);
  await island.getByRole('button', { name: 'Open Hussh' }).click();
  await island.getByRole('tab', { name: 'Agents' }).click();
  const opening = app.waitForEvent('window');
  await island.getByRole('button', { name: 'Set up in Settings' }).click();
  const settings = await opening;
  watch(settings);
  await settings.getByRole('button', { name: 'Install Agent Guard for Claude Code' }).click();
  check('installing shows what will be added first', readFileSync(settingsFile, 'utf8') === theirs);
  await settings.screenshot({ path: join(work, 'settings.png'), fullPage: true });
  if (process.env.HUSSH_KEEP) copyFileSync(join(work, 'settings.png'), join(process.env.HUSSH_KEEP, 'agent-settings.png'));
  await settings.getByRole('button', { name: 'Add to Claude Code' }).click();
  await settings.getByText('Installed for Claude Code.').waitFor();
  const written = JSON.parse(readFileSync(settingsFile, 'utf8'));
  const handler = written.hooks?.PreToolUse?.[0]?.hooks?.[0];
  check('the hook is added and the rest is kept', written.model === 'demo' && handler?.command === 'node');
  check('the old file is backed up', readFileSync(`${settingsFile}.hussh-backup`, 'utf8') === theirs);

  const hook = (tool_name, tool_input) =>
    new Promise((done) => {
      const child = execFile(handler.command, handler.args, { env }, (_error, stdout) => done(stdout));
      child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', cwd: repo, tool_name, tool_input }));
    });
  check('an ordinary read passes', (await hook('Read', { file_path: join(repo, 'src/routes.ts') })) === '');
  check('a test run passes', (await hook('Bash', { command: 'npm test' })) === '');
  const held = await hook('Read', { file_path: join(repo, '.env') });
  check('a read of .env is held', held.includes('"permissionDecision":"deny"'), held.trim());
  await island.getByText('Held a read of .env').waitFor();
  await sleep(900);
  await island.screenshot({ path: join(out, 'agent-guard.png') });

  await settings.getByRole('button', { name: 'Remove Agent Guard' }).click();
  await settings.getByRole('button', { name: 'Install Agent Guard for Claude Code' }).waitFor();
  check('removing puts the file back as it was', readFileSync(settingsFile, 'utf8') === theirs);
  check('the token file is in the throwaway home', existsSync(join(home, '.hussh/agent.json')));
  console.log('problems:', JSON.stringify(problems));
} finally {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
}
process.exitCode = checks.every(Boolean) && checks.length > 0 ? 0 : 1;
