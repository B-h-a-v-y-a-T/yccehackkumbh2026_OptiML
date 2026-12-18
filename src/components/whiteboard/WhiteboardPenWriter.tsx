import { motion } from 'framer-motion';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { PenSpeed } from '../../types/whiteboard';
import { Katex } from '../common/Katex';
import { cn } from '../../lib/cn';

const SPEED_CHAR_MS: Record<PenSpeed, number> = {
  normal: 14,
  fast: 7,
  instant: 0,
};

const SPEED_SWEEP_MS: Record<PenSpeed, number> = {
  normal: 580,
  fast: 280,
  instant: 0,
};

export type MarkerTone = 'red' | 'blue' | 'navy' | 'green';

const MARKER_HEX: Record<MarkerTone, string> = {
  red: '#C8321B',
  blue: '#0F6C7A',
  navy: '#1E334D',
  green: '#147341',
};

export interface PenPoint {
  x: number;
  y: number;
}

/**
 * Tilted Whiteboard Marker SVG positioned cleanly with outer GPU `translate3d`
 * (kept isolated from Framer Motion's transform so `translate3d(x, y)` is never overwritten).
 * The exact marker nib tip lands directly on `(point.x, point.y)` with ±2px writing jitter.
 */
export function WhiteboardPenOverlay({
  active,
  point,
  tone = 'navy',
}: {
  active: boolean;
  point: PenPoint | null;
  tone?: MarkerTone;
}) {
  const [jitterY, setJitterY] = useState(0);

  useEffect(() => {
    if (!active) {
      setJitterY(0);
      return;
    }
    let raf = 0;
    const tick = (t: number) => {
      setJitterY(Math.sin(t * 0.06) * 2.1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  const tipColor = MARKER_HEX[tone] ?? MARKER_HEX.navy;
  const visible = active && point !== null;

  return (
    <div
      aria-hidden
      style={{
        transform: point
          ? `translate3d(${point.x.toFixed(1)}px, ${(point.y + jitterY).toFixed(1)}px, 0)`
          : 'translate3d(-999px, -999px, 0)',
        transition: 'transform 24ms linear',
      }}
      className="pointer-events-none absolute left-0 top-0 z-40 will-change-transform"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: visible ? 1 : 0 }}
        transition={{ duration: 0.14 }}
        className="relative"
      >
        {/* Fresh marker ink point right under the nib */}
        <span
          style={{ backgroundColor: tipColor, boxShadow: `0 0 10px ${tipColor}` }}
          className="absolute -left-[3px] -top-[3px] h-1.5 w-1.5 rounded-full opacity-75"
        />
        {/* Nib tip sits at SVG (2, 60) -> offset (-2px, -51px) on 54x54 viewport */}
        <svg
          width="54"
          height="54"
          viewBox="0 0 64 64"
          fill="none"
          style={{ transform: 'translate(-2px, -51px)' }}
          className="drop-shadow-[0_6px_12px_rgba(30,51,77,0.22)]"
        >
          <g transform="translate(2, 60) rotate(-38)">
            <path d="M0 0 L7 -3.6 L7 3.6 Z" fill={tipColor} />
            <rect x="7" y="-4.2" width="7" height="8.4" rx="1.5" fill="#475569" />
            <rect x="14" y="-5.8" width="8" height="11.6" rx="2" fill={tipColor} />
            <rect x="22" y="-6.2" width="35" height="12.4" rx="4" fill="#FCF9F2" stroke="#CBD5E1" strokeWidth="1.5" />
            <rect x="27" y="-2.2" width="22" height="4.4" rx="2" fill={tipColor} opacity="0.28" />
            <rect x="55" y="-5.2" width="6.5" height="10.4" rx="2.5" fill={tipColor} />
          </g>
        </svg>
      </motion.div>
    </div>
  );
}

/** Sketchy hand-drawn dry-erase marker underline stroke directly under headings / formulas. */
export function MarkerUnderline({
  tone = 'red',
  animate = true,
  className,
}: {
  tone?: MarkerTone;
  animate?: boolean;
  className?: string;
}) {
  const color = MARKER_HEX[tone];
  return (
    <motion.div
      aria-hidden
      initial={animate ? { clipPath: 'inset(0 100% 0 0)' } : { clipPath: 'inset(0 0% 0 0)' }}
      animate={{ clipPath: 'inset(0 0% 0 0)' }}
      transition={{ duration: 0.36, ease: 'easeOut' }}
      className={cn('mt-0.5 h-[6px] w-full overflow-hidden', className)}
    >
      <svg viewBox="0 0 220 8" preserveAspectRatio="none" className="h-full w-full">
        <path
          d="M2 5 Q55 2, 110 4.5 T218 4"
          fill="none"
          stroke={color}
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.72"
        />
      </svg>
    </motion.div>
  );
}

interface Token {
  type: 'text' | 'math' | 'code';
  raw: string;
}

function tokenizeMixed(text: string): Token[] {
  return text
    .split(/(\$[^$]+\$|`[^`]+`)/g)
    .filter(Boolean)
    .map((part) => {
      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        return { type: 'math', raw: part.slice(1, -1) };
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return { type: 'code', raw: part.slice(1, -1) };
      }
      return { type: 'text', raw: part };
    });
}

/**
 * Progressive character-by-character handwritten text reveal with an inline zero-width-space
 * caret `<span ref={caretRef}>\u200B</span>` reporting exact baseline coordinates to the Marker.
 */
export function PenText({
  text,
  active,
  done = false,
  speed = 'normal',
  interrupted = false,
  boardRef,
  onCaretMove,
  onDone,
  className,
}: {
  text: string;
  active: boolean;
  done?: boolean;
  speed?: PenSpeed;
  interrupted?: boolean;
  boardRef?: RefObject<HTMLDivElement | null>;
  onCaretMove?: (pt: PenPoint) => void;
  onDone?: () => void;
  className?: string;
}) {
  const tokens = useMemo(() => tokenizeMixed(text), [text]);
  const totalSteps = useMemo(
    () => tokens.reduce((acc, tok) => acc + (tok.type === 'text' ? tok.raw.length : 1), 0),
    [tokens],
  );

  const [revealed, setRevealed] = useState(() => (done || speed === 'instant' ? totalSteps : 0));
  const caretRef = useRef<HTMLSpanElement | null>(null);
  const doneNotifiedRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onCaretMoveRef = useRef(onCaretMove);
  onCaretMoveRef.current = onCaretMove;

  useEffect(() => {
    doneNotifiedRef.current = false;
    if (done || speed === 'instant') {
      setRevealed(totalSteps);
      return;
    }
    if (!active) {
      setRevealed(0);
      return;
    }
    setRevealed(0);
  }, [text, done, speed, active, totalSteps]);

  useEffect(() => {
    if (done || interrupted || speed === 'instant') {
      setRevealed(totalSteps);
      if (active && !doneNotifiedRef.current) {
        doneNotifiedRef.current = true;
        onDoneRef.current?.();
      }
      return;
    }
    if (!active) return;

    if (revealed >= totalSteps) {
      if (!doneNotifiedRef.current) {
        doneNotifiedRef.current = true;
        onDoneRef.current?.();
      }
      return;
    }

    const delay = SPEED_CHAR_MS[speed];
    const id = window.setTimeout(() => {
      setRevealed((r) => Math.min(totalSteps, r + (speed === 'fast' ? 4 : 2)));
    }, delay);
    return () => window.clearTimeout(id);
  }, [active, done, interrupted, speed, revealed, totalSteps]);

  useLayoutEffect(() => {
    if (!active || interrupted || done || speed === 'instant') return;
    const caret = caretRef.current;
    const board = boardRef?.current;
    if (!caret || !board || !onCaretMoveRef.current) return;
    const cRect = caret.getBoundingClientRect();
    const bRect = board.getBoundingClientRect();
    if (cRect.height > 0 && bRect.width > 0) {
      onCaretMoveRef.current({
        x: cRect.left - bRect.left + 2,
        y: cRect.top - bRect.top + cRect.height * 0.72,
      });
    }
  }, [revealed, active, interrupted, done, speed, boardRef]);

  let remaining = revealed;
  const rendered: ReactNode[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (remaining <= 0) break;
    if (tok.type === 'text') {
      const slice = tok.raw.slice(0, remaining);
      remaining -= slice.length;
      rendered.push(<span key={i}>{slice}</span>);
    } else if (tok.type === 'math') {
      remaining -= 1;
      rendered.push(<Katex key={i} latex={tok.raw} className="mx-0.5 inline-block align-baseline" />);
    } else {
      remaining -= 1;
      rendered.push(
        <code key={i} className="mx-0.5 rounded bg-ink/[0.06] px-1 py-0.5 font-mono text-[0.88em]">
          {tok.raw}
        </code>,
      );
    }
  }

  return (
    <span className={className}>
      {rendered}
      {active && !done && revealed < totalSteps && !interrupted && (
        <span ref={caretRef} className="inline select-none text-[1em] leading-none" aria-hidden>
          &#8203;
        </span>
      )}
    </span>
  );
}

/**
 * Left-to-right clip-path sweep for KaTeX equations, gliding the marker nib horizontally across the math.
 */
export function PenSweepReveal({
  active,
  done = false,
  speed = 'normal',
  interrupted = false,
  boardRef,
  onCaretMove,
  onDone,
  children,
  className,
}: {
  active: boolean;
  done?: boolean;
  speed?: PenSpeed;
  interrupted?: boolean;
  boardRef?: RefObject<HTMLDivElement | null>;
  onCaretMove?: (pt: PenPoint) => void;
  onDone?: () => void;
  children: ReactNode;
  className?: string;
}) {
  const [pct, setPct] = useState(() => (done || speed === 'instant' ? 100 : 0));
  const boxRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onCaretMoveRef = useRef(onCaretMove);
  onCaretMoveRef.current = onCaretMove;

  useEffect(() => {
    doneRef.current = false;
    if (done || interrupted || speed === 'instant') {
      setPct(100);
      if (active && !doneRef.current) {
        doneRef.current = true;
        onDoneRef.current?.();
      }
      return;
    }
    if (!active) {
      setPct(0);
      return;
    }

    const duration = Math.max(120, SPEED_SWEEP_MS[speed]);
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setPct(eased * 100);

      const el = boxRef.current;
      const board = boardRef?.current;
      if (el && board && onCaretMoveRef.current) {
        const er = el.getBoundingClientRect();
        const br = board.getBoundingClientRect();
        // Track right across the middle-center formula width instead of the full box edges
        const pad = Math.min(er.width * 0.22, 60);
        const startX = er.left - br.left + pad;
        const spanW = Math.max(40, er.width - pad * 2);
        onCaretMoveRef.current({
          x: startX + spanW * eased,
          y: er.top - br.top + er.height * 0.56 + Math.sin(p * Math.PI * 5) * 4,
        });
      }

      if (p < 1) {
        raf = requestAnimationFrame(step);
      } else if (!doneRef.current) {
        doneRef.current = true;
        onDoneRef.current?.();
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [active, done, interrupted, speed, boardRef]);

  const insetRight = Math.max(0, 100 - pct);

  return (
    <div
      ref={boxRef}
      style={{
        clipPath: insetRight <= 0.1 ? 'inset(0 0% 0 0)' : `inset(0 ${insetRight.toFixed(1)}% 0 0)`,
      }}
      className={cn('will-change-[clip-path]', className)}
    >
      {children}
    </div>
  );
}
