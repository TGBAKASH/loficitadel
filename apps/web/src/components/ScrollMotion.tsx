import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { acousticDirector } from '../engine';

/**
 * Scroll-reveal wrapper powered by IntersectionObserver (respects prefers-reduced-motion).
 */
export const ScrollReveal: React.FC<{
  children: React.ReactNode;
  delayMs?: number;
  variant?: 'lift' | 'frost' | 'scale';
  className?: string;
}> = ({ children, delayMs = 0, variant = 'frost', className = '' }) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [visible, setVisible] = React.useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });

  React.useEffect(() => {
    if (visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { threshold: 0.04, rootMargin: '0px 0px -32px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  const variantClass = variant === 'scale' ? 'reveal-scale' : variant === 'lift' ? '' : 'reveal-frost';

  return (
    <div
      ref={ref}
      className={`reveal-section ${variantClass} ${visible ? 'is-visible' : ''} ${className}`}
      style={{ transitionDelay: visible && delayMs ? `${delayMs}ms` : undefined }}
    >
      {children}
    </div>
  );
};

/**
 * Cursor-tracked subtle radial spotlight card (Linear / Raycast tactile hover).
 */
export const SpotlightCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}> = ({ children, className = '', style }) => {
  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };
  return (
    <div
      onMouseMove={handleMove}
      onMouseEnter={() => acousticDirector.playHoverTick()}
      className={`spotlight-card ${className}`}
      style={style}
    >
      {children}
    </div>
  );
};

/**
 * Clean in-app `← Back` control synced with real browser history.
 */
export const BackNavButton: React.FC<{
  label?: string;
  onFallbackHome: () => void;
}> = ({ label = 'Back', onFallbackHome }) => (
  <button
    type="button"
    onClick={() => {
      acousticDirector.playTabSlide();
      if (typeof window !== 'undefined' && (window.history.state as { glacierDepth?: number } | null)?.glacierDepth) {
        window.history.back();
      } else {
        onFallbackHome();
      }
    }}
    className="btn-ghost mb-2 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium"
    style={{ color: 'var(--text-secondary)' }}
  >
    <ArrowLeft className="h-3.5 w-3.5" />
    <span>{label}</span>
  </button>
);
