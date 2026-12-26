import React from 'react';

/**
 * Editorial Arctic Photography Plate (`ArcticImagePlate.tsx`).
 *
 * Features:
 *   - Irregular ice-fracture clip mask (`.ice-plate-mask`)
 *   - Frost-clearing pointer lens (hover clears subtle frosted glaze around cursor)
 *   - Graceful fade-in lazy loading for below-the-fold plates
 *   - Zero artificial neon filters
 */
export const ArcticImagePlate: React.FC<{
  src: string;
  alt: string;
  caption?: string;
  meta?: string;
  aspectClass?: string;
  mask?: boolean;
  priority?: boolean;
  className?: string;
}> = ({
  src,
  alt,
  caption,
  meta,
  aspectClass = 'aspect-[16/9]',
  mask = true,
  priority = false,
  className = '',
}) => {
  const imgRef = React.useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const [pos, setPos] = React.useState({ x: 50, y: 50 });

  React.useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) setLoaded(true);
  }, [src]);

  const handleMove = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height) return;
    setPos({
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    });
  };

  return (
    <figure className={`group space-y-2.5 ${className}`}>
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onMouseMove={handleMove}
        className={`relative w-full overflow-hidden ${aspectClass} ${mask ? 'ice-plate-mask' : ''}`}
        style={{ background: 'var(--surface-inset)' }}
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          className="h-full w-full object-cover"
          style={{
            opacity: loaded ? 1 : 0,
            transform: hovered
              ? 'translate3d(0, calc((var(--sy, 0) - 0.35) * -22px), 0) scale(1.08)'
              : 'translate3d(0, calc((var(--sy, 0) - 0.35) * -22px), 0) scale(1.04)',
            transition: 'opacity 420ms ease, transform 520ms cubic-bezier(0.16, 1, 0.3, 1)',
            willChange: 'transform, opacity',
          }}
        />

        {/* Delicate frost glaze that clears cleanly around the cursor on hover */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-500"
          style={{
            opacity: hovered ? 1 : 0,
            background: `radial-gradient(220px circle at ${pos.x}% ${pos.y}%, transparent 0%, rgba(226, 238, 248, 0.14) 52%, rgba(7, 16, 29, 0.24) 100%)`,
          }}
        />
      </div>

      {(caption || meta) && (
        <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-[11.5px]">
          {caption && <span style={{ color: 'var(--text-secondary)' }}>{caption}</span>}
          {meta && (
            <span className="tabular-mono text-[10px] tracking-[0.04em]" style={{ color: 'var(--text-muted)' }}>
              {meta}
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
};
