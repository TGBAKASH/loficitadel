import React from 'react';

/**
 * Dismisses the inline frame-0 `#boot-loader` splash smoothly once React has mounted
 * and painted its first shell frame, guaranteeing zero frozen white/black startup lag.
 */
export const BootSplashController: React.FC = () => {
  React.useEffect(() => {
    const el = document.getElementById('boot-loader');
    if (!el) return;
    const t = window.setTimeout(() => {
      el.classList.add('is-done');
      window.setTimeout(() => {
        el.remove();
      }, 280);
    }, 60);
    return () => window.clearTimeout(t);
  }, []);

  return null;
};
