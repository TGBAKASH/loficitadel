import React from 'react';

/**
 * Subtle atmospheric radial wash adapting cleanly between Arctic Daylight (light)
 * and Glacier Midnight (dark) — crisp daylight sky tint without noisy blob spam.
 */
export const AmbientBackdrop: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none fixed inset-0 z-0"
    style={{
      backgroundColor: 'var(--bg)',
      backgroundImage: 'var(--bg-wash), var(--bg-wash-2)',
    }}
  />
);
