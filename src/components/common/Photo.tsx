import { motion } from 'framer-motion';
import { useState } from 'react';
import { PHOTOS, unsplash } from '../../data/images';
import type { PhotoKey } from '../../data/images';
import { cn } from '../../lib/cn';

interface Props {
  name: PhotoKey;
  width?: number;
  className?: string;
  imgClassName?: string;
  /** Slate-blue duotone wash for an on-brand look. */
  tint?: boolean;
}

/** Lazy, fade-in photo with a branded fallback if the network image fails. */
export function Photo({ name, width = 1000, className, imgClassName, tint }: Props) {
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading');
  const p = PHOTOS[name];
  return (
    <div className={cn('relative overflow-hidden bg-[radial-gradient(circle_at_30%_30%,#F7F2E9,#E2D6C2)]', className)}>
      {state !== 'err' && (
        <motion.img
          src={unsplash(p.id, width)}
          srcSet={`${unsplash(p.id, Math.round(width / 2))} ${Math.round(width / 2)}w, ${unsplash(p.id, width)} ${width}w`}
          sizes={`${width}px`}
          alt={p.alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setState('ok')}
          onError={() => setState('err')}
          initial={{ opacity: 0, scale: 1.06 }}
          animate={state === 'ok' ? { opacity: 1, scale: 1 } : {}}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          className={cn('h-full w-full object-cover', imgClassName)}
        />
      )}
      {state === 'err' && (
        <div className="absolute inset-0 grid place-items-center font-serif text-5xl text-dusk/30" aria-label={p.alt}>
          अ λ
        </div>
      )}
      {tint && <div aria-hidden className="pointer-events-none absolute inset-0 bg-dusk/15 mix-blend-multiply" />}
    </div>
  );
}
