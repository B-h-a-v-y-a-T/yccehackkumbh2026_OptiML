import { AnimatePresence, motion } from 'framer-motion';
import { Activity } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FeedEntry, SessionState } from '../../lib/sessionReducer';
import { percentile } from '../../lib/sessionReducer';
import { THRESHOLDS } from '../../types/rtvi';
import type { VadState } from '../../types/rtvi';
import { cn } from '../../lib/cn';
import type { VoiceLockInfo } from '../../hooks/useMockVoiceSession';

interface Props {
  state: SessionState;
  keytermsEnabled: boolean;
  onToggleKeyterms: (on: boolean) => void;
  /** Live transport only: local speaker verification. */
  voiceLock?: VoiceLockInfo;
}

const VAD_STATES: Array<{ v: VadState; color: string }> = [
  { v: 'IDLE', color: '#94A3B8' },
  { v: 'SPEAKING', color: '#485E75' },
  { v: 'SILENT', color: '#E04028' },
  { v: 'BARGE_IN', color: '#E0336E' },
];

function Section({ title, right, children, className }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('border-b px-4 py-3', className)}>
      <div className="mb-2 flex items-center justify-between">
        <h4 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">{title}</h4>
        {right}
      </div>
      {children}
    </section>
  );
}

function PassBadge({ value, limit }: { value: number | null; limit: number }) {
  if (value === null) return <span className="rounded px-1.5 py-0.5 font-mono text-[10px] text-muted ring-1 ring-inset ring-ink/10">— &lt; {limit} ms</span>;
  const pass = value < limit;
  return (
    <span className={cn('rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ring-1 ring-inset', pass ? 'bg-dusk/10 text-dusk-600 ring-dusk/30 dark:text-dusk-300' : 'bg-rose/10 text-rose ring-rose/30')}>
      {pass ? 'PASS' : 'FAIL'} &lt; {limit} ms
    </span>
  );
}

function BigMs({ value, flashKey, tone }: { value: number | null; flashKey: number; tone: 'dusk' | 'rose' }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={flashKey}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.25 }}
        className="flex items-baseline gap-1 font-mono"
      >
        <span className={cn('text-[34px] font-semibold leading-none tracking-tight', value === null ? 'text-muted/50' : tone === 'rose' ? 'text-ink' : 'text-ink')}>
          {value ?? '———'}
        </span>
        <span className="text-[13px] text-muted">ms</span>
      </motion.div>
    </AnimatePresence>
  );
}

