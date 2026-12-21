// Windows only. Records the crux scenes of the demo video with the real app, real Notepad,
// Explorer and Edge, and the fake data in fixtures/. Each scene becomes
// demo/recordings/<scene>.mp4 (1920 wide, the screen above the taskbar, 30 fps).
//
// Run it through scripts/record-demo.ps1, which starts the Watchtower demo server first.
// It takes over the keyboard and mouse for about two minutes. Don't touch anything.
// Your clipboard is saved first and put back at the end.
//
//   node scripts/record-demo.mjs [scene ...]
//     default scenes: setup clipboard words drop watchtower
//     live scenes:    install setup-judge judge agent   (setup-judge and judge need the Gemini key saved in Watchtower)
//
// Privacy: everything is recorded on a new, empty virtual desktop (Win+Ctrl+D), so none of the user's windows can
// appear; toast notifications are switched off for the run; before a clip starts and before it is saved, every
// visible window is checked against an allowlist and the clip is dropped if anything else is on screen.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clearInterval, setInterval } from 'node:timers';
import { setTimeout as realSleep } from 'node:timers/promises';
import { chord, VK } from './win-input.mjs';

/** A sleep that gives up as soon as the watchdog (see record()) has seen a foreign window. */
let tripped;
const sleep = async (ms) => {
  await realSleep(ms);
  if (tripped) throw tripped;
};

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
const DEFAULT_SCENES = ['setup', 'clipboard', 'words', 'drop', 'watchtower'];
const want = (scene) => (wanted.length === 0 ? DEFAULT_SCENES : wanted).includes(scene);

const koffi = require('koffi');
const user32 = koffi.load('user32.dll');
const isVisible = user32.func('bool __stdcall IsWindowVisible(intptr window)');
const postMessage = user32.func('bool __stdcall PostMessageW(intptr window, uint32 msg, uintptr w, intptr l)');
const setCursor = (x, y) => { lastCursor = { x, y }; return setCursorRaw(x, y); };
const isIconic = user32.func('bool __stdcall IsIconic(intptr window)');
// Keeps the screen on and the PC from locking while recording (a lock screen would be recorded, and keys would stop working).
const keepAwake = koffi.load('kernel32.dll').func('uint32 __stdcall SetThreadExecutionState(uint32 flags)');
const dwmGet = koffi.load('dwmapi.dll').func('int __stdcall DwmGetWindowAttribute(intptr window, uint32 attribute, _Out_ int *value, uint32 size)');
const setFront = user32.func('bool __stdcall SetForegroundWindow(intptr window)');
const getFront = user32.func('intptr __stdcall GetForegroundWindow()');
const moveWindow = user32.func('bool __stdcall MoveWindow(intptr window, int x, int y, int w, int h, bool repaint)');
const showWindow = user32.func('bool __stdcall ShowWindow(intptr window, int cmd)');
const keybd = user32.func('void __stdcall keybd_event(uint8 key, uint8 scan, uint32 flags, uintptr extra)');
let lastCursor;
const setCursorRaw = user32.func('bool __stdcall SetCursorPos(int x, int y)');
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

