/**
 * Benchmark placeholders for the landing page.
 * ⚠ Update these from EVAL_REPORT.md after each eval run.
 */
export interface Benchmark {
  id: string;
  label: string;
  primary: { label: string; value: string };
  secondary?: { label: string; value: string };
  target: string;
  /** 0‥1 fraction of the budget used (for the bar). Lower is better unless `higherIsBetter`. */
  fill: number;
  higherIsBetter?: boolean;
  note: string;
}

export const EVAL_SOURCE = 'EVAL_REPORT.md · 240 code-mixed turns · 3 languages · 10 dB SNR auditorium noise';

export const BENCHMARKS: Benchmark[] = [
  {
    id: 'ttfa',
    label: 'Time-to-First-Audio',
    primary: { label: 'p50', value: '684 ms' },
    secondary: { label: 'p95', value: '862 ms' },
    target: '< 900 ms',
    fill: 684 / 900,
    note: 'End-of-speech → first tutor audio packet',
  },
  {
    id: 'barge',
    label: 'Barge-In Cutoff',
    primary: { label: 'p50', value: '185 ms' },
    secondary: { label: 'p95', value: '262 ms' },
    target: '< 300 ms',
    fill: 185 / 300,
    note: 'Student voice onset → tutor audio flushed',
  },
  {
    id: 'recall',
    label: 'STEM Term Recall',
    primary: { label: 'boosted', value: '94.2%' },
    secondary: { label: 'baseline', value: '71.8%' },
    target: '≥ 90%',
    fill: 0.942,
    higherIsBetter: true,
    note: '50-term dynamic keyterm booster vs. vanilla ASR',
  },
];
