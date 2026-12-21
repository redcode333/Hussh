// Windows only. Records the crux scenes of the demo video with the real app, real Notepad,
// Explorer and Edge, and the fake data in fixtures/. Each scene becomes
// demo/recordings/<scene>.mp4 (1920 wide, the screen above the taskbar, 30 fps).
//
// Run it through scripts/record-demo.ps1, which starts the Watchtower demo server first.
// It takes over the keyboard and mouse for about two minutes. Don't touch anything.
// Your clipboard is saved first and put back at the end.
//
//   node scripts/record-demo.mjs [scene ...]     scenes: setup clipboard words drop watchtower
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = resolve(import.meta.dirname, '..');
const islandDir = join(root, 'apps/island');
const require = createRequire(join(islandDir, 'package.json'));
const { _electron, chromium } = require('playwright-core');
const { openWindows } = await import(pathToFileURL(require.resolve('get-windows')).href);

const SERVER = 'http://127.0.0.1:8080';
const out = join(root, 'demo/recordings');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'hussh-record-'));
const files = join(work, 'hussh-demo-files');
mkdirSync(files);
const wanted = process.argv.slice(2);
const want = (scene) => wanted.length === 0 || wanted.includes(scene);

const user32 = require('koffi').load('user32.dll');
const setFront = user32.func('bool __stdcall SetForegroundWindow(intptr window)');
const getFront = user32.func('intptr __stdcall GetForegroundWindow()');
const moveWindow = user32.func('bool __stdcall MoveWindow(intptr window, int x, int y, int w, int h, bool repaint)');
const showWindow = user32.func('bool __stdcall ShowWindow(intptr window, int cmd)');
const keybd = user32.func('void __stdcall keybd_event(uint8 key, uint8 scan, uint32 flags, uintptr extra)');
const setCursor = user32.func('bool __stdcall SetCursorPos(int x, int y)');
const mouse = user32.func('void __stdcall mouse_event(uint32 flags, uint32 x, uint32 y, uint32 data, uintptr extra)');
const MOVE = 1;
const DOWN = 2;
const UP = 4;
const CTRL = 0x11;

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

/** Ctrl + a key, or a plain key. */
async function keys(code, ctrl = true) {
  if (ctrl) keybd(CTRL, 0, 0, 0);
  keybd(code, 0, 0, 0);
  await sleep(60);
  keybd(code, 0, 2, 0);
  if (ctrl) keybd(CTRL, 0, 2, 0);
  await sleep(350);
}

let at = { x: 760, y: 600 };
/** Real, eased movement: the cursor is in the shot, and drags and click-through need real moves. */
async function moveTo(x, y, ms = 600) {
  const from = at;
  const steps = Math.max(8, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    setCursor(Math.round(from.x + (x - from.x) * e), Math.round(from.y + (y - from.y) * e));
    mouse(MOVE, 0, 0, 0, 0);
    await sleep(16);
  }
  at = { x, y };
}
async function click(x, y, ms) {
  await moveTo(x, y, ms);
  await sleep(150);
  mouse(DOWN, 0, 0, 0, 0);
  await sleep(70);
  mouse(UP, 0, 0, 0, 0);
  await sleep(250);
}
async function front(window) {
  // A tap of Alt lets a background process change the window in front.
  keybd(0x12, 0, 0, 0);
  keybd(0x12, 0, 2, 0);
  setFront(window);
  await sleep(300);
  if (Number(getFront()) !== Number(window)) throw new Error('Another window is in front: stopping');
}

/** Screen recording of the area above the taskbar. */
let recorder;
let area;
async function record(scene) {
  const even = (n) => Math.floor(n / 2) * 2;
  const file = join(out, `${scene}.mp4`);
  const raw = join(work, `${scene}.raw.mp4`);
  recorder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '1',
    '-offset_x', '0', '-offset_y', '0', '-video_size', `${even(area.pw)}x${even(area.ph)}`, '-i', 'desktop',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-pix_fmt', 'yuv420p', raw], { stdio: ['pipe', 'inherit', 'inherit'] });
  await sleep(1200);
  console.log(`recording ${scene}`);
  return async () => {
    await sleep(800);
    recorder.stdin.write('q');
    await new Promise((done) => recorder.on('close', done));
    recorder = undefined;
    // Screen capture has uneven frame times: a steady 30 fps, every frame a keyframe, lets the editor seek anywhere.
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-g', '1', '-bf', '0',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', file]);
    console.log(`saved ${file}`);
  };
}

