// Windows only. Runs the built app with a small window that drags a fake file, and
// the local AI page in Edge. With the real mouse it drags the file onto the island,
// then drags the cleaned copy into the page, checks both and saves
// docs/screens/drop-zone.png. It takes over the mouse for about half a minute.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron, chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const appDir = resolve(import.meta.dirname, '..');
const root = resolve(appDir, '../..');
const out = join(root, 'docs/screens');
const work = mkdtempSync(join(tmpdir(), 'hussh-drop-demo-'));
mkdirSync(out, { recursive: true });

const user32 = require('koffi').load('user32.dll');
const setCursor = user32.func('bool __stdcall SetCursorPos(int x, int y)');
const mouse = user32.func('void __stdcall mouse_event(uint32 flags, uint32 x, uint32 y, uint32 data, uintptr extra)');
const MOVE = 1;
const DOWN = 2;
const UP = 4;

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

let at = { x: 0, y: 0 };
/** Real movement, which drag and drop and a click-through window both need. */
async function moveTo(x, y, steps = 20) {
  const from = at;
  for (let i = 1; i <= steps; i++) {
    setCursor(Math.round(from.x + ((x - from.x) * i) / steps), Math.round(from.y + ((y - from.y) * i) / steps));
    mouse(MOVE, 0, 0, 0, 0);
    await sleep(25);
  }
  at = { x, y };
}

const source = join(work, 'customers-demo.csv');
writeFileSync(source, readFileSync(join(root, 'fixtures/customers-demo.csv')));
const cleaned = join(work, 'customers-demo.hussh.csv');

/** A window that starts an ordinary Windows file drag, as Explorer does. */
const script = join(work, 'source.ps1');
writeFileSync(script, `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form
$form.Text = 'Hussh drag source'
$form.StartPosition = 'Manual'
$form.Location = New-Object Drawing.Point(60, 420)
$form.Size = New-Object Drawing.Size(220, 160)
$form.TopMost = $true
$label = New-Object Windows.Forms.Label
$label.Text = 'customers-demo.csv'
$label.Dock = 'Fill'
$label.TextAlign = 'MiddleCenter'
$label.Add_MouseDown({
  $data = New-Object Windows.Forms.DataObject([Windows.Forms.DataFormats]::FileDrop, [string[]]@($args[0].Tag))
  [void]$args[0].DoDragDrop($data, [Windows.Forms.DragDropEffects]::Copy)
})
$label.Tag = '${source.replaceAll("'", "''")}'
$form.Controls.Add($label)
[void]$form.ShowDialog()
`);

let app;
let dragSource;
let ai;
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [appDir, `--user-data-dir=${join(work, 'hussh')}`], env: { ...process.env } });
  const island = await app.firstWindow();
  const problems = [];
  island.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  island.on('pageerror', (e) => problems.push(e.message));
  await island.getByRole('button', { name: 'Open Hussh' }).waitFor();

  ai = await chromium.launchPersistentContext(join(work, 'ai'), {
    channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null, ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${pathToFileURL(join(root, 'fixtures/ai-page.html'))}`, '--window-position=340,420', '--window-size=760,420', '--no-first-run'],
  });
  const page = ai.pages()[0] ?? (await ai.waitForEvent('page'));
  await page.locator('textarea').waitFor();

  dragSource = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: 'inherit' });
  await sleep(3000);

  const windowBox = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds());
  const centreOf = async (locator) => {
    const box = await locator.boundingBox();
    const win = await windowBox();
    return { x: Math.round(win.x + box.x + box.width / 2), y: Math.round(win.y + box.y + box.height / 2) };
  };

  // Drag the file from the other window onto the pill.
  const pill = await centreOf(island.getByRole('button', { name: 'Open Hussh' }));
  at = { x: 170, y: 505 };
  setCursor(at.x, at.y);
  await sleep(500);
  mouse(DOWN, 0, 0, 0, 0);
  await sleep(300);
  await moveTo(pill.x, pill.y, 40);
  await sleep(1200);
  check('dragging a file over the pill opens the Drop zone', (await island.getByRole('button', { name: 'Choose file' }).count()) === 1);
  const zone = await centreOf(island.locator('.dropzone'));
  await moveTo(zone.x, zone.y);
  await sleep(400);
  mouse(UP, 0, 0, 0, 0);
  await island.getByRole('button', { name: 'Drag cleaned file into AI' }).waitFor({ timeout: 15_000 });
  check('the cleaned copy is next to the file', existsSync(cleaned));
  const text = existsSync(cleaned) ? readFileSync(cleaned, 'utf8') : '';
  check('it has the same rows and no values', text.split('\r\n').length === readFileSync(source, 'utf8').split('\r\n').length && !text.includes('demo.person') && !text.includes('not-a-real-pass'));
  check('the original is unchanged', readFileSync(source, 'utf8').includes('not-a-real-pass'));
  await sleep(1200);
  await island.screenshot({ path: join(out, 'drop-zone.png') });

  // Drag the cleaned copy out of the island into the page.
  const button = await centreOf(island.getByRole('button', { name: 'Drag cleaned file into AI' }));
  await moveTo(button.x, button.y);
  await sleep(500);
  mouse(DOWN, 0, 0, 0, 0);
  await sleep(300);
  await moveTo(button.x + 30, button.y + 30, 10);
  await moveTo(720, 700, 40);
  await sleep(500);
  mouse(UP, 0, 0, 0, 0);
  await sleep(2000);
  const received = await page.locator('#dropped').textContent();
  check('the AI page receives the cleaned file', received === 'Received customers-demo.hussh.csv', received);
  check('what it holds is the cleaned text', (await page.locator('textarea').inputValue()).includes('[EMAIL_1]'));
  console.log('problems:', JSON.stringify(problems));
} finally {
  mouse(UP, 0, 0, 0, 0);
  dragSource?.kill();
  await ai?.close();
  await app?.close();
  rmSync(work, { recursive: true, force: true });
}
process.exitCode = checks.every(Boolean) && checks.length > 0 ? 0 : 1;
