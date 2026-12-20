// Windows only. Runs the built app against two local Edge pages, with real copy,
// paste and mouse input, checks each step and records docs/screens/clipboard-guard.gif.
// It takes over the keyboard for about a minute, and stops if another window comes
// to the front. Needs ffmpeg and Edge.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { openWindows } from 'get-windows';
import { _electron, chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const appDir = resolve(import.meta.dirname, '..');
const out = resolve(appDir, '../../docs/screens');
const work = mkdtempSync(join(tmpdir(), 'hussh-demo-'));
mkdirSync(out, { recursive: true });

const user32 = require('koffi').load('user32.dll');
const findWindow = user32.func('intptr __stdcall FindWindowW(str16 cls, str16 title)');
const setFront = user32.func('bool __stdcall SetForegroundWindow(intptr window)');
const getFront = user32.func('intptr __stdcall GetForegroundWindow()');
const key = user32.func('void __stdcall keybd_event(uint8 key, uint8 scan, uint32 flags, uintptr extra)');
const setCursor = user32.func('bool __stdcall SetCursorPos(int x, int y)');
const mouse = user32.func('void __stdcall mouse_event(uint32 flags, uint32 x, uint32 y, uint32 data, uintptr extra)');

const press = async (code) => {
  key(0x11, 0, 0, 0);
  key(code, 0, 0, 0);
  await sleep(60);
  key(code, 0, 2, 0);
  key(0x11, 0, 2, 0);
  await sleep(500);
};

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

const page = (title, note) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui;background:#e9e8e4;margin:0;padding:420px 40px 0}h1{font-size:18px;margin:0 0 8px}
textarea{width:100%;height:120px;font:16px ui-monospace,monospace;padding:12px;border-radius:12px;border:1px solid #c9c8c4}</style>
<h1>${title}</h1><p>${note}</p><textarea spellcheck="false"></textarea>`;

async function openPage(name, title, note, area) {
  const file = join(work, `${name}.html`);
  writeFileSync(file, page(title, note));
  const context = await chromium.launchPersistentContext(join(work, name), {
    channel: 'msedge', headless: false, chromiumSandbox: true, viewport: null, ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${pathToFileURL(file)}`, `--window-position=${area.x},${area.y}`, `--window-size=${area.width},${area.height}`, '--no-first-run'],
  });
  const tab = context.pages()[0] ?? (await context.waitForEvent('page'));
  await tab.locator('textarea').waitFor();
  const window = Number(findWindow(null, title));
  if (!window) throw new Error(`No window titled ${title}`);
  const focus = async () => {
    // A tap of Alt lets a background process change the window in front.
    key(0x12, 0, 0, 0);
    key(0x12, 0, 2, 0);
    setFront(window);
    await sleep(200);
    if (Number(getFront()) !== window) throw new Error('Another window is in front: stopping');
    await tab.locator('textarea').focus();
    await sleep(900);
  };
  const text = tab.locator('textarea');
  return {
    context, window, focus, text,
    async copy(value) {
      await text.fill(value);
      await text.selectText();
      await press(0x43);
    },
    async paste() {
      if (Number(getFront()) !== window) throw new Error('Another window is in front: stopping');
      await text.fill('');
      await press(0x56);
      return text.inputValue();
    },
  };
}

