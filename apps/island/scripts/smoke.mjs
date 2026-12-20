// Runs a packaged Hussh (not the source) with a throwaway home folder and checks
// what packaging tends to break: native modules, the scan worker and the hook.
//   node scripts/smoke.mjs [path to Hussh.exe]
// Its last step is what the uninstaller runs, unless HUSSH_SMOKE_KEEP is set.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import { RAW, csv, docx, env, pdf, xlsx } from '../../../fixtures/make-files.ts';

const exe = resolve(process.argv[2] ?? join(import.meta.dirname, '../dist/win-unpacked/Hussh.exe'));
const work = mkdtempSync(join(tmpdir(), 'hussh-smoke-'));
const home = join(work, 'home');
mkdirSync(join(home, '.claude'), { recursive: true });
const settingsFile = join(home, '.claude/settings.json');
const theirs = `${JSON.stringify({ model: 'demo' }, null, 2)}\n`;
writeFileSync(settingsFile, theirs);
const files = { 'list.csv': csv(), 'sheet.xlsx': xlsx(), 'letter.docx': docx(), 'invoice.pdf': pdf(), '.env': env() };
const sources = Object.entries(files).map(([name, content]) => {
  writeFileSync(join(work, name), content);
  return join(work, name);
});

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const env_ = { ...process.env, USERPROFILE: home, HOME: home };
const run = (command, args, input) =>
  new Promise((done) => {
    const child = execFile(command, args, { env: env_, timeout: 30_000 }, (error, stdout) => done({ error, stdout }));
    child.stdin.end(input ?? '');
  });

let app;
try {
  app = await _electron.launch({ executablePath: exe, args: [`--user-data-dir=${join(work, 'data')}`], env: env_, cwd: work });
  const island = await app.firstWindow();
  const problems = [];
  island.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  island.on('pageerror', (e) => problems.push(e.message));
  await island.getByRole('button', { name: 'Open Hussh' }).waitFor();
  check('the packaged app starts', true);

  await island.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.id = 'smoke';
    document.body.append(input);
  });
  await island.locator('#smoke').setInputFiles(sources);
  await island.evaluate(() => window.hussh.dropFiles([...document.querySelector('#smoke').files]));
  const copies = ['list.hussh.csv', 'sheet.hussh.xlsx', 'letter.hussh.md', 'invoice.hussh.md', 'env.hussh.env'];
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && !copies.every((c) => existsSync(join(work, c)))) await new Promise((r) => setTimeout(r, 250));
  for (const copy of copies) {
    const path = join(work, copy);
    check(`cleans into ${copy}`, existsSync(path) && !RAW.some((value) => readFileSync(path, 'utf8').includes(value)));
  }

  await island.evaluate(() => window.hussh.installAgent());
  const handler = JSON.parse(readFileSync(settingsFile, 'utf8')).hooks?.PreToolUse?.[0]?.hooks?.[0];
  check('installs the Claude Code hook', handler?.command === 'node');
  const held = await run('node', handler.args, JSON.stringify({ cwd: work, tool_name: 'Read', tool_input: { file_path: join(work, '.env') } }));
  check('the hook holds a read of .env', held.stdout.includes('"permissionDecision":"deny"'), held.stdout.trim());
  console.log('problems:', JSON.stringify(problems));
  await app.close();
  app = undefined;

  if (!process.env.HUSSH_SMOKE_KEEP) {
    await run(exe, ['--remove-agent-guard', `--user-data-dir=${join(work, 'data')}`]);
    check('uninstall cleanup puts the settings back', readFileSync(settingsFile, 'utf8') === theirs);
    check('and takes the hook and token away', !existsSync(join(home, '.hussh')));
  }
} finally {
  await app?.close();
  rmSync(work, { recursive: true, force: true });
}
if (homedir() === home) check('ran in the throwaway home', false);
process.exitCode = checks.every(Boolean) && checks.length > 0 ? 0 : 1;