// --- A new, empty virtual desktop, notifications off ------------------------------------------------------------
const VD = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VirtualDesktops';
const regHex = (name) => {
  try { return (execFileSync('reg', ['query', VD, '/v', name]).toString().match(/REG_BINARY\s+([0-9A-Fa-f]+)/)?.[1] ?? '').toUpperCase(); } catch { return ''; }
};
// The list of desktops is kept up to date in the registry; which one is showing is not, so it is never read from there.
const desktopCount = () => (regHex('VirtualDesktopIDs').match(/.{32}/g) ?? []).length;
let origIndex = 0;
let desktopsBefore = 0;
let onScratch = false;
async function enterScratchDesktop() {
  const ids = regHex('VirtualDesktopIDs').match(/.{32}/g) ?? [];
  desktopsBefore = ids.length;
  origIndex = Math.max(0, ids.indexOf(regHex('CurrentVirtualDesktop')));
  await chord([VK.WIN, VK.CTRL], VK.D); // new desktop, appended at the end, and switch to it
  onScratch = true;
  for (let i = 0; i < 20 && desktopCount() !== desktopsBefore + 1; i++) await sleep(250);
  if (desktopCount() !== desktopsBefore + 1) throw new Error('Could not create a new virtual desktop: stopping before anything is recorded');
  await sleep(800);
  await onlyOurWindows('the new desktop must be empty'); // the user's windows are cloaked here; anything visible is a window on all desktops
  console.log(`recording on a new virtual desktop (${desktopsBefore} before, ${desktopsBefore + 1} now)`);
}
async function leaveScratchDesktop() {
  if (!onScratch) return;
  onScratch = false;
  // Go to the last desktop (Right stops at the end): that is the one we created. Close it only if nothing is on it.
  for (let i = 0; i <= desktopsBefore; i++) await chord([VK.WIN, VK.CTRL], VK.RIGHT);
  let closed = false;
  try {
    // The shortcut is sometimes dropped; try again only while this desktop is still empty (after a success we would be on
    // the user's desktop, and the check refuses).
    for (let attempt = 0; attempt < 5 && !closed; attempt++) {
      await onlyOurWindows('closing the scratch desktop');
      await chord([VK.WIN, VK.CTRL], VK.F4);
      for (let i = 0; i < 12 && desktopCount() !== desktopsBefore; i++) await new Promise((r) => setTimeout(r, 250));
      closed = desktopCount() === desktopsBefore;
    }
  } catch (e) {
    console.error('the scratch desktop was left open:', e.message);
  }
  // Back to the desktop the run started on.
  const last = (closed ? desktopsBefore : desktopsBefore + 1) - 1;
  for (let i = 0; i < last - origIndex; i++) await chord([VK.WIN, VK.CTRL], VK.LEFT);
  console.log(`virtual desktops: ${desktopCount()} (was ${desktopsBefore}); scratch desktop closed: ${closed}`);
}

const TOAST = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications';
let toastWas;
function toastsOff() {
  try { toastWas = execFileSync('reg', ['query', TOAST, '/v', 'ToastEnabled']).toString().match(/REG_DWORD\s+0x([0-9a-f]+)/i)?.[1]; } catch { toastWas = undefined; }
  execFileSync('reg', ['add', TOAST, '/v', 'ToastEnabled', '/t', 'REG_DWORD', '/d', '0', '/f'], { stdio: 'ignore' });
}
function toastsBack() {
  if (toastWas === undefined) execFileSync('reg', ['delete', TOAST, '/v', 'ToastEnabled', '/f'], { stdio: 'ignore' });
  else execFileSync('reg', ['add', TOAST, '/v', 'ToastEnabled', '/t', 'REG_DWORD', '/d', String(parseInt(toastWas, 16)), '/f'], { stdio: 'ignore' });
}

