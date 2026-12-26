import React from 'react';
import ReactDOM from 'react-dom/client';
import './design-system/tokens.css';
import { App } from './App';

const PRELOAD_RELOAD_KEY = 'glacier:chunk-reload-ts';
const PRELOAD_RELOAD_COOLDOWN_MS = 15_000;

// Auto-recover once when a browser tab opened before a redeploy requests a stale lazy chunk.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const last = Number(window.sessionStorage.getItem(PRELOAD_RELOAD_KEY) ?? '0');
    const now = Date.now();
    if (!Number.isFinite(last) || now - last > PRELOAD_RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(now));
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
