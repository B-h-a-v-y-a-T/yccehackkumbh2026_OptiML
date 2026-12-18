import { LineChart as LineIcon } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MiniPlotCard } from '../../types/rtvi';
import { CardShell } from './CardShell';
import { cn } from '../../lib/cn';

const FALLBACK = ['#E0336E', '#485E75', '#94A3B8', '#E04028'];

export function MiniPlotView({ card, size = 'lg' }: { card: MiniPlotCard; size?: 'sm' | 'lg' }) {
  const lg = size === 'lg';
  const markerRow = card.marker && card.data.find((d) => d.x === card.marker!.x);
  const markerY = markerRow && card.marker ? markerRow[card.marker.series_key] : undefined;

  return (
    <CardShell icon={LineIcon} kind="mini_plot" title={card.title} size={size} accent="dusk"
      right={
        <div className="hidden items-center gap-3 sm:flex">
          {card.series.map((s, i) => (
            <span key={s.key} className="flex items-center gap-1.5 font-mono text-[11px] text-muted">
              <span className="h-[3px] w-4 rounded-full" style={{ background: s.color ?? FALLBACK[i] }} />
              {s.label}
            </span>
          ))}
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="min-h-0 flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={card.data} margin={{ top: 14, right: 18, bottom: lg ? 14 : 0, left: lg ? 0 : -18 }}>
              <CartesianGrid strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="x" tickLine={false} axisLine={false}
                label={lg ? { value: card.x_label, position: 'insideBottom', offset: -6 } : undefined} />
              <YAxis tickLine={false} axisLine={false} width={44} />
              {lg && (
                <Tooltip
                  cursor={{ stroke: 'rgba(224,64,40,0.35)', strokeDasharray: '3 3' }}
                  contentStyle={{ background: 'rgb(var(--panel))', border: '1px solid var(--line)', borderRadius: 10, fontFamily: 'JetBrains Mono', fontSize: 12 }}
                  labelFormatter={(v) => `n = ${v}`}
                />
              )}
              {card.series.map((s, i) => (
                <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color ?? FALLBACK[i]}
                  strokeWidth={s.key === card.marker?.series_key || i === 1 ? 2.75 : 1.5}
                  strokeDasharray={i === 2 ? '4 4' : undefined}
                  dot={false} isAnimationActive animationDuration={900} />
              ))}
              {card.marker && markerY !== undefined && (
                <ReferenceDot x={card.marker.x} y={markerY} r={lg ? 7 : 5} fill="#E04028" stroke="rgb(var(--panel))" strokeWidth={3}
                  label={lg ? { value: card.marker.label, position: 'top', offset: 14, fill: '#E04028', fontSize: 12, fontFamily: 'JetBrains Mono' } : undefined} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className={cn('indic text-ink/80', lg ? 'text-[14px]' : 'line-clamp-1 text-[12px]')}>{card.caption}</p>
      </div>
    </CardShell>
  );
}
