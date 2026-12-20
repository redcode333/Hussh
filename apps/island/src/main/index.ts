import { join } from 'node:path';
import { hostname, userInfo } from 'node:os';
import { detect, warmUp } from '@hussh/engine';
import {
  app, BrowserWindow, clipboard, ipcMain, Menu, nativeImage, safeStorage, screen, session, Tray,
  type IpcMainEvent, type IpcMainInvokeEvent,
} from 'electron';
import type { CommitRequest, Notice, Status } from '../shared/types.ts';
import { isPaused, pauseFrom } from './logic/pause.ts';
import { createSession } from './logic/session.ts';
import { openStore } from './logic/store.ts';
import { planResize, topCentre, windowSize, type Size } from './logic/window.ts';
import { trayBitmap } from './tray-icon.ts';

const POLL_MS = 30_000;
const MORPH_MS = 700;
const isDev = !app.isPackaged;

let island: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let pausedUntil: number | null = null;
let notice: Notice | null = null;
let size: Size = windowSize({ width: 280, height: 48 });
let shrink: NodeJS.Timeout | undefined;

const preload = join(import.meta.dirname, '../preload/index.cjs');
const webPreferences = {
  preload,
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  additionalArguments: isDev ? ['--hussh-dev'] : [],
};

function load(window: BrowserWindow, hash = ''): void {
  const url = process.env['ELECTRON_RENDERER_URL'];
  if (url) void window.loadURL(`${url}#${hash}`);
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'), { hash });
}

const place = (): void => {
  island?.setBounds(topCentre(screen.getPrimaryDisplay().workArea, size));
};

function createIsland(): void {
  island = new BrowserWindow({
    ...topCentre(screen.getPrimaryDisplay().workArea, size),
    frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, webPreferences,
  });
  island.setAlwaysOnTop(true, 'screen-saver');
  island.setIgnoreMouseEvents(true, { forward: true });
  island.once('ready-to-show', () => island?.showInactive());
  load(island);
}

function openSettings(): void {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({ width: 440, height: 380, useContentSize: true, resizable: false, title: 'Hussh settings', autoHideMenuBar: true, webPreferences });
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
  load(settingsWindow, 'settings');
}

const status = (): Status => ({ pausedUntil: isPaused(pausedUntil, Date.now()) ? pausedUntil : null, notice });
const pushStatus = (): void => island?.webContents.send('status', status());

function createTray(): void {
  tray = new Tray(nativeImage.createFromBitmap(trayBitmap(32), { width: 32, height: 32, scaleFactor: 2 }));
  tray.setToolTip('Hussh');
  const open = () => {
    island?.show();
    island?.webContents.send('open');
  };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: open },
    {
      label: 'Pause for 15 min',
      click: () => {
        pausedUntil = pauseFrom(Date.now());
        setTimeout(pushStatus, pausedUntil - Date.now() + 100);
        pushStatus();
      },
    },
    { label: 'Settings', click: openSettings },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', open);
}

/** Only our own windows may call in. */
const ours = (event: IpcMainEvent | IpcMainInvokeEvent): boolean =>
  [island, settingsWindow].some((w) => w?.webContents.mainFrame === event.senderFrame);

function handle(channel: string, listener: (...args: never[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!ours(event)) throw new Error('Refused');
    return listener(...(args as never[]));
  });
}

function start(): void {
  const store = openStore(join(app.getPath('userData'), 'hussh.db'));
  const core = createSession({
    store,
    vault: {
      available: () => safeStorage.isEncryptionAvailable(),
      seal: (plain) => safeStorage.encryptString(plain).toString('base64'),
      open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')),
    },
    writeClipboard: (text) => clipboard.writeText(text),
    host: hostname(),
    user: userInfo().username,
    now: Date.now,
  });

  const poll = async (): Promise<void> => {
    try {
      notice = await core.nextNotice();
      pushStatus();
    } catch {
      // The server is unreachable: keep what is shown and try again later.
    }
  };

  handle('analyze', (text: string) => ({ findings: detect(String(text)) }));
  handle('commit', async (request: CommitRequest) => ({ hidden: (await core.commit(request)).hidden }));
  handle('summary', () => core.summary());
  handle('status', () => status());
  handle('dismiss-notice', (id: string) => {
    core.dismiss(String(id));
    notice = null;
    void poll();
  });
  handle('settings', () => core.settings());
  handle('register', async (url: string, code: string) => {
    const result = await core.register(String(url), String(code));
    if (result.ok) void poll();
    return result;
  });

  ipcMain.on('interactive', (event, interactive: boolean) => {
    if (ours(event)) island?.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.on('resize', (event, width: number, height: number) => {
    if (!ours(event) || !Number.isFinite(width) || !Number.isFinite(height)) return;
    const target = windowSize({ width: Math.min(width, 1200), height: Math.min(height, 800) });
    const plan = planResize(size, target);
    clearTimeout(shrink);
    size = plan.now;
    place();
    if (plan.later) {
      shrink = setTimeout(() => {
        size = target;
        place();
      }, MORPH_MS);
    }
  });

  createIsland();
  createTray();
  for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
    screen.on(change as 'display-added', place);
  }
  // Warm the engine after the window is up, so the first real paste is fast.
  setImmediate(() => warmUp());
  void poll();
  setInterval(() => void poll(), POLL_MS);
  app.on('will-quit', () => store.close());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
  });
  // The island lives in the tray: closing the settings window must not quit it.
  app.on('window-all-closed', () => {});
  void app.whenReady().then(() => {
    app.dock?.hide();
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
    start();
  });
}
