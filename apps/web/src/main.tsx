import React from 'react';
import ReactDOM from 'react-dom/client';
import './design-system/tokens.css';
import { App } from './App';
import { isSentryEnabled, scrubClientErrorEvent } from './lib/sentryInit';

const PRELOAD_RELOAD_KEY = 'glacier:chunk-reload-ts';
const PRELOAD_RELOAD_COOLDOWN_MS = 15_000;

// Optional opt-in client error scrubbing (zero network calls when VITE_SENTRY_DSN is unset).
if (isSentryEnabled()) {
  window.addEventListener('error', (ev) => {
    const scrubbed = scrubClientErrorEvent({ message: ev.message, url: window.location.href });
    window.dispatchEvent(new CustomEvent('glacier:scrubbed-error', { detail: scrubbed }));
  });
}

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
