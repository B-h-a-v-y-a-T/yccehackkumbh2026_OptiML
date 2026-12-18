import { LineChart as LineIcon } from 'lucide-react';
import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MiniPlotCard } from '../../types/rtvi';
import { CardShell } from './CardShell';

const PALETTE = ['#485E75', '#E0336E', '#E04028', '#94A3B8', '#0EA5A4'];

/** Prettifies "O(n^2)" → "O(n²)" for labels. */
const pretty = (s: string) => s.replace(/\^2\b/g, '²').replace(/\^3\b/g, '³');

/**
 * Person 2's `series: [{ name, points: [{x, y}] }]` → Recharts rows `[{ x, s0, s1, … }]`.
 * Series may have different x values; gaps are bridged with `connectNulls`.
 */
export function toRechartsRows(series: MiniPlotCard['series']) {
  const xs = Array.from(new Set(series.flatMap((s) => s.points.map((p) => p.x)))).sort((a, b) => a - b);
  const lookup = series.map((s) => new Map(s.points.map((p) => [p.x, p.y])));
  return xs.map((x) => {
    const row: Record<string, number> = { x };
    lookup.forEach((m, i) => {
      const y = m.get(x);
      if (y !== undefined) row[`s${i}`] = y;
    });
    return row;
  });
}

function paramText(v: unknown): string {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'object') {
    const j = JSON.stringify(v);
    return j.length > 24 ? `${j.slice(0, 23)}…` : j;
  }
  return String(v);
}

export function MiniPlotView({ card, size = 'lg' }: { card: MiniPlotCard; size?: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  const rows = useMemo(() => toRechartsRows(card.series), [card.series]);
  const params = Object.entries(card.params ?? {});

  return (
    <CardShell
      icon={LineIcon}
      kind="mini_plot"
      title={pretty(card.title)}
      size={size}
      accent="dusk"
      right={
        <div className="hidden flex-wrap items-center justify-end gap-1.5 sm:flex">
          {card.plot_kind && (
            <span className="rounded-md bg-dusk/10 px-2 py-0.5 font-mono text-[10.5px] text-dusk-600 ring-1 ring-inset ring-dusk/20 dark:text-dusk-300">{card.plot_kind}</span>
          )}
          {lg &&
            params.map(([k, v]) => (
              <span key={k} className="rounded-md bg-ink/[0.04] px-2 py-0.5 font-mono text-[10.5px] text-muted dark:bg-white/5">
                {k}: {paramText(v)}
              </span>
            ))}
        </div>
      }
    >
      <div className="h-full min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 18, bottom: lg ? 18 : 0, left: lg ? 8 : -18 }}>
            <CartesianGrid strokeDasharray="3 4" vertical={false} />
            <XAxis
              dataKey="x"
              type="number"
              domain={['dataMin', 'dataMax']}
              tickLine={false}
              axisLine={false}
              label={lg ? { value: card.x_label, position: 'insideBottom', offset: -10, fontSize: 12 } : undefined}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={lg ? 56 : 40}
              label={lg ? { value: card.y_label, angle: -90, position: 'insideLeft', offset: 4, fontSize: 12, style: { textAnchor: 'middle' } } : undefined}
            />
            {lg && (
              <Tooltip
                cursor={{ stroke: 'rgba(224,64,40,0.35)', strokeDasharray: '3 3' }}
                contentStyle={{ background: 'rgb(var(--panel))', border: '1px solid var(--line)', borderRadius: 10, fontFamily: 'JetBrains Mono', fontSize: 12 }}
                labelFormatter={(v) => `${card.x_label.split(' ')[0]} = ${v}`}
              />
            )}
            <Legend
              verticalAlign="top"
              align="right"
              height={lg ? 30 : 22}
              iconType="plainline"
              wrapperStyle={{ fontFamily: 'JetBrains Mono', fontSize: lg ? 12 : 10.5 }}
            />
            {card.series.map((s, i) => (
              <Line
                key={`${s.name}-${i}`}
                type="monotone"
                dataKey={`s${i}`}
                name={pretty(s.name)}
                stroke={PALETTE[i % PALETTE.length]}
                strokeWidth={i === card.series.length - 1 ? 2.75 : 2}
                dot={false}
                connectNulls
                isAnimationActive
                animationDuration={900}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </CardShell>
  );
}
