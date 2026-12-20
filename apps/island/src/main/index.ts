import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, hostname, release, userInfo } from 'node:os';
import { warmUp } from '@hussh/engine';
import trayPath from '../../build/tray.png?asset';
import hookSource from '../../../../hooks/hussh-pretooluse.mjs?raw';
import workerPath from './logic/files/worker.ts?modulePath';
import {
  app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, safeStorage, screen, session, shell, Tray,
  type IpcMainEvent, type IpcMainInvokeEvent,
} from 'electron';
import type { Notice, Status } from '../shared/types.ts';
import { createAgentGuard } from './logic/agent/bridge.ts';
import { agentSetup, copyScript, installGuard, removeGuard, uninstallGuard } from './logic/agent/install.ts';
import { createDropZone } from './logic/files/drop.ts';
import { createScanner } from './logic/files/scanner.ts';
import { createGuard } from './logic/guard/controller.ts';
import { createClipVault, type Sealer } from './logic/guard/vault.ts';
import { glassFor, type Glass } from './logic/glass.ts';
import { pollMs } from './logic/guard/poll.ts';
import { createOutbox } from './logic/outbox.ts';
import { pauseFrom } from './logic/pause.ts';
import { createSession } from './logic/session.ts';
import { openStore } from './logic/store.ts';
import { createSync } from './logic/sync.ts';
import { MARGIN, overIsland, planResize, topCentre, windowSize, type Size } from './logic/window.ts';
import { createClipboard } from './native/clipboard.ts';
import { createForeground } from './native/foreground.ts';
import { loadKeys } from './native/keys.ts';

const SERVER_MS = 30_000;
const RULES_MS = 5 * 60_000;
const FLUSH_MS = 5000;
const KEYS_MS = 25;
const MORPH_MS = 700;
const DRAG_MS = 50;
/** For the file dialog. "All files" is there because .env has no extension to filter by. */
const FILE_TYPES = 'txt md log env json yaml yml csv tsv js ts jsx tsx py java go rb php cs sql sh ps1 pdf docx xlsx zip'.split(' ');
const isDev = !app.isPackaged;

let island: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let notice: Notice | null = null;
let size: Size = windowSize({ width: 280, height: 48 });
let islandSize: Size = { width: 280, height: 48 };
/** Whether the window takes the mouse; otherwise clicks pass through it. */
let interactive = false;
// Decided once the app is ready.
let glass: Glass = 'none';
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

/** With real blur the window is the island, so it sits where the island would. */
const bounds = () => {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const gap = glass === 'none' ? 0 : MARGIN.top;
  return topCentre({ x, y: y + gap, width, height }, size);
};
const place = (): void => island?.setBounds(bounds());

const GLASS_WINDOW = {
  none: { transparent: true, hasShadow: false },
  acrylic: { backgroundColor: '#00000000', backgroundMaterial: 'acrylic' as const, hasShadow: true },
  vibrancy: { transparent: true, vibrancy: 'hud' as const, visualEffectState: 'active' as const, hasShadow: true },
};

