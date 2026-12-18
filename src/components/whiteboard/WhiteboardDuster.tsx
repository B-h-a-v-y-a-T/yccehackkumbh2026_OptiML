import { motion } from 'framer-motion';
import { useEffect, useMemo } from 'react';
import { cn } from '../../lib/cn';

/** Warm wood + charcoal felt whiteboard duster SVG. */
export function WhiteboardDusterSvg({ className, tilted = true }: { className?: string; tilted?: boolean }) {
  return (
    <svg
      width="74"
      height="48"
      viewBox="0 0 84 54"
      fill="none"
      className={cn(tilted && '-rotate-12', 'drop-shadow-[0_10px_18px_rgba(35,49,64,0.28)]', className)}
    >
      {/* Felt erasing pad */}
      <rect x="6" y="28" width="72" height="17" rx="5" fill="#2A3441" stroke="#475569" strokeWidth="1.5" />
      <rect x="10" y="39" width="64" height="5" rx="2.5" fill="#1E2530" />
      {/* Subtle Neo-Indic terracotta trim band */}
      <rect x="6" y="24" width="72" height="5" rx="2" fill="#E04028" opacity="0.88" />
      {/* Warm wooden handle */}
      <rect x="10" y="8" width="64" height="17" rx="7" fill="#C68E5D" stroke="#9B6639" strokeWidth="1.5" />
      {/* Wood grain highlight */}
      <path d="M18 14 H56 M24 19 H64" stroke="#E0B185" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

const DUST_MOTES = Array.from({ length: 14 }, (_, i) => ({
  id: i,
  left: `${12 + ((i * 23) % 78)}%`,
  top: `${16 + ((i * 19) % 68)}%`,
  size: 4 + (i % 4) * 2,
  delay: (i % 6) * 0.055,
  dx: ((i % 2 === 0 ? 1 : -1) * (10 + (i % 3) * 8)),
  dy: 10 + (i % 4) * 6,
}));

/**
 * Animated duster sweep across either a single Board Zone or the full whiteboard.
 * Synchronizes a directional wipe overlay + soft chalk/ink dust particles behind
 * a diagonal zig-zag duster path.
 */
export function WhiteboardDusterSweep({
  active,
  variant = 'zone',
  durationMs,
  onComplete,
}: {
  active: boolean;
  variant?: 'zone' | 'full';
  durationMs?: number;
  onComplete?: () => void;
}) {
  const duration = durationMs ? durationMs / 1000 : variant === 'full' ? 0.65 : 0.52;

  useEffect(() => {
    if (!active || !onComplete) return;
    const id = window.setTimeout(onComplete, duration * 1000);
    return () => window.clearTimeout(id);
  }, [active, duration, onComplete]);

  const sweepKeys = useMemo(
    () =>
      variant === 'full'
        ? {
            x: ['4%', '76%', '10%', '80%', '18%', '88%'],
            y: ['8%', '24%', '46%', '62%', '80%', '86%'],
          }
        : {
            x: ['6%', '72%', '12%', '78%'],
            y: ['12%', '36%', '62%', '80%'],
          },
    [variant],
  );

  if (!active) return null;

  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 z-30 overflow-hidden',
        variant === 'full' ? 'rounded-[22px]' : 'rounded-2xl',
      )}
    >
      {/* Directional board-colored wipe curtain passing behind the duster */}
      <motion.div
        initial={{ clipPath: 'inset(0 100% 0 0)', opacity: 0.96 }}
        animate={{ clipPath: 'inset(0 0% 0 0)', opacity: 1 }}
        transition={{ duration: duration * 0.9, ease: [0.22, 1, 0.36, 1] }}
        className="absolute inset-0 bg-panel/95 backdrop-blur-[1px]"
      />

      {/* Soft fading ink/chalk dust particles */}
      {DUST_MOTES.map((m) => (
        <motion.span
          key={m.id}
          initial={{ opacity: 0, scale: 0.4, x: 0, y: 0 }}
          animate={{ opacity: [0, 0.65, 0], scale: [0.5, 1.25, 0.8], x: m.dx, y: m.dy }}
          transition={{ duration: 0.48, delay: m.delay, ease: 'easeOut' }}
          style={{ left: m.left, top: m.top, width: m.size, height: m.size }}
          className="absolute rounded-full bg-muted/40 blur-[1px]"
        />
      ))}

      {/* Zig-zag animated duster */}
      <motion.div
        initial={{ left: sweepKeys.x[0], top: sweepKeys.y[0], opacity: 0, scale: 0.9 }}
        animate={{
          left: sweepKeys.x,
          top: sweepKeys.y,
          opacity: [0, 1, 1, 1, 0],
          scale: [0.95, 1.04, 1, 1.02, 0.92],
        }}
        transition={{ duration, ease: 'easeInOut' }}
        className="absolute -translate-x-1/2 -translate-y-1/2 will-change-transform"
      >
        <WhiteboardDusterSvg />
      </motion.div>
    </div>
  );
}