/** A plain backdrop over the desktop, so no icons or other windows are in the shots. */
function backdrop() {
  const script = join(work, 'backdrop.ps1');
  writeFileSync(script, `
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form
$f.Text = 'Hussh demo backdrop'
$f.FormBorderStyle = 'None'
$f.StartPosition = 'Manual'
$f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$f.BackColor = [Drawing.Color]::FromArgb(233, 232, 228)
$f.ShowInTaskbar = $false
[void]$f.ShowDialog()
`);
  return spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: 'ignore' });
}

async function windowTitled(match, tries = 60) {
  for (let i = 0; i < tries; i++) {
    const w = (await openWindows()).find((x) => match(x.title));
    if (w) return w.id;
    await sleep(250);
  }
  throw new Error(`No window ${match}`);
}

/** Classic Notepad with one file. */
async function notepad(name, text, box) {
  const file = join(work, name);
  writeFileSync(file, text);
  spawn('notepad.exe', [file], { stdio: 'ignore' });
  const window = await windowTitled((t) => t.startsWith(name));
  moveWindow(window, box.x, box.y, box.w, box.h, true);
  await sleep(400);
  return {
    window,
    box,
    async focus() {
      await front(window);
    },
    // Windows 11 Notepad keeps the user's own tabs in the same window: close only ours, unsaved.
    async close() {
      await front(window).catch(() => {});
      await keys(0x57); // Ctrl+W
      await sleep(900);
      if ((await openWindows()).some((w) => w.title.includes(name))) {
        await keys(0x09, false); // Tab to "Don't save"
        await keys(0x0d, false);
        await sleep(600);
      }
    },
  };
}

/** Where a page element is on the screen, in the same units SetCursorPos uses. */
async function onScreen(page, locator) {
  const b = await locator.boundingBox();
  const w = await page.evaluate(() => ({ x: window.screenX, y: window.screenY, chrome: window.outerHeight - window.innerHeight, side: (window.outerWidth - window.innerWidth) / 2 }));
  return { x: Math.round(w.x + w.side + b.x + b.width / 2), y: Math.round(w.y + w.chrome - w.side + b.y + b.height / 2) };
}

/** Explorer's icon for a file, from UI Automation, in the same units as SetCursorPos. */
function explorerItem(folderName, startsWith, scale) {
  const script = join(work, 'find.ps1');
  writeFileSync(script, `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$C = [System.Windows.Automation.Condition]::TrueCondition
$w = $A::RootElement.FindAll('Children', $C) | Where-Object { $_.Current.Name -like '${folderName}*' } | Select-Object -First 1
$items = $w.FindAll('Descendants', (New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::ListItem)))
$i = $items | Where-Object { $_.Current.Name -like '${startsWith}*' -and $_.Current.Name -notlike '*.hussh*' } | Select-Object -First 1
$r = $i.Current.BoundingRectangle
"$($r.X) $($r.Y) $($r.Width) $($r.Height)"
`);
  const [x, y, w, h] = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script]).toString().trim().split(' ').map(Number);
  if (!Number.isFinite(x)) throw new Error('File not found in Explorer');
  // PowerShell is DPI aware, this process is not.
  return { x: Math.round((x + w / 2) / scale), y: Math.round((y + h / 2.6) / scale) };
}

