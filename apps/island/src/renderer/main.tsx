import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import type { HusshApi } from '../shared/types.ts';
import { App } from './App.tsx';
import { Settings } from './Settings.tsx';

declare global {
  interface Window {
    hussh: HusshApi;
  }
}

const settings = window.location.hash === '#settings';
document.body.className = settings ? 'settings-page' : window.hussh.blur ? 'island-page blur' : 'island-page';
const root = document.getElementById('root');
if (root) createRoot(root).render(settings ? <Settings api={window.hussh} /> : <App api={window.hussh} />);