/** An ordinary Edge window, with its address bar, on a host name that resolves to this computer. */
async function openSite(host, title) {
  const keyFile = join(work, 'key.pem');
  const certFile = join(work, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${host}`, '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' });
  const server = createServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><p>Local test page.</p><textarea></textarea>`);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const context = await chromium.launchPersistentContext(join(work, 'site'), {
    channel: 'msedge', headless: false, viewport: null, chromiumSandbox: true, ignoreHTTPSErrors: true,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--host-resolver-rules=MAP ${host} 127.0.0.1:${server.address().port}`, '--no-first-run'],
  });
  const tab = context.pages()[0] ?? (await context.waitForEvent('page'));
  await tab.goto(`https://${host}/c/demo`);
  await sleep(1500);
  const window = (await openWindows()).find((w) => w.title.startsWith(title))?.id;
  if (!window) throw new Error(`No window titled ${title}`);
  return {
    async focus() {
      key(0x12, 0, 0, 0);
      key(0x12, 0, 2, 0);
      setFront(window);
      await sleep(200);
      if (Number(getFront()) !== window) throw new Error('Another window is in front: stopping');
      await tab.locator('textarea').focus();
    },
    async close() {
      await context.close();
      server.closeAllConnections();
      server.close();
    },
  };
}

const app = await _electron.launch({ executablePath: require('electron'), args: [appDir, `--user-data-dir=${join(work, 'hussh')}`], env: { ...process.env } });
let saved = '';
let ai;
let notes;
let site;
let recorder;
try {
  saved = await app.evaluate(({ clipboard }) => clipboard.readText());
  await app.evaluate(({ clipboard }) => clipboard.writeText(''));
  const island = await app.firstWindow();
  const problems = [];
  island.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  island.on('pageerror', (e) => problems.push(e.message));
  app.process().stderr.on('data', (d) => /Cannot|failed|not available/.test(String(d)) && problems.push(String(d).trim()));
  await island.locator('.pill').waitFor();

  const { workArea, scale } = await app.evaluate(({ screen }) => {
    const d = screen.getPrimaryDisplay();
    return { workArea: d.workArea, scale: d.scaleFactor };
  });
  const area = { x: workArea.x + Math.round((workArea.width - 980) / 2), y: workArea.y, width: 980, height: Math.min(700, workArea.height) };
  notes = await openPage('notes', 'Notes - local demo page', 'Not an AI tool.', area);
  ai = await openPage('ai', 'ChatGPT - local demo page', 'Stands in for an AI tool. Nothing here leaves this computer.', area);

  const fake = ['my key is ', 's', 'k-', 'proj-', 'FAKE'.repeat(8)].join('');
  const clipboardText = () => app.evaluate(({ clipboard }) => clipboard.readText());
  await notes.focus();

  const even = (n) => Math.floor((n * scale) / 2) * 2;
  const video = join(work, 'demo.mp4');
  recorder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'gdigrab', '-framerate', '10', '-offset_x', String(even(area.x + 24)), '-offset_y', String(even(area.y)),
    '-video_size', `${even(area.width - 48)}x${even(area.height - 60)}`, '-i', 'desktop', '-pix_fmt', 'yuv420p', video], { stdio: ['pipe', 'inherit', 'inherit'] });
  await sleep(1500);

  await notes.copy(fake);
  await sleep(1200);
  check('copy in a non-AI app shows the caught pill', (await island.getByText('API key copied').count()) === 1);
  check('the clipboard still holds the original there', (await clipboardText()) === fake);
  await island.screenshot({ path: join(out, 'clipboard-caught.png') });

  await ai.focus();
  await sleep(1200);
  check('the AI tool gets the cleaned text on the clipboard', (await clipboardText()) === 'my key is [KEY_1]', await clipboardText());
  check('the island opens the Clipboard tab', (await island.locator('.preview').count()) === 1);
  await island.screenshot({ path: join(out, 'clipboard-guard.png') });
  const pasted = await ai.paste();
  check('pasting there gives [KEY_1]', pasted === 'my key is [KEY_1]', pasted);
  await sleep(800);
  check('the pill says it was pasted safely', (await island.getByText('Pasted safely').count()) === 1);
  await sleep(1500);

  await notes.focus();
  const back = await notes.paste();
  check('back in the other app, pasting gives the original', back === fake);
  await sleep(1500);

  await ai.focus();
  await ai.copy('Put [KEY_1] in your config.');
  await sleep(1200);
  check('a copy from the AI tool is filled back', (await island.getByText('Filled back 1 value').count()) === 1);
  await notes.focus();
  const filled = await notes.paste();
  check('the other app gets the real value', filled === `Put ${fake.slice('my key is '.length)} in your config.`);
  await sleep(1500);

  // The button, clicked with the real mouse, which first gives Hussh the focus.
  await notes.copy(`${fake} again`);
  await ai.focus();
  await ai.text.fill('');
  await sleep(1500);
  const button = island.getByRole('button', { name: 'Paste cleaned' });
  if (await button.count()) {
    const box = await button.boundingBox();
    const win = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds());
    // Node is not DPI aware, so Windows takes these as the same units Electron uses.
    const at = Math.round;
    setCursor(at(win.x + box.x + box.width / 2) - 8, at(win.y + box.y + box.height / 2));
    await sleep(150);
    setCursor(at(win.x + box.x + box.width / 2), at(win.y + box.y + box.height / 2));
    await sleep(300);
    // Real movement, which is what tells a click-through window that the pointer is on it.
    for (const dx of [6, -6, 3, -3]) {
      mouse(1, dx >>> 0, 0, 0, 0);
      await sleep(120);
    }
    mouse(2, 0, 0, 0, 0);
    mouse(4, 0, 0, 0, 0);
    await sleep(150);
    await sleep(1200);
    check('"Paste cleaned" pastes into the AI tool', (await ai.text.inputValue()) === 'my key is [KEY_1] again', await ai.text.inputValue());
  } else check('"Paste cleaned" is offered', false);
  await sleep(2000);

  recorder.stdin.write('q');
  await new Promise((done) => recorder.on('close', done));
  recorder = undefined;
  await new Promise((done, fail) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf',
    'fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer', join(out, 'clipboard-guard.gif')],
  { stdio: 'inherit' }).on('close', (code) => (code === 0 ? done() : fail(new Error('gif failed')))));
  // The exception, after the recording: one original paste, then cleaned again.
  await notes.focus();
  await notes.copy(`${fake} for review`);
  await ai.focus();
  await sleep(1500);
  await island.getByRole('button', { name: 'Paste original with a reason' }).click();
  await island.getByLabel('Reason').fill('demo review');
  await island.getByRole('button', { name: 'Allow original once' }).click();
  await ai.focus();
  const once = await ai.paste();
  check('with a reason, one paste gets the original', once === `${fake} for review`);
  await sleep(1200);
  const after = await ai.paste();
  check('the next paste is cleaned again', after === 'my key is [KEY_1] for review', after);

  // A tab named after a chat, on chatgpt.com: only the address says what it is.
  // The name points at this computer, so nothing goes to the real site.
  site = await openSite('chatgpt.com', 'Debug auth error');
  await notes.focus();
  await notes.copy(`${fake} for the address check`);
  await site.focus();
  await sleep(2000);
  check('a chat-named tab on chatgpt.com is recognised by its address', (await clipboardText()) === 'my key is [KEY_1] for the address check', await clipboardText());
  check('the island names ChatGPT', (await island.getByText('ChatGPT is in front').count()) === 1);

  console.log('problems:', JSON.stringify(problems));
} finally {
  recorder?.kill();
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), saved).catch(() => {});
  await sleep(700);
  await site?.close();
  await ai?.context.close();
  await notes?.context.close();
  await app.close();
  rmSync(work, { recursive: true, force: true });
}
process.exitCode = checks.every(Boolean) && checks.length > 0 ? 0 : 1;
