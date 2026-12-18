import { Eraser, Eye, Gauge, Lock, LockOpen, Mic, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PenSpeed, WhiteboardTool, WhiteboardZoneId } from '../../types/whiteboard';
import { cn } from '../../lib/cn';
import { WhiteboardDusterSvg } from './WhiteboardDuster';

/**
 * Compact floating Neo-Indic Whiteboard Tool Dock (View vs Duster, Pen Speed,
 * Auto-Wipe Lock protection, and Full-Board Wipe trigger).
 */
export function WhiteboardToolDock({
  tool,
  onToolChange,
  autoWipeLock,
  onToggleLock,
  penSpeed,
  onSpeedChange,
  onWipeFull,
  hasContent,
}: {
  tool: WhiteboardTool;
  onToolChange: (t: WhiteboardTool) => void;
  autoWipeLock: boolean;
  onToggleLock: () => void;
  penSpeed: PenSpeed;
  onSpeedChange: (s: PenSpeed) => void;
  onWipeFull: () => void;
  hasContent: boolean;
}) {
  const nextSpeed = (): PenSpeed => (penSpeed === 'normal' ? 'fast' : penSpeed === 'fast' ? 'instant' : 'normal');

  return (
    <div
      role="toolbar"
      aria-label="Whiteboard tools"
      className="inline-flex flex-wrap items-center gap-1 rounded-full border bg-canvas/90 px-1.5 py-1 shadow-card backdrop-blur-md"
    >
      <button
        type="button"
        onClick={() => onToolChange('view')}
        aria-pressed={tool === 'view'}
        title="Auto / View mode"
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10.5px] font-medium transition',
          tool === 'view' ? 'bg-ink text-canvas shadow-sm' : 'text-muted hover:text-ink',
        )}
      >
        <Eye size={11} /> <span className="hidden sm:inline">View</span>
      </button>

      <button
        type="button"
        onClick={() => onToolChange(tool === 'duster' ? 'view' : 'duster')}
        aria-pressed={tool === 'duster'}
        title="Duster tool — scrub any zone to rub it clean"
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10.5px] font-medium transition',
          tool === 'duster'
            ? 'bg-tomato text-white shadow-sm'
            : 'text-muted hover:bg-tomato/10 hover:text-tomato-600 dark:hover:text-tomato-400',
        )}
      >
        <Eraser size={11} /> <span className="hidden sm:inline">Duster</span>
      </button>

      <span className="mx-0.5 h-3.5 w-px bg-line" aria-hidden />

      <button
        type="button"
        onClick={() => onSpeedChange(nextSpeed())}
        title={`Pen speed: ${penSpeed} (click to cycle)`}
        className="inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[10.5px] text-muted transition hover:bg-ink/5 hover:text-ink"
      >
        <Gauge size={11} className="text-dusk dark:text-dusk-300" />
        <span className="capitalize">{penSpeed}</span>
      </button>

      <button
        type="button"
        onClick={onToggleLock}
        aria-pressed={autoWipeLock}
        title={
          autoWipeLock
            ? 'Protected: AI will not wipe existing zones without your permission or rub'
            : 'Unprotected: New topics auto-wipe previous notes'
        }
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[10.5px] transition',
          autoWipeLock
            ? 'bg-emerald-500/10 text-emerald-700 ring-1 ring-inset ring-emerald-500/30 dark:text-emerald-400'
            : 'text-muted hover:bg-ink/5 hover:text-ink',
        )}
      >
        {autoWipeLock ? <Lock size={11} /> : <LockOpen size={11} />}
        <span className="hidden md:inline">{autoWipeLock ? 'Protected' : 'Auto-Wipe'}</span>
      </button>

      {hasContent && (
        <button
          type="button"
          onClick={onWipeFull}
          title="Wipe full whiteboard with duster"
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[10.5px] text-rose transition hover:bg-rose/10"
        >
          <Trash2 size={11} /> <span className="hidden lg:inline">Wipe All</span>
        </button>
      )}
    </div>
  );
}

const GRID_COLS = 14;
const GRID_ROWS = 8;

/**
 * Interactive pointer/touch scrub surface placed over a `written` Board Zone
 * when Duster mode is active. Tracks brush coverage in an O(1) bitgrid so
 * scrubbing ~25% of the zone (or clicking the quick "Rub Here" button) wipes it cleanly.
 */
