import { motion } from 'framer-motion';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { PenSpeed } from '../../types/whiteboard';
import { Katex } from '../common/Katex';
import { cn } from '../../lib/cn';

const SPEED_CHAR_MS: Record<PenSpeed, number> = {
  normal: 16,
  fast: 7,
  instant: 0,
};

const SPEED_SWEEP_MS: Record<PenSpeed, number> = {
  normal: 720,
  fast: 340,
  instant: 0,
};

export interface PenPoint {
  x: number;
  y: number;
}

/**
 * Sleek tilted Whiteboard Marker SVG positioned cleanly via GPU-composited `translate3d`.
 * The SVG tip sits at (0, 0) inside the overlay wrapper so `(x, y)` tracks the nib directly.
 */
export function WhiteboardPenOverlay({
  active,
  point,
  tone = 'tomato',
}: {
  active: boolean;
  point: PenPoint | null;
  tone?: 'tomato' | 'teal';
}) {
  const [jitterY, setJitterY] = useState(0);

  useEffect(() => {
    if (!active) {
      setJitterY(0);
      return;
    }
    let raf = 0;
    const tick = (t: number) => {
      // ±2px rapid vertical hand-writing oscillation
      setJitterY(Math.sin(t * 0.055) * 2);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  const tipColor = tone === 'teal' ? '#0EA5A4' : '#E04028';

  return (
    <motion.div
      aria-hidden
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{
        opacity: active && point ? 1 : 0,
        scale: active && point ? 1 : 0.9,
      }}
      transition={{ duration: 0.18 }}
      style={{
        transform: point
          ? `translate3d(${Math.round(point.x)}px, ${Math.round(point.y + jitterY)}px, 0)`
          : 'translate3d(-999px, -999px, 0)',
        transition: 'transform 45ms linear',
      }}
      className="pointer-events-none absolute left-0 top-0 z-40 will-change-transform"
    >
      {/* Nib sits at exact (0, 0), marker barrel leans up-right like a real right-hand grip */}
      <svg
        width="54"
        height="54"
        viewBox="0 0 64 64"
        fill="none"
        className="-translate-y-[52px] drop-shadow-[0_6px_12px_rgba(35,49,64,0.22)]"
      >
        <g transform="translate(2, 60) rotate(-38)">
          {/* Nib tip at local (0,0) */}
          <path d="M0 0 L7 -4 L7 4 Z" fill={tipColor} />
          {/* Nib collar */}
          <rect x="7" y="-4.5" width="7" height="9" rx="1.5" fill="#475569" />
          {/* Grip ring */}
          <rect x="14" y="-6" width="8" height="12" rx="2" fill={tipColor} opacity="0.92" />
          {/* Marker barrel */}
          <rect x="22" y="-6.5" width="36" height="13" rx="4" fill="#F8F5EE" stroke="#CBD5E1" strokeWidth="1.5" />
          {/* Brand stripe */}
          <rect x="27" y="-2.5" width="22" height="5" rx="2" fill={tipColor} opacity="0.22" />
          {/* End cap */}
          <rect x="56" y="-5.5" width="6" height="11" rx="2.5" fill="#334155" />
        </g>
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
 * Progressive character-by-character handwritten text reveal with an inline caret
 * `<span ref={caretRef} />` reporting real coordinates relative to `boardRef`.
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
  // Count discrete reveal steps: each char in plain text = 1 step; each math/code block = 1 step.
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
      setRevealed((r) => Math.min(totalSteps, r + (speed === 'fast' ? 4 : 3)));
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
    if (cRect.height > 0) {
      onCaretMoveRef.current({
        x: cRect.left - bRect.left,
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
        <code key={i} className="mx-0.5 rounded bg-sunken px-1.5 py-0.5 font-mono text-[0.9em]">
          {tok.raw}
        </code>,
      );
    }
  }

  return (
    <span className={className}>
      {rendered}
      {active && !done && revealed < totalSteps && !interrupted && (
        <span ref={caretRef} className="inline-block h-[1em] w-[1px] align-baseline opacity-0" aria-hidden />
      )}
    </span>
  );
}

/**
 * Left-to-right clip-path sweep for KaTeX equations, code cards, and SVG plots,
 * gliding the pen nib horizontally across the revealed edge.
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
      // Smooth easeOutCubic
      const eased = 1 - Math.pow(1 - p, 3);
      setPct(eased * 100);

      const el = boxRef.current;
      const board = boardRef?.current;
      if (el && board && onCaretMoveRef.current) {
        const er = el.getBoundingClientRect();
        const br = board.getBoundingClientRect();
        onCaretMoveRef.current({
          x: er.left - br.left + er.width * eased,
          y: er.top - br.top + er.height * 0.55 + Math.sin(p * Math.PI * 6) * 3,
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
