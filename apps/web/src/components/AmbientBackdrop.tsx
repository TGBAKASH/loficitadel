import React from 'react';

/**
 * Clean flat editorial canvas backdrop.
 * Intentionally devoid of glowing orbs, aurora blobs, and floating dot spam.
 */
export const AmbientBackdrop: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none fixed inset-0 z-0"
    style={{ backgroundColor: 'var(--bg)' }}
  />
);
