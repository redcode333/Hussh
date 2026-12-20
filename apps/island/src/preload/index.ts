import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { HusshApi, Status } from '../shared/types.ts';

function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: HusshApi = {
  isDev: process.argv.includes('--hussh-dev'),
  blur: process.argv.includes('--hussh-blur'),
  setHidden: (hidden) => ipcRenderer.invoke('set-hidden', hidden),
  paste: () => ipcRenderer.invoke('paste'),
  allowOriginal: (reason) => ipcRenderer.invoke('allow-original', reason),
  openCompanyTool: () => ipcRenderer.invoke('open-company'),
  scoreAs: (account) => ipcRenderer.invoke('score-as', account),
  summary: () => ipcRenderer.invoke('summary'),
  status: () => ipcRenderer.invoke('status'),
  onStatus: (listener) => listen<Status>('status', listener),
  onOpen: (listener) => listen('open', listener),
  dismissNotice: (id) => ipcRenderer.invoke('dismiss-notice', id),
  resize: (width, height) => ipcRenderer.send('resize', width, height),
  setInteractive: (interactive) => ipcRenderer.send('interactive', interactive),
  settings: () => ipcRenderer.invoke('settings'),
  register: (serverUrl, code) => ipcRenderer.invoke('register', serverUrl, code),
  // Only a file the person really dropped has a path: a made-up File has none.
  dropFiles: (files) => ipcRenderer.invoke('drop-files', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  chooseFiles: () => ipcRenderer.invoke('choose-files'),
  cancelDrop: () => ipcRenderer.invoke('cancel-drop'),
  resetDrop: () => ipcRenderer.invoke('reset-drop'),
  showInFolder: (id) => ipcRenderer.invoke('show-file', id),
  dragOut: (id) => ipcRenderer.send('drag-out', id),
  openSettings: () => ipcRenderer.invoke('open-settings'),
  agentSetup: () => ipcRenderer.invoke('agent-setup'),
  installAgent: () => ipcRenderer.invoke('agent-install'),
  removeAgent: () => ipcRenderer.invoke('agent-remove'),
  startup: () => ipcRenderer.invoke('startup'),
  setStartup: (on) => ipcRenderer.invoke('set-startup', on),
};

contextBridge.exposeInMainWorld('hussh', api);