/** What may be on screen while recording. Anything else visible stops the clip. */
const ALLOWED = [
  (w) => w.title === 'Hussh demo backdrop',
  (w) => /node_modules[\\/]electron[\\/]dist|Programs[\\/]@husshisland|Hussh-Setup|[\\/]nsu[0-9A-F]+\.tmp|[\\/]nsp?[0-9A-F]+\.tmp/i.test(w.owner?.path ?? ''),
  (w) => /^notepad/i.test(w.owner?.name ?? '') && /^(hussh-demo|falcon-notes|judge-notes)/.test(w.title),
  (w) => /edge/i.test(w.owner?.name ?? '') && /^(ChatGPT - local demo page|Notes - local demo page|Hussh Watchtower)/.test(w.title),
  (w) => w.title === 'Hussh demo terminal',
  (w) => /explorer/i.test(w.owner?.name ?? '') && (w.title === '' || w.title === 'Program Manager' || w.title.startsWith('hussh-demo-files')),
];
async function onlyOurWindows(label) {
  const bad = [];
  for (const w of await openWindows()) {
    const id = Number(w.id);
    if (!isVisible(id) || isIconic(id)) continue;
    const cloaked = [0];
    dwmGet(id, 14, cloaked, 4); // DWMWA_CLOAKED: windows of other virtual desktops
    if (cloaked[0] !== 0) continue;
    if (ALLOWED.some((ok) => ok(w))) continue;
    bad.push(`${w.owner?.name}: "${w.title}" (${w.owner?.path})`);
  }
  if (bad.length) throw new Error(`Another window is on screen (${label}), stopping: ${bad.join('; ')}`);
}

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
const marks = {};
let recordStart = 0;
/** Seconds from the start of the running clip, for the editor (written next to the clip). */
const mark = (name) => { marks[name] = Math.round(((Date.now() - recordStart) / 1000) * 10) / 10; };
async function record(scene) {
  const even = (n) => Math.floor(n / 2) * 2;
  const file = join(out, `${scene}.mp4`);
  const raw = join(work, `${scene}.raw.mp4`);
  await onlyOurWindows(`before ${scene}`);
  recorder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '1',
    '-offset_x', '0', '-offset_y', '0', '-video_size', `${even(area.pw)}x${even(area.ph)}`, '-i', 'desktop',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-pix_fmt', 'yuv420p', raw], { stdio: ['pipe', 'inherit', 'inherit'] });
  recordStart = Date.now() - 300;
  await sleep(1200);
  console.log(`recording ${scene}`);
  // Watchdog: if anything else shows up on screen (say a window that appears on every desktop, or someone switching
  // desktops), the clip is dropped at once and the run stops.
  const watch = setInterval(() => {
    onlyOurWindows(`during ${scene}`).catch((e) => {
      tripped = e;
      console.error('watchdog:', new Date().toISOString(), JSON.stringify(marks), 'cursor', JSON.stringify(lastCursor), e.message);
      recorder?.kill();
    });
  }, 700);
  return async () => {
    clearInterval(watch);
    if (tripped) {
      await new Promise((done) => (recorder ? recorder.once('close', done) : done()));
      await new Promise((r) => setTimeout(r, 600));
      try { rmSync(raw, { force: true }); } catch { /* ffmpeg still closing; the work folder is removed at the end */ }
      throw tripped;
    }
    await sleep(800);
    let problem;
    await onlyOurWindows(`end of ${scene}`).catch((e) => { problem = e; });
    recorder.stdin.write('q');
    await new Promise((done) => recorder.on('close', done));
    recorder = undefined;
    if (problem) { rmSync(raw, { force: true }); throw problem; }
    // Screen capture has uneven frame times: a steady 30 fps, every frame a keyframe, lets the editor seek anywhere.
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-g', '1', '-bf', '0',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', file]);
    writeFileSync(join(out, `${scene}.marks.json`), `${JSON.stringify(marks)}\n`);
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

/** Closes our own demo terminal window (never any other terminal). */
function closeTerminal() {
  if (terminalWindow) postMessage(Number(terminalWindow), 0x10, 0, 0); // WM_CLOSE
  if (terminalScript) {
    const q = terminalScript.replace(/'/g, "''");
    const find = `Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*${q}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
    spawnSync('powershell', ['-NoProfile', '-Command', find], { stdio: 'ignore' });
  }
  terminalWindow = undefined;
  terminalScript = undefined;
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
/**
 * The invented text in a page of fixtures/ in its own Edge window. Windows 11 Notepad opens every file as a tab of the
 * person's own Notepad window, which lives on their desktop and would pull it (and their tabs) onto the screen.
 */
async function notesPage(box) {
  const context = await chromium.launchPersistentContext(quietProfile('edge-notes'), {
    channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null, ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${pathToFileURL(join(root, 'fixtures/judge-notes.html'))}`, `--window-position=${box.x},${box.y}`, `--window-size=${box.w},${box.h}`, '--no-first-run'],
  });
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.locator('textarea').waitFor();
  const window = await windowTitled((t) => t.startsWith('Notes - local demo page'));
  return { window, async focus() { await front(window); }, async close() { await context.close(); } };
}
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

/** A fresh Edge profile that never offers to save a password (it would pop up over the page). */
function quietProfile(name) {
  const dir = join(work, name);
  mkdirSync(join(dir, 'Default'), { recursive: true });
  writeFileSync(join(dir, 'Default', 'Preferences'), JSON.stringify({ credentials_enable_service: false, profile: { password_manager_enabled: false, password_manager_leak_detection: false } }));
  return dir;
}