function Spark({ values, limit, color }: { values: number[]; limit: number; color: string }) {
  const v = values.slice(-24);
  if (v.length < 2) return <div className="h-6" />;
  const max = Math.max(limit, ...v);
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * 100},${24 - (x / max) * 22}`).join(' ');
  const ly = 24 - (limit / max) * 22;
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="h-6 w-full">
      <line x1="0" x2="100" y1={ly} y2={ly} stroke="currentColor" className="text-rose/40" strokeDasharray="2 2" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const KIND_STYLE: Record<FeedEntry['kind'], string> = {
  partial: 'text-muted/70 italic',
  final: 'text-ink',
  bot: 'text-tomato-600 dark:text-tomato-400',
  sys: 'text-dusk-600/90 dark:text-dusk-300/80',
  drop: 'text-rose',
};
const KIND_TAG: Record<FeedEntry['kind'], string> = { partial: 'USR~', final: 'USR ', bot: 'BOT ', sys: 'SYS ', drop: 'DROP' };

function fmtTime(ts: number) {
  const d = new Date(ts);
  return `${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${String(Math.floor(d.getMilliseconds() / 10)).padStart(2, '0')}`;
}

export function TelemetryHUD({ state, keytermsEnabled, onToggleKeyterms, voiceLock }: Props) {
  const feedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [state.feed]);

  const p50 = percentile(state.ttfaHistory, 50);
  const p95 = percentile(state.ttfaHistory, 95);
  const b95 = percentile(state.bargeInHistory, 95);
  const langs = state.language.split('/').map((s) => s.trim());

  return (
    <div className="flex h-full min-h-0 flex-col font-mono text-[12px]">
      <div className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
          <Activity size={14} className="text-dusk" /> Judge Telemetry
        </div>
        <span className="text-[10.5px] text-muted">turn #{state.turnId} · stale⊘ {state.staleDropped}</span>
      </div>

      <div className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto">
        <Section title="VAD State">
          <div className="grid grid-cols-4 gap-1">
            {VAD_STATES.map(({ v, color }) => {
              const on = state.vad === v;
              return (
                <div key={v} className={cn('flex flex-col items-center gap-1.5 rounded-lg py-2 transition', on ? 'bg-ink/[0.05] dark:bg-white/[0.06]' : '')}>
                  <motion.span
                    className="h-2.5 w-2.5 rounded-full"
                    animate={{ backgroundColor: on ? color : 'rgba(148,163,184,0.25)', boxShadow: on ? `0 0 12px ${color}` : '0 0 0 transparent', scale: on && v === 'BARGE_IN' ? [1, 1.6, 1] : 1 }}
                    transition={{ duration: v === 'BARGE_IN' ? 0.25 : 0.3 }}
                  />
                  <span className={cn('text-[9.5px] tracking-wide', on ? 'text-ink' : 'text-muted/60')}>{v}</span>
                </div>
              );
            })}
          </div>
        </Section>

        <Section title="TTFA · time-to-first-audio" right={<PassBadge value={state.ttfaMs} limit={THRESHOLDS.ttfaMs} />}>
          <BigMs value={state.ttfaMs} flashKey={state.ttfaHistory.length} tone="dusk" />
          <div className="mt-2 flex items-center gap-4 text-[11px] text-muted">
            <span>p50 <b className="text-ink">{p50 ?? '—'}</b></span>
            <span>p95 <b className="text-ink">{p95 ?? '—'}</b></span>
            <span>n={state.ttfaHistory.length}</span>
          </div>
          <Spark values={state.ttfaHistory} limit={THRESHOLDS.ttfaMs} color="#485E75" />
        </Section>

        <Section title="Barge-in cutoff" right={<PassBadge value={state.bargeInMs} limit={THRESHOLDS.bargeInMs} />}>
          <BigMs value={state.bargeInMs} flashKey={state.bargeInHistory.length} tone="rose" />
          <div className="mt-2 flex items-center gap-4 text-[11px] text-muted">
            <span>p95 <b className="text-ink">{b95 ?? '—'}</b></span>
            <span>n={state.bargeInHistory.length}</span>
          </div>
        </Section>

        <Section title="Detected language">
          <div className="flex items-center gap-1.5">
            {langs.map((l, i) => (
              <span key={l + i} className={cn('rounded-md px-2 py-1 text-[12px] ring-1 ring-inset', i === 0 ? 'bg-tomato/10 text-tomato-600 ring-tomato/25 dark:text-tomato-400' : 'bg-ink/5 text-ink/80 ring-ink/10 dark:bg-white/5')}>
                {l}
              </span>
            ))}
            <span className="ml-1 text-[10.5px] text-muted">code-mix</span>
          </div>
        </Section>

        <Section title="Syllabus Guardrail" right={
          state.guardrail ? (
            <span
              className={cn(
                'rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ring-1 ring-inset',
                state.guardrail.decision === 'OUT_OF_CONTEXT'
                  ? 'bg-rose/10 text-rose ring-rose/30'
                  : state.guardrail.decision === 'BORDERLINE'
                    ? 'bg-tomato/10 text-tomato-600 ring-tomato/30 dark:text-tomato-400'
                    : 'bg-dusk/10 text-dusk-600 ring-dusk/30 dark:text-dusk-300',
              )}
            >
              {state.guardrail.decision === 'OUT_OF_CONTEXT'
                ? 'OUT OF CONTEXT • BLOCKED'
                : state.guardrail.decision === 'ALLOW_CONTROL'
                  ? 'CONTROL ALLOWLIST'
                  : state.guardrail.decision === 'BORDERLINE'
                    ? 'BORDERLINE'
                    : 'IN-SYLLABUS'}
            </span>
          ) : (
            <span className="rounded px-1.5 py-0.5 font-mono text-[10px] text-emerald-600 ring-1 ring-inset ring-emerald-500/30 dark:text-emerald-400">STEM-ONLY</span>
          )
        }>
          {state.guardrail ? (
            <div className="space-y-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-ink">{state.guardrail.source}</span>
                <span className="shrink-0 text-muted">
                  sim <b className="text-ink">{state.guardrail.score.toFixed(2)}</b> · <b className="text-ink">{state.guardrail.latencyMs.toFixed(1)} ms</b>
                </span>
              </div>
              {state.guardrail.query && (
                <p className="truncate text-[10.5px] text-muted">“{state.guardrail.query}”</p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-muted">System prompt guardrail: answers restricted to STEM topics</p>
          )}
        </Section>

        {voiceLock && (
          <Section
            title="Voice lock · local speaker check"
            right={
              <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset', voiceLock.serverLocked ? 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/30 dark:text-emerald-400' : 'text-muted ring-ink/10')}>
                {voiceLock.serverLocked ? 'MY VOICE ONLY' : 'ALL VOICES'}
              </span>
            }
          >
            <div className="grid grid-cols-3 gap-2">
              <div>
                <div className="text-[10px] text-muted">match score</div>
                <div className={cn('text-[18px] font-semibold', voiceLock.score === null ? 'text-muted/50' : voiceLock.verified === false ? 'text-rose' : 'text-emerald-500')}>
                  {voiceLock.score === null ? '—' : voiceLock.score.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted">blocked</div>
                <div className="text-[18px] font-semibold">{voiceLock.blocked}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted">voiceprint</div>
                <div className="pt-1 text-[11px]">{voiceLock.enrolled ? 'RAM only' : voiceLock.available === false ? 'model missing' : 'none'}</div>
              </div>
            </div>
          </Section>
        )}

        <Section title="Dynamic keyterms">
          <label className="flex cursor-pointer items-center justify-between">
            <span>Keyterms: <b className={keytermsEnabled ? 'text-dusk-600 dark:text-dusk-300' : 'text-tomato-600'}>{keytermsEnabled ? 'ON' : 'OFF'}</b></span>
            <span className="flex items-center gap-3">
              <span className="text-muted">{keytermsEnabled ? state.keyterms.length : 0} / {THRESHOLDS.keytermBudget}</span>
              <button
                role="switch"
                aria-checked={keytermsEnabled}
                onClick={() => onToggleKeyterms(!keytermsEnabled)}
                className={cn('relative h-5 w-9 rounded-full transition', keytermsEnabled ? 'bg-dusk' : 'bg-ink/20 dark:bg-white/20')}
              >
                <motion.span layout className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow', keytermsEnabled ? 'right-0.5' : 'left-0.5')} transition={{ type: 'spring', stiffness: 500, damping: 30 }} />
              </button>
            </span>
          </label>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-sunken">
            <motion.div className="h-full bg-dusk" animate={{ width: `${((keytermsEnabled ? state.keyterms.length : 0) / THRESHOLDS.keytermBudget) * 100}%` }} />
          </div>
        </Section>

        <section className="flex min-h-[180px] flex-1 flex-col px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-[10px] uppercase tracking-[0.16em] text-muted">Live transcript feed</h4>
            <span className="flex gap-2 text-[9.5px] text-muted"><i className="text-muted/70">~partial</i><b className="text-ink">final</b></span>
          </div>
          <div ref={feedRef} className="no-scrollbar mask-fade-top min-h-0 flex-1 space-y-1 overflow-y-auto rounded-lg bg-sunken/70 p-2.5 text-[11px] leading-[1.5]">
            {state.feed.map((e) => (
              <div key={e.id} className={cn('flex gap-2', KIND_STYLE[e.kind])}>
                <span className="shrink-0 text-muted/50">{fmtTime(e.ts)}</span>
                <span className="shrink-0 text-muted/70">t{e.turnId}</span>
                <span className="shrink-0 whitespace-pre opacity-80">{KIND_TAG[e.kind]}</span>
                <span className="indic min-w-0 break-words font-mono">{e.text}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
