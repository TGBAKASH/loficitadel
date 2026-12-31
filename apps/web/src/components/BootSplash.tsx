import React from 'react';

/**
 * Dismisses the inline frame-0 `#boot-loader` splash smoothly once React has mounted
 * and painted its first shell frame, guaranteeing zero frozen white/black startup lag.
 */
export const BootSplashController: React.FC = () => {
  React.useEffect(() => {
    const el = document.getElementById('boot-loader');
    if (!el) return;
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (reduced) {
      el.remove();
      return;
    }
    let removeTimer = 0;
    const t = window.setTimeout(() => {
      el.classList.add('is-done');
      removeTimer = window.setTimeout(() => {
        el.remove();
      }, 220);
    }, 480);
    return () => {
      window.clearTimeout(t);
      if (removeTimer) window.clearTimeout(removeTimer);
    };
  }, []);

  return null;
};