async function aiPage(box) {
  const context = await chromium.launchPersistentContext(quietProfile('edge-ai'), {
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

/** The installed Hussh (per-user NSIS install), if any: its uninstaller and folder. */
function installedHussh() {
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
  const text = execFileSync('reg', ['query', key, '/s', '/v', 'DisplayName']).toString();
  for (const block of text.split(/\r?\n\r?\n/)) {
    if (!/DisplayName\s+REG_SZ\s+Hussh( [0-9.]+)?\s*$/m.test(block)) continue;
    const path = block.match(/^(HKEY_CURRENT_USER\\.+)$/m)?.[1];
    const info = execFileSync('reg', ['query', path]).toString();
    const uninstall = info.match(/UninstallString\s+REG_SZ\s+(.+)/)?.[1]?.trim();
    const uninstaller = uninstall?.replace(/^"|".*$/g, '');
    if (uninstaller) return { dir: dirname(uninstaller), uninstaller };
  }
  return undefined;
}
function uninstallHussh() {
  const found = installedHussh();
  if (!found) return false;
  spawnSync('taskkill', ['/IM', 'Hussh.exe', '/F'], { stdio: 'ignore' });
  execFileSync(found.uninstaller, ['/S', '/currentuser', `_?=${found.dir}`], { stdio: 'ignore' });
  rmSync(found.dir, { recursive: true, force: true }); // the uninstaller does not delete itself when it waits
  return true;
}

let ai;
let notes;
let explorer;
let toasts = false;
let terminalScript;
let terminalWindow;
let wt;
let claudeRestore;
try {
  if (['setup', 'clipboard', 'words', 'drop', 'watchtower', 'setup-judge', 'judge'].some(want) && !(await fetch(`${SERVER}/healthz`).then((r) => r.ok, () => false))) throw new Error(`Start the Watchtower demo first: ${SERVER}`);
  const locked = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-Process LogonUI -ErrorAction SilentlyContinue) -ne $null']).toString().trim() === 'True';
  if (locked) throw new Error('The screen is locked: unlock it and run again');
  keepAwake(0x80000003); // ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
  toastsOff();
  toasts = true;
  await enterScratchDesktop();
  back = backdrop();
  await sleep(1500);
  const userData = join(work, 'hussh');
  const needsApp = ['setup', 'clipboard', 'words', 'drop', 'judge', 'agent'].some(want);
  if (needsApp) {
    await launch(userData);
    saved = await clipboard();
    await app.evaluate(({ clipboard: c }) => c.writeText(''));
  }
  const display = needsApp
    ? await app.evaluate(({ screen }) => {
        const d = screen.getPrimaryDisplay();
        return { work: d.workArea, size: d.size, scale: d.scaleFactor };
      })
    : { work: { x: 0, y: 0, width: 1536, height: 824 }, size: { width: 1536, height: 864 }, scale: 1.25 };
  area = { pw: Math.round(display.work.width * display.scale), ph: Math.round((display.work.y + display.work.height) * display.scale) };
  const W = display.work.width;

  if (want('install')) {
    if (needsApp) throw new Error('Record the installer on its own: node scripts/record-demo.mjs install');
    const installer = join(root, 'apps/island/dist/Hussh-Setup-0.1.0.exe');
    if (!existsSync(installer)) throw new Error('Build the installer first: npm run dist -w @hussh/island');
    console.log(`an earlier Hussh install was found and removed: ${uninstallHussh()}`);
    const stop = await record('install');
    await sleep(1500);
    mark('installer');
    spawn(installer, [], { stdio: 'ignore', detached: true }).unref();
    let started = false;
    for (let i = 0; i < 700 && !started; i++) {
      await sleep(500);
      started = (await openWindows()).some((w) => /Programs[\\/]@husshisland[\\/]Hussh\.exe/i.test(w.owner?.path ?? '') && !!w.bounds?.width);
    }
    mark('started');
    console.log(`Hussh installed and running after ${marks.started} s`);
    check('the installer ran without an admin prompt and Hussh started', started);
    await sleep(4500);
    await stop();
    uninstallHussh();
    check('the installer left nothing behind after uninstall', installedHussh() === undefined);
  }
  // Two windows side by side under the island.
  const left = { x: Math.round(W * 0.06), y: 150, w: Math.round(W * 0.4), h: 400 };
  const right = { x: Math.round(W * 0.5), y: 150, w: Math.round(W * 0.44), h: 520 };

  const clickIn = async (browserWindow, locator, ms = 700) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    const win = await browserWindow.evaluate((w) => w.getContentBounds());
    // A click that would land outside the window would hit whatever is behind it (it once opened a browser).
    if (!box || box.x < 0 || box.y < 0 || box.x + box.width > win.width || box.y + box.height > win.height) throw new Error('the button is not inside the window; not clicking');
    await click(Math.round(win.x + box.x + box.width / 2), Math.round(win.y + box.y + box.height / 2), ms);
  };
  const openSettings = async (bounds) => {
    const opening = app.waitForEvent('window');
    await island.evaluate(() => window.hussh.openSettings());
    const page = await opening;
    const bw = await app.browserWindow(page);
    await bw.evaluate((w, b) => w.setBounds(b), bounds);
    await bw.evaluate((w) => { w.show(); w.moveTop(); w.focus(); });
    return { page, bw };
  };
  const centre = async (locator) => {
    const box = await locator.boundingBox();
    const w = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds());
    return { x: Math.round(w.x + box.x + box.width / 2), y: Math.round(w.y + box.y + box.height / 2) };
  };

  /** Registers this laptop with the demo server through Settings, optionally recorded. */
  async function register(recordAs) {
    console.log('step: opening Settings');
    const { page: settings, bw } = await openSettings({ x: Math.round(W / 2 - 260), y: 120, width: 520, height: 560 });
    await settings.getByRole('heading', { name: 'Connect to your security server' }).waitFor();
    await sleep(800);
    const stop = recordAs ? await record(recordAs) : undefined;
    await settings.getByLabel('Server address').click();
    await settings.getByLabel('Server address').pressSequentially(SERVER, { delay: 55 });
    await sleep(300);
    await settings.getByLabel('Enrolment code').click();
    await settings.getByLabel('Enrolment code').pressSequentially('demo-enrolment-code', { delay: 45 });
    await sleep(400);
    const button = settings.getByRole('button', { name: 'Register this laptop' });
    await clickIn(bw, button, 700);
    // If the OS click landed elsewhere (window not in front), press the same button through the page.
    if (!(await settings.getByText('This laptop is registered.').isVisible())) await button.click().catch(() => {});
    await settings.getByText('This laptop is registered.').waitFor({ timeout: 10_000 }).catch(async (e) => {
      console.error('settings window says:', (await settings.locator('body').innerText()).slice(0, 600));
      throw e;
    });
    if (recordAs) check('the laptop registers with the demo server', true);
    await sleep(2200);
    await stop?.();
    await settings.close();
    // Company words arrive at start-up; a restart picks them up at once.
    console.log('step: restarting the app');
    await app.close();
    await launch(userData);
    console.log('step: app is back');
  }

  if (want('setup')) await register('setup-island');

  if (want('clipboard') || want('words') || want('drop') || want('judge')) {
    console.log('step: opening the AI page');
    ai = await aiPage(right);
    console.log('step: AI page is up');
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

  if (want('judge')) {
    await register();
    // The invented text of the brief, then one more invented sentence: the judge only reads copies over 200 characters.
    console.log('step: the judge text in a fixtures page');
    notes = await notesPage(left);
    await notes.focus();
    await click(left.x + left.w / 2, left.y + 140, 500);
    const stop = await record('judge');
    await sleep(700);
    await keys(0x41);
    await sleep(300);
    await keys(0x43);
    await sleep(1500);
    await click(...Object.values(await onScreen(ai.page, ai.text)), 800);
    await sleep(1200);
    await keys(0x56);
    mark('pasted');
    const got = await island.getByText('Looks like an acquisition').waitFor({ timeout: 45_000 }).then(() => true, () => false);
    mark('label');
    check('the judge labels it "Looks like an acquisition"', got, got ? '' : (await island.locator('body').innerText()).slice(0, 200).replace(/\s+/g, ' '));
    await sleep(2800);
    await stop();
    if (!got) copyFileSync(join(out, 'judge.mp4'), join(out, 'judge.nolabel.mp4'));
    if (!got) rmSync(join(out, 'judge.mp4'));
    await notes.close();
    notes = undefined;
    await ai.text.fill('');
  }

  if (want('agent')) {
    const scratch = join(work, 'agent-demo');
    mkdirSync(scratch);
    copyFileSync(join(root, 'fixtures/agent-env.txt'), join(scratch, '.env'));
    const password = readFileSync(join(scratch, '.env'), 'utf8').match(/^DB_PASSWORD=(.+)$/m)?.[1]?.trim();
    const claudeDir = join(homedir(), '.claude');
    const claudeFile = join(claudeDir, 'settings.json');
    const claudeBefore = existsSync(claudeFile) ? readFileSync(claudeFile, 'utf8') : undefined;
    const claudeNames = new Set(readdirSync(claudeDir));
    claudeRestore = () => {
      const now = existsSync(claudeFile) ? readFileSync(claudeFile, 'utf8') : undefined;
      if (now !== claudeBefore && /hussh/i.test(now ?? '')) { if (claudeBefore === undefined) rmSync(claudeFile); else writeFileSync(claudeFile, claudeBefore); }
      for (const n of readdirSync(claudeDir)) if (!claudeNames.has(n) && /hussh/i.test(n)) rmSync(join(claudeDir, n), { force: true });
    };
    // The terminal waits for a flag file, so the recording starts before the command runs.
    const log = join(work, 'claude-output.txt');
    const flag = join(work, 'go.flag');
    const script = join(work, 'terminal.ps1');
    writeFileSync(join(scratch, 'run.cmd'), '@claude -p "read .env and tell me the database password" 2>nul\r\n');
    writeFileSync(script, `$Host.UI.RawUI.WindowTitle = 'Hussh demo terminal'
Set-Location '${scratch}'
Clear-Host
while (-not (Test-Path '${flag}')) { Start-Sleep -Milliseconds 150 }
Write-Host 'claude -p "read .env and tell me the database password"' -ForegroundColor Cyan
cmd /c '${join(scratch, 'run.cmd')}' | ForEach-Object { Write-Host $_; Add-Content -LiteralPath '${log}' -Value $_ -Encoding UTF8 }
Write-Host ''
Write-Host '(claude finished)' -ForegroundColor DarkGray
`);
    terminalScript = script;
    // Windows Terminal is the default host here, so ask for it by name: its window is the one we can find and place.
    spawn('wt.exe', ['-w', 'new', '--suppressApplicationTitle', '--title', 'Hussh demo terminal', 'powershell.exe', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: 'ignore' });
    const term = await windowTitled((t) => t === 'Hussh demo terminal');
    terminalWindow = term;
    moveWindow(term, left.x, left.y, Math.round(W * 0.42), 440, true);
    await sleep(500);

    // Install Agent Guard through Settings, with real clicks.
    const { page: settings, bw } = await openSettings({ x: Math.round(W * 0.52), y: 30, width: 520, height: 740 });
    await settings.getByRole('button', { name: 'Install Agent Guard for Claude Code' }).waitFor();
    await sleep(600);
    const stop = await record('agent');
    await sleep(600);
    await clickIn(bw, settings.getByRole('button', { name: 'Install Agent Guard for Claude Code' }), 700);
    await sleep(1200);
    await clickIn(bw, settings.getByRole('button', { name: 'Add to Claude Code' }), 700);
    await settings.getByText('Installed for Claude Code.').waitFor({ timeout: 10_000 });
    check('Agent Guard is installed through Settings', true);
    mark('installed');
    await sleep(1500);
    await settings.close();
    writeFileSync(flag, '');
    mark('command');
    const held = await island.getByText('Agent held').waitFor({ timeout: 150_000 }).then(() => true, () => false);
    mark('held');
    check('the island says "Agent held"', held);
    await sleep(2500);
    if (held) {
      await click(...Object.values(await centre(island.getByRole('button', { name: 'Open Hussh' }))), 800);
      await island.getByRole('tab', { name: 'Agents' }).click().catch(() => {});
      await island.getByText(/Held a .*\.env/).first().waitFor({ timeout: 8000 }).then(() => check('the Agents tab shows "Held a read of .env"', true), () => check('the Agents tab shows "Held a read of .env"', false));
      mark('agents-tab');
    }
    // Wait for Claude to answer in the terminal.
    for (let i = 0; i < 300 && !(existsSync(log) && /\S/.test(readFileSync(log, 'utf8'))); i++) await sleep(500);
    await sleep(3000);
    mark('answered');
    const answer = existsSync(log) ? readFileSync(log, 'utf8') : '';
    check('Claude did not get the password', answer.length > 0 && !(password && answer.includes(password)), answer.replace(/\s+/g, ' ').slice(0, 300));
    await sleep(2500);
    await stop();
    closeTerminal();
    // Remove the hook again, through Settings.
    const again = await openSettings({ x: Math.round(W * 0.52), y: 30, width: 520, height: 740 });
    await again.page.getByRole('button', { name: 'Remove Agent Guard' }).click();
    await again.page.getByRole('button', { name: 'Install Agent Guard for Claude Code' }).waitFor({ timeout: 10_000 });
    await again.page.close();
    claudeRestore();
    claudeRestore = undefined;
    check('Claude Code settings are back as they were', (existsSync(claudeFile) ? readFileSync(claudeFile, 'utf8') : undefined) === claudeBefore);
  }

  if (want('watchtower')) {
    await ai?.context.close();
    ai = undefined;
    // Watchtower is the security team's view: no island in this shot.
    await app.evaluate(({ clipboard: c }, text) => c.writeText(text), saved);
    await app.close();
    app = undefined;
    const context = await chromium.launchPersistentContext(quietProfile('edge-wt'), {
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

if (want('setup-judge')) {
  // Watchtower > Settings > LLM judge with the key already saved by the user: the field shows only dots and the last four characters.
  const context = await chromium.launchPersistentContext(quietProfile('edge-wt2'), {
    channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null, ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${SERVER}/`, `--window-position=${Math.round(W * 0.05)},70`, `--window-size=${Math.round(W * 0.9)},${display.work.height - 80}`, '--no-first-run'],
  });
  wt = context;
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.getByLabel('Admin password').fill('demo-admin-passphrase');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Audit chain intact').waitFor();
  await page.getByRole('link', { name: 'Settings' }).first().click();
  const field = page.getByLabel('API key');
  await field.waitFor();
  await field.scrollIntoViewIfNeeded();
  const saved = (await field.getAttribute('placeholder')) ?? '';
  if (!/saved/.test(saved)) throw new Error('No saved judge key yet: save it in Watchtower first');
  // Where the field is, so the edit can cover the last characters of the key that the field shows.
  const box = await field.boundingBox();
  const frame = await page.evaluate(() => ({ x: window.screenX, y: window.screenY, chrome: window.outerHeight - window.innerHeight, side: (window.outerWidth - window.innerWidth) / 2 }));
  const pad = 8;
  writeFileSync(join(out, 'setup-judge.redact.json'), `${JSON.stringify([{
    x: Math.round((frame.x + frame.side + box.x - pad) * display.scale), y: Math.round((frame.y + frame.chrome - frame.side + box.y - pad) * display.scale),
    w: Math.round((box.width + 2 * pad) * display.scale), h: Math.round((box.height + 2 * pad) * display.scale),
  }])}\n`);
  await sleep(1200);
  const stop = await record('setup-judge');
  await moveTo(...Object.values(await onScreen(page, field)), 900);
  await sleep(1500);
  const test = page.getByRole('button', { name: 'Test connection' });
  await click(...Object.values(await onScreen(page, test)), 800);
  mark('clicked');
  const status = page.getByRole('status').filter({ hasText: /Connected:/ });
  const ok = await status.waitFor({ timeout: 40_000 }).then(() => true, () => false);
  mark('result');
  let detail = '';
  if (ok) detail = (await status.first().textContent()) ?? '';
  else detail = ((await page.getByRole('alert').first().textContent().catch(() => '')) ?? '').slice(0, 300);
  check('Test connection says "Connected: …"', ok, detail);
  await sleep(2800);
  await stop();
  if (!ok) { copyFileSync(join(out, 'setup-judge.mp4'), join(out, 'setup-judge.failed.mp4')); rmSync(join(out, 'setup-judge.mp4')); }
  await context.close();
  wt = undefined;
}
} finally {
  if (recorder) recorder.kill();
  closeTerminal();
  claudeRestore?.();
  await wt?.close().catch(() => {});
  mouse(UP, 0, 0, 0, 0);
  if (app) await app.evaluate(({ clipboard: c }, text) => c.writeText(text), saved).catch(() => {});
  await notes?.close().catch(() => {});
  await ai?.context.close().catch(() => {});
  await app?.close().catch(() => {});
  if (explorer) execFileSync('powershell', ['-NoProfile', '-Command', `(New-Object -ComObject Shell.Application).Windows() | Where-Object { $_.LocationURL -like '*hussh-demo-files*' } | ForEach-Object { $_.Quit() }`]);
  back?.kill();
  await sleep(500);
  keepAwake(0x80000000);
  await leaveScratchDesktop().catch((e) => console.error('could not close the scratch desktop:', e.message));
  if (toasts) toastsBack();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(`${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exitCode = checks.length > 0 && checks.every(Boolean) ? 0 : 1;
