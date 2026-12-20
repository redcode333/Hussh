import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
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
};

contextBridge.exposeInMainWorld('hussh', api);