async function aiPage(box) {
  const context = await chromium.launchPersistentContext(join(work, 'edge-ai'), {
    channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null, ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${pathToFileURL(join(root, 'fixtures/ai-page.html'))}`, `--window-position=${box.x},${box.y}`, `--window-size=${box.w},${box.h}`, '--no-first-run'],
  });
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.locator('textarea').waitFor();
  const window = await windowTitled((t) => t.startsWith('ChatGPT - local demo page'));
  return { context, page, window, text: page.locator('textarea') };
}

const fakeKey = ['s', 'k-', 'proj-', 'FAKE'.repeat(8)].join('');
let app;
let island;
let back;
let saved = '';
const launch = async (data) => {
  app = await _electron.launch({ executablePath: require('electron'), args: [islandDir, `--user-data-dir=${data}`], env: { ...process.env } });
  island = await app.firstWindow();
  await island.locator('.pill').waitFor();
  await sleep(1500);
};
const clipboard = () => app.evaluate(({ clipboard: c }) => c.readText());

let ai;
let notes;
let explorer;
let minimised = false;
try {
  if (!(await fetch(`${SERVER}/healthz`).then((r) => r.ok, () => false))) throw new Error(`Start the Watchtower demo first: ${SERVER}`);
  // Every other window out of the way first, so nothing of the user's can come to the front.
  execFileSync('powershell', ['-NoProfile', '-Command', '(New-Object -ComObject Shell.Application).MinimizeAll()']);
  minimised = true;
  await sleep(800);
  back = backdrop();
  await sleep(1500);
  const userData = join(work, 'hussh');
  await launch(userData);
  saved = await clipboard();
  await app.evaluate(({ clipboard: c }) => c.writeText(''));
  const display = await app.evaluate(({ screen }) => {
    const d = screen.getPrimaryDisplay();
    return { work: d.workArea, size: d.size, scale: d.scaleFactor };
  });
  area = { pw: Math.round(display.work.width * display.scale), ph: Math.round((display.work.y + display.work.height) * display.scale) };
  const W = display.work.width;
  // Two windows side by side under the island.
  const left = { x: Math.round(W * 0.06), y: 150, w: Math.round(W * 0.4), h: 400 };
  const right = { x: Math.round(W * 0.5), y: 150, w: Math.round(W * 0.44), h: 520 };

  if (want('setup')) {
    const opening = app.waitForEvent('window');
    await island.evaluate(() => window.hussh.openSettings());
    const settings = await opening;
    const settingsWindow = await app.browserWindow(settings);
    await settingsWindow.evaluate((w, b) => w.setBounds(b), { x: Math.round(W / 2 - 260), y: 120, width: 520, height: 560 });
    await settings.getByRole('heading', { name: 'Connect to your security server' }).waitFor();
    await settingsWindow.evaluate((w) => { w.show(); w.moveTop(); w.focus(); });
    await sleep(800);
    const stop = await record('setup-island');
    await settings.getByLabel('Server address').click();
    await settings.getByLabel('Server address').pressSequentially(SERVER, { delay: 55 });
    await sleep(300);
    await settings.getByLabel('Enrolment code').click();
    await settings.getByLabel('Enrolment code').pressSequentially('demo-enrolment-code', { delay: 45 });
    await sleep(400);
    const button = settings.getByRole('button', { name: 'Register this laptop' });
    const b = await button.boundingBox();
    const win = await settingsWindow.evaluate((w) => w.getContentBounds());
    await click(Math.round(win.x + b.x + b.width / 2), Math.round(win.y + b.y + b.height / 2), 700);
    // If the OS click landed elsewhere (window not in front), press the same button through the page.
    if (!(await settings.getByText('This laptop is registered.').isVisible())) await button.click().catch(() => {});
    await settings.getByText('This laptop is registered.').waitFor({ timeout: 10_000 }).catch(async (e) => {
      console.error('settings window says:', (await settings.locator('body').innerText()).slice(0, 600));
      throw e;
    });
    check('the laptop registers with the demo server', true);
    await sleep(2200);
    await stop();
    await settings.close();
    // Company words arrive at start-up; a restart picks them up at once.
    await app.close();
    await launch(userData);
  }

  if (want('clipboard') || want('words') || want('drop')) {
    ai = await aiPage(right);
  }

  if (want('clipboard')) {
    notes = await notepad('hussh-demo.txt', `OpenAI key for the staging bot:\r\n${fakeKey}\r\n`, left);
    await notes.focus();
    await click(left.x + left.w / 2, left.y + 140, 500);
    const stop = await record('clipboard');
    await sleep(800);
    await keys(0x41); // Ctrl+A
    await sleep(300);
    await keys(0x43); // Ctrl+C
    await island.getByText('API key copied').waitFor({ timeout: 5000 });
    check('the pill says "API key copied"', true);
    await sleep(1800);
    await click(...Object.values(await onScreen(ai.page, ai.text)), 800);
    await sleep(1500);
    await keys(0x56); // Ctrl+V
    await sleep(600);
    const pasted = await ai.text.inputValue();
    check('the AI page gets [KEY_1]', pasted.includes('[KEY_1]') && !pasted.includes('FAKEFAKE'), pasted);
    check('the pill says "Pasted safely"', (await island.getByText('Pasted safely').count()) === 1);
    await sleep(2200);
    await click(left.x + left.w / 2, left.y + 250, 800);
    await keys(0x23); // Ctrl+End
    await keys(0x0d, false); // Enter
    await keys(0x0d, false);
    await keys(0x56); // Ctrl+V
    check('Notepad gets the original', (await clipboard()).includes(fakeKey));
    await sleep(2500);
    await stop();
    await notes.close();
    notes = undefined;
    await ai.text.fill('');
  }

  if (want('words')) {
    notes = await notepad('falcon-notes.txt', 'Call Northwind Labs about project-falcon\r\n', left);
    await notes.focus();
    await click(left.x + left.w / 2, left.y + 140, 500);
    const stop = await record('company-words');
    await sleep(700);
    await keys(0x41);
    await sleep(300);
    await keys(0x43);
    await sleep(1500);
    await click(...Object.values(await onScreen(ai.page, ai.text)), 800);
    await sleep(1200);
    await keys(0x56);
    await sleep(800);
    const pasted = await ai.text.inputValue();
    check('company words become placeholders', pasted.includes('[CUSTOMER_1]') && pasted.includes('[PROJECT_1]'), pasted.trim());
    await sleep(2500);
    await stop();
    await notes.close();
    notes = undefined;
    await ai.text.fill('');
  }

  if (want('drop')) {
    copyFileSync(join(root, 'fixtures/customers-demo.csv'), join(files, 'customers-demo.csv'));
    const child = spawn('explorer.exe', [files], { stdio: 'ignore' });
    child.unref();
    explorer = await windowTitled((t) => t.startsWith('hussh-demo-files'));
    moveWindow(explorer, left.x, left.y, left.w, 420, true);
    await sleep(1500);
    await front(explorer);
    const icon = explorerItem('hussh-demo-files', 'customers-demo', display.scale);
    await moveTo(icon.x + 60, icon.y + 60, 300);
    const stop = await record('drop-zone');
    await sleep(800);
    await moveTo(icon.x, icon.y, 500);
    await sleep(300);
    mouse(DOWN, 0, 0, 0, 0);
    await sleep(300);
    const win = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds());
    const centre = async (locator) => {
      const b = await locator.boundingBox();
      const w = await win();
      return { x: Math.round(w.x + b.x + b.width / 2), y: Math.round(w.y + b.y + b.height / 2) };
    };
    const pill = await centre(island.getByRole('button', { name: 'Open Hussh' }));
    await moveTo(pill.x, pill.y, 1200);
    await sleep(1200);
    const zone = await centre(island.locator('.dropzone'));
    await moveTo(zone.x, zone.y, 500);
    await sleep(400);
    mouse(UP, 0, 0, 0, 0);
    const drag = island.getByRole('button', { name: 'Drag cleaned file into AI' });
    await drag.waitFor({ timeout: 15_000 });
    check('the cleaned copy is written', existsSync(join(files, 'customers-demo.hussh.csv')));
    await sleep(2500);
    const button = await centre(drag);
    await moveTo(button.x, button.y, 700);
    await sleep(400);
    mouse(DOWN, 0, 0, 0, 0);
    await sleep(300);
    await moveTo(button.x + 30, button.y + 30, 150);
    const target = await onScreen(ai.page, ai.text);
    await moveTo(target.x, target.y, 1200);
    await sleep(500);
    mouse(UP, 0, 0, 0, 0);
    await sleep(1500);
    const value = await ai.text.inputValue();
    check('the AI page gets the cleaned file', value.includes('[EMAIL_1]') && !value.includes('not-a-real-pass'), (await ai.page.locator('#dropped').textContent()) ?? '');
    await sleep(2000);
    await stop();
    showWindow(explorer, 6); // minimise
  }

  if (want('watchtower')) {
    await ai?.context.close();
    ai = undefined;
    // Watchtower is the security team's view: no island in this shot.
    await app.evaluate(({ clipboard: c }, text) => c.writeText(text), saved);
    await app.close();
    app = undefined;
    const context = await chromium.launchPersistentContext(join(work, 'edge-wt'), {
      channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null, ignoreDefaultArgs: ['--enable-automation'],
      args: [`--app=${SERVER}/`, `--window-position=${Math.round(W * 0.05)},70`, `--window-size=${Math.round(W * 0.9)},${display.work.height - 80}`, '--no-first-run'],
    });
    const page = context.pages()[0] ?? (await context.waitForEvent('page'));
    await page.getByLabel('Admin password').fill('demo-admin-passphrase');
    await page.getByRole('button', { name: 'Sign in' }).click();
    const caseButton = page.getByRole('button', { name: /payment-engine is/ });
    await caseButton.waitFor();
    await page.getByText('Audit chain intact').waitFor();
    await sleep(1500);
    const stop = await record('watchtower');
    await moveTo(...Object.values(await onScreen(page, page.locator('.barcode').first())), 900);
    await sleep(1600);
    const whisper = page.getByText('4 of 5 · ChatGPT').first();
    if (await whisper.count()) {
      await whisper.scrollIntoViewIfNeeded();
      await moveTo(...Object.values(await onScreen(page, whisper)), 800);
      await sleep(1400);
    }
    await caseButton.scrollIntoViewIfNeeded();
    await click(...Object.values(await onScreen(page, caseButton)), 800);
    await page.getByText('Why this needs you').waitFor();
    await sleep(800);
    const why = page.getByText('Why this needs you');
    await why.scrollIntoViewIfNeeded();
    await moveTo(...Object.values(await onScreen(page, why)), 700);
    await sleep(1800);
    const hidden = page.getByText('Name hidden until you open an investigation');
    check('the case shows "Why this needs you"', true);
    if (await hidden.count()) {
      await hidden.first().scrollIntoViewIfNeeded();
      await moveTo(...Object.values(await onScreen(page, hidden.first())), 700);
      check('the name is hidden until an investigation', true);
    } else check('the name is hidden until an investigation', false);
    await sleep(2500);
    await stop();
    await context.close();
  }
} finally {
  if (recorder) recorder.kill();
  mouse(UP, 0, 0, 0, 0);
  if (app) await app.evaluate(({ clipboard: c }, text) => c.writeText(text), saved).catch(() => {});
  await notes?.close().catch(() => {});
  await ai?.context.close().catch(() => {});
  await app?.close().catch(() => {});
  if (explorer) execFileSync('powershell', ['-NoProfile', '-Command', `(New-Object -ComObject Shell.Application).Windows() | Where-Object { $_.LocationURL -like '*hussh-demo-files*' } | ForEach-Object { $_.Quit() }`]);
  back?.kill();
  await sleep(500);
  if (minimised) execFileSync('powershell', ['-NoProfile', '-Command', '(New-Object -ComObject Shell.Application).UndoMinimizeALL()']);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(`${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exitCode = checks.length > 0 && checks.every(Boolean) ? 0 : 1;
