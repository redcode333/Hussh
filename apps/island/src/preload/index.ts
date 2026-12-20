import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { HusshApi, Status } from '../shared/types.ts';

function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: HusshApi = {
  isDev: process.argv.includes('--hussh-dev'),
  analyze: (text) => ipcRenderer.invoke('analyze', text),
  commit: (request) => ipcRenderer.invoke('commit', request),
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