export function InteractiveRubOverlay({
  zoneId,
  label,
  onTriggerRub,
}: {
  zoneId: WhiteboardZoneId;
  label: string;
  onTriggerRub: (zoneId: WhiteboardZoneId) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<Uint8Array>(new Uint8Array(GRID_COLS * GRID_ROWS));
  const coveredRef = useRef(0);
  const draggingRef = useRef(false);
  const triggeredRef = useRef(false);

  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [pct, setPct] = useState(0);

  // Keep backing canvas matched to zone box size
  useEffect(() => {
    const el = containerRef.current;
    const cvs = canvasRef.current;
    if (!el || !cvs) return;
    const resize = () => {
      const rect = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cvs.width = Math.max(1, Math.floor(rect.width * dpr));
      cvs.height = Math.max(1, Math.floor(rect.height * dpr));
      const ctx = cvs.getContext('2d');
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scrubAt = useCallback(
    (clientX: number, clientY: number) => {
      const el = containerRef.current;
      const cvs = canvasRef.current;
      if (!el || !cvs || triggeredRef.current) return;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      setCursor({ x, y });
      if (!draggingRef.current) return;

      const ctx = cvs.getContext('2d');
      if (ctx) {
        // Read current --panel RGB so the rub trail matches both Light & Dark theme boards cleanly
        const panelRgb = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim() || '247 242 233';
        const rgbComma = panelRgb.split(/\s+/).join(',');
        ctx.fillStyle = `rgba(${rgbComma}, 0.88)`;
        ctx.beginPath();
        ctx.arc(x, y, 24, 0, Math.PI * 2);
        ctx.fill();
      }

      // Mark grid cells under brush radius
      const cx = Math.floor((x / Math.max(1, rect.width)) * GRID_COLS);
      const cy = Math.floor((y / Math.max(1, rect.height)) * GRID_ROWS);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const gx = cx + dx;
          const gy = cy + dy;
          if (gx >= 0 && gx < GRID_COLS && gy >= 0 && gy < GRID_ROWS) {
            const idx = gy * GRID_COLS + gx;
            if (gridRef.current[idx] === 0) {
              gridRef.current[idx] = 1;
              coveredRef.current += 1;
            }
          }
        }
      }

      const ratio = coveredRef.current / (GRID_COLS * GRID_ROWS);
      setPct(Math.min(100, Math.round((ratio / 0.28) * 100)));
      if (ratio >= 0.28) {
        triggeredRef.current = true;
        draggingRef.current = false;
        onTriggerRub(zoneId);
      }
    },
    [zoneId, onTriggerRub],
  );

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => {
        draggingRef.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        scrubAt(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => scrubAt(e.clientX, e.clientY)}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerLeave={() => {
        draggingRef.current = false;
        setCursor(null);
      }}
      style={{ cursor: 'none', touchAction: 'none' }}
      className="group absolute inset-0 z-20 overflow-hidden rounded-xl border-2 border-dashed border-tomato/40 bg-tomato/[0.025] transition hover:border-tomato/75"
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {/* Quick one-click fallback button for effortless mouse/demo rubbing */}
      <div className="pointer-events-auto absolute right-2 top-2 z-30 flex items-center gap-1.5">
        {pct > 0 && (
          <span className="rounded-full bg-panel/90 px-2 py-0.5 font-mono text-[10px] text-tomato-600 shadow dark:text-tomato-400">
            {pct}%
          </span>
        )}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!triggeredRef.current) {
              triggeredRef.current = true;
              onTriggerRub(zoneId);
            }
          }}
          className="inline-flex items-center gap-1 rounded-full bg-tomato px-2.5 py-1 font-mono text-[10px] font-semibold text-white shadow transition hover:bg-tomato/90"
        >
          <Eraser size={10} /> Rub {label}
        </button>
      </div>

      {/* Subtle hint while dragging isn't active */}
      {!cursor && (
        <div className="pointer-events-none absolute bottom-2 left-3 rounded-full bg-panel/90 px-2.5 py-0.5 font-mono text-[10px] text-muted shadow-sm">
          Drag duster to rub this section
        </div>
      )}

      {/* Custom duster cursor following pointer */}
      {cursor && (
        <div
          aria-hidden
          style={{ transform: `translate3d(${cursor.x - 34}px, ${cursor.y - 24}px, 0)` }}
          className="pointer-events-none absolute left-0 top-0 z-30 will-change-transform"
        >
          <WhiteboardDusterSvg className="h-11 w-16" tilted />
        </div>
      )}
    </div>
  );
}

/**
 * Dashed parchment placeholder shown inside a rubbed-clean Board Zone.
 * Lets the student ask their doubt either by voice or by typing straight into the cleared box.
 */
export function RubbedReadyPlaceholder({
  zoneLabel,
  onAskDoubt,
}: {
  zoneLabel: string;
  onAskDoubt?: (text: string) => void;
}) {
  const [draft, setDraft] = useState('');

  const submit = () => {
    const q = draft.trim();
    if (!q || !onAskDoubt) return;
    setDraft('');
    onAskDoubt(q);
  };

  return (
    <div className="flex h-full min-h-[110px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--ink-blue)]/35 bg-[var(--ink-blue)]/[0.025] p-4 text-center">
      <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-blue)]">
        <Mic size={11} /> {zoneLabel} wiped clean
      </div>
      <p className="font-marker max-w-xs text-[15px] leading-snug text-muted">
        Space cleared — Ask your doubt by voice or write below to solve right here
      </p>
      {onAskDoubt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="mt-0.5 flex w-full max-w-sm items-center gap-1.5 border-b-2 border-[var(--ink-blue)]/40 bg-transparent px-1 py-1 focus-within:border-tomato"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. What if friction is 6 N?"
            className="font-marker min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink-navy)] placeholder:text-muted/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Solve doubt in cleared zone"
            className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-tomato text-white transition hover:bg-tomato/90 disabled:opacity-40"
          >
            <Send size={11} />
          </button>
        </form>
      )}
    </div>
  );
}