function createIsland(): void {
  island = new BrowserWindow({
    ...bounds(),
    ...GLASS_WINDOW[glass],
    frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    webPreferences: {
      ...webPreferences,
      additionalArguments: [...webPreferences.additionalArguments, ...(glass === 'none' ? [] : ['--hussh-blur'])],
    },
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
  settingsWindow = new BrowserWindow({ width: 480, height: 640, useContentSize: true, title: 'Hussh settings', autoHideMenuBar: true, webPreferences });
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
  load(settingsWindow, 'settings');
}

const owlIcon = () => nativeImage.createFromBuffer(readFileSync(trayPath), { scaleFactor: 2 });

/** Claude Code's settings and the copy of the hook they name. */
const claudePaths = () => ({
  settings: join(homedir(), '.claude', 'settings.json'),
  script: join(homedir(), '.hussh', 'hussh-pretooluse.mjs'),
  source: hookSource,
});

const startup = () => ({
  // A development build would register Electron itself.
  available: app.isPackaged,
  on: app.isPackaged && app.getLoginItemSettings().openAtLogin,
});

function createTray(pause: () => void): void {
  tray = new Tray(owlIcon());
  tray.setToolTip('Hussh');
  const open = () => {
    island?.show();
    island?.webContents.send('open');
  };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: open },
    { label: 'Pause for 15 min', click: pause },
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
  const sealer: Sealer = {
    available: () => safeStorage.isEncryptionAvailable(),
    seal: (plain) => safeStorage.encryptString(plain).toString('base64'),
    open: (sealed) => safeStorage.decryptString(Buffer.from(sealed, 'base64')),
  };
  const sync = createSync({ store, connection: () => core.connection(), now: Date.now });
  const core = createSession({ store, vault: sealer, sync, host: hostname(), user: userInfo().username, now: Date.now });
  const outbox = createOutbox(store, (event) => sync.send(event), Date.now);
  const foreground = createForeground(process.pid);
  const keys = loadKeys();

  const status = (): Status => ({ ...guard.view(), notice, drop: drop.view(), agent: agent.view() });
  const pushStatus = (): void => island?.webContents.send('status', status());

  // Without a server nothing is queued: there is nowhere for it to go.
  const flush = async (): Promise<void> => {
    if (!core.connection() || outbox.size() === 0) return;
    await outbox.flush();
    await sync.refreshSummary();
    pushStatus();
  };
  // Without a server nothing is queued.
  const report = (event: unknown): void => {
    if (!core.connection()) return;
    outbox.add(event);
    // On the way out it only goes into the queue, and is sent next time.
    if (!quitting) void flush();
  };
  let quitting = false;
  const guard = createGuard({
    clipboard: createClipboard(),
    foreground: () => foreground.read(),
    store,
    vault: createClipVault(store, sealer),
    rules: () => ({ ...sync.policy(), trust: sync.trust() }),
    report,
    judge: (text) => sync.judge(text),
    detectsPaste: keys !== null,
    now: Date.now,
    changed: pushStatus,
  });

  const drop = createDropZone({
    scan: createScanner(workerPath),
    placeholders: guard.placeholders,
    reserve: guard.reserve,
    rules: () => sync.policy(),
    report,
    cleanedOne: (ts) => store.addFile(ts),
    now: Date.now,
    changed: pushStatus,
  });

  const agent = createAgentGuard({
    file: join(homedir(), '.hussh', 'agent.json'),
    rules: () => sync.policy(),
    report,
    now: Date.now,
    changed: pushStatus,
  });
  const claude = claudePaths();

  const poll = async (): Promise<void> => {
    await sync.refreshSummary();
    try {
      notice = await core.nextNotice();
    } catch {
      // The server is unreachable: keep what is shown and try again later.
    }
    pushStatus();
  };
  // A new word list is compiled as soon as it arrives, not on the next paste.
  let words = -1;
  const loadWords = (): void => {
    const companyList = sync.policy().companyList;
    if ((companyList?.version ?? 0) === words) return;
    words = companyList?.version ?? 0;
    warmUp({ companyList });
  };
  const rules = (): void => void sync.refreshRules().then(() => {
    loadWords();
    agent.syncFile();
  }, () => {});

  // One look at a time: a slow one must not pile up others behind it.
  let looking = false;
  const look = async (): Promise<void> => {
    if (looking) return;
    looking = true;
    try {
      await guard.tick();
    } catch (error) {
      // Never the text itself: only what failed.
      console.error('Clipboard check failed', error instanceof Error ? error.name : typeof error);
    } finally {
      looking = false;
    }
  };

  let pasteWas = false;
  let modifierWas = false;
  const watchKeys = (): void => {
    if (!keys || !guard.watchingPaste()) return;
    // Ctrl goes down before V, which leaves time to swap right after a switch of window.
    const modifier = keys.modifierDown();
    if (modifier && !modifierWas) void look();
    modifierWas = modifier;
    const paste = keys.pasteDown();
    if (paste && !pasteWas) void guard.paste();
    pasteWas = paste;
  };

  handle('open-settings', () => openSettings());
  handle('agent-setup', () => agentSetup(claude));
  handle('agent-install', () => {
    installGuard(claude);
    return agentSetup(claude);
  });
  handle('agent-remove', () => {
    removeGuard(claude);
    return agentSetup(claude);
  });

  handle('startup', () => startup());
  handle('set-startup', (on: unknown) => {
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on === true });
    return startup();
  });

  handle('set-hidden', (hidden: number[]) => guard.setHidden(Array.isArray(hidden) ? hidden : []));
  handle('paste', async () => {
    const window = foreground.last();
    if (!guard.view().clip?.tool) return guard.keepCleaned();
    if (keys && window !== null && (await keys.activate(window))) {
      keys.sendPaste();
      return guard.paste();
    }
    return guard.ready();
  });
  handle('allow-original', async (reason: string) => {
    await guard.allowOriginal(String(reason));
    const window = foreground.last();
    if (keys && window !== null) await keys.activate(window);
  });
  handle('open-company', () => {
    const url = sync.policy().companyTool?.url;
    if (url?.startsWith('https://')) void shell.openExternal(url);
  });
  handle('score-as', (account: unknown) => {
    if (isDev) return guard.scoreAs(account === 'company' || account === 'personal' ? account : null);
    return undefined;
  });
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
    if (result.ok) {
      rules();
      void poll();
    }
    return result;
  });

  handle('drop-files', (paths: unknown) => {
    if (Array.isArray(paths)) void drop.add(paths.filter((p): p is string => typeof p === 'string'));
  });
  handle('choose-files', async () => {
    if (!island) return;
    const chosen = await dialog.showOpenDialog(island, {
      title: 'Choose a file to clean',
      properties: ['openFile', 'multiSelections', 'showHiddenFiles'],
      filters: [{ name: 'Files Hussh can clean', extensions: FILE_TYPES }, { name: 'All files', extensions: ['*'] }],
    });
    if (!chosen.canceled) void drop.add(chosen.filePaths);
  });
  handle('cancel-drop', () => drop.cancel());
  handle('reset-drop', () => drop.reset());
  handle('show-file', (id: unknown) => {
    const path = drop.output(String(id));
    if (path) shell.showItemInFolder(path);
  });
  // The page names a cleaned copy by its id, never by a path.
  ipcMain.on('drag-out', (event, id: unknown) => {
    const path = drop.output(String(id));
    if (!ours(event) || !path) return;
    event.sender.startDrag({ file: path, icon: owlIcon() });
  });

  const takeMouse = (on: boolean): void => {
    interactive = on;
    island?.setIgnoreMouseEvents(!on, { forward: true });
  };
  // A window that lets clicks through is not told of a drag, so look for one.
  let dragged = false;
  const watchDrag = (): void => {
    if (!keys || !island) return;
    const over = keys.mouseDown() && overIsland(screen.getCursorScreenPoint(), island.getBounds(), islandSize, glass);
    if (over && !interactive) {
      dragged = true;
      takeMouse(true);
    } else if (dragged && !over && !keys.mouseDown()) {
      dragged = false;
      // Left alone after the drag; the page takes the mouse again if the pointer is on it.
      if (!overIsland(screen.getCursorScreenPoint(), island.getBounds(), islandSize, glass)) takeMouse(false);
    }
  };

  ipcMain.on('interactive', (event, on: boolean) => {
    if (ours(event)) takeMouse(Boolean(on));
  });
  ipcMain.on('resize', (event, width: number, height: number) => {
    if (!ours(event) || !Number.isFinite(width) || !Number.isFinite(height)) return;
    islandSize = { width: Math.min(width, 1200), height: Math.min(height, 800) };
    const target = windowSize(islandSize, glass);
    // A blurred window shows its whole area, so it cannot be larger than the island for a moment.
    const plan = glass === 'none' ? planResize(size, target) : { now: target, later: null };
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

  glass = glassFor({
    platform: process.platform,
    release: release(),
    reducedTransparency: nativeTheme.prefersReducedTransparency,
    asked: process.env['HUSSH_BLUR'] === '1',
  });
  size = windowSize({ width: 280, height: 48 }, glass);
  createIsland();
  createTray(() => void guard.pause(pauseFrom(Date.now())));
  for (const change of ['display-added', 'display-removed', 'display-metrics-changed'] as const) {
    screen.on(change as 'display-added', place);
  }
  // Warm the engine after the window is up, so the first real paste is fast.
  setImmediate(() => {
    loadWords();
    const next = (): void => void look().finally(() => setTimeout(next, pollMs(guard.watchingPaste())));
    next();
    setInterval(watchKeys, KEYS_MS);
    setInterval(watchDrag, DRAG_MS);
  });
  // The hook is kept up to date on disk, for those who add it to their settings by hand.
  try {
    copyScript(claude);
  } catch (error) {
    console.error('Could not write the Agent Guard hook', error instanceof Error ? error.name : typeof error);
  }
  void agent.start();
  rules();
  void poll();
  setInterval(() => void poll(), SERVER_MS);
  setInterval(rules, RULES_MS);
  setInterval(() => void flush(), FLUSH_MS);

  // Give the clipboard back before going.
  let restored = false;
  app.on('before-quit', (event) => {
    if (restored) return;
    event.preventDefault();
    quitting = true;
    drop.cancel();
    void agent.stop();
    void guard.stop().finally(() => {
      restored = true;
      app.quit();
    });
  });
  app.on('will-quit', () => {
    foreground.stop();
    store.close();
  });
}

// Run by the uninstaller: clean up and leave, without opening anything.
if (process.argv.includes('--remove-agent-guard')) {
  uninstallGuard(claudePaths());
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: false });
  app.exit(0);
} else if (!app.requestSingleInstanceLock()) {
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
