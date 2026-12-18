import { useEffect, useRef } from 'react';
import type { VoiceOrbEmotion } from 'voice-ring';

/**
 * STEMina speaking orb: a Canvas 2D animation shown while the tutor talks.
 *
 * A calm centre (the UI surface colour: oat in light mode, charcoal in dark) sits inside
 * a rim of liquid light: four counter-rotating ribbons in tomato, rose, slate-blue and amber,
 * a ring of voice ticks that flare with each syllable, an outer aura that breathes with the
 * level, a few orbiting sparks, and a small equaliser in the middle.
 */
export interface SpeakingOrbProps {
  size: number;
  /** Animate only while true; the loop stops otherwise. */
  active: boolean;
  /** 0‥1 speech level, or a getter sampled every frame. */
  level?: number | (() => number);
  appearance: 'light' | 'dark';
  emotion?: VoiceOrbEmotion | null;
  paused?: boolean;
}

interface Palette {
  surface: [string, string];
  innerShadow: string;
  bands: string[];
  tick: string;
  aura: string;
  eq: string;
  spark: string;
  rim: string;
  blend: GlobalCompositeOperation;
}

const PALETTES: Record<'light' | 'dark', Palette> = {
  light: {
    surface: ['#FBF7F0', '#EEE6D8'], // oat white
    innerShadow: 'rgba(72, 94, 117, 0.14)',
    // drawn in order: amber under, tomato on top
    bands: ['rgba(242, 160, 50, 0.78)', 'rgba(72, 94, 117, 0.78)', 'rgba(224, 51, 110, 0.78)', 'rgba(224, 64, 40, 0.82)'],
    tick: '224, 64, 40',
    aura: '224, 64, 40',
    eq: '#E04028',
    spark: '#E04028',
    rim: 'rgba(255, 255, 255, 0.9)',
    blend: 'source-over',
  },
  dark: {
    surface: ['#1D2129', '#121419'], // warm charcoal
    innerShadow: 'rgba(0, 0, 0, 0.55)',
    bands: ['rgba(255, 84, 52, 0.9)', 'rgba(240, 60, 140, 0.85)', 'rgba(96, 150, 220, 0.8)', 'rgba(255, 176, 64, 0.8)'],
    tick: '255, 138, 115',
    aura: '255, 84, 52',
    eq: '#FF8A73',
    spark: '#FFD6C9',
    rim: 'rgba(255, 214, 201, 0.55)',
    blend: 'screen',
  },
};

const ROSE: Partial<Palette> = { tick: '224, 51, 110', aura: '224, 51, 110', eq: '#E0336E' };

/** Smooth closed "liquid" radius at angle `a`. Sum of a few sines: cheap, seamless at 2π. */
function wobble(a: number, t: number, seed: number, amp: number) {
  return (
    Math.sin(a * 3 + t * 1.3 + seed) * 0.55 +
    Math.sin(a * 5 - t * 1.9 + seed * 2.1) * 0.3 +
    Math.sin(a * 2 + t * 0.7 + seed * 0.7) * 0.45
  ) * amp;
}

export function SpeakingOrb({ size, active, level, appearance, emotion = null, paused = false }: SpeakingOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const props = useRef({ level, appearance, emotion });
  props.current = { level, appearance, emotion };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const c = size / 2;
    const R = size / 2;
    const coreR = R * 0.47;
    let lv = 0;
    let peak = 0;
    let raf = 0;
    let last = performance.now();
    let t = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { level: lvl, appearance: ap, emotion: em } = props.current;
      const raw = typeof lvl === 'function' ? lvl() : (lvl ?? 0.45 + 0.35 * Math.abs(Math.sin(now / 210) * Math.sin(now / 67)));
      const target = Math.max(0, Math.min(1, raw));
      lv += (target - lv) * (target > lv ? 0.35 : 0.12);
      peak = Math.max(lv, peak - dt * 0.9);
      t += dt * (reduced ? 0.25 : 0.85 + lv * 0.9);

      const p = { ...PALETTES[ap], ...(em === 'negative' ? ROSE : null) } as Palette;
      ctx.clearRect(0, 0, size, size);

      // ── outer aura ──
      const auraR = R * (0.78 + lv * 0.2);
      const aura = ctx.createRadialGradient(c, c, coreR * 0.9, c, c, auraR);
      aura.addColorStop(0, `rgba(${p.aura}, ${0.28 + lv * 0.35})`);
      aura.addColorStop(1, `rgba(${p.aura}, 0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(c, c, auraR, 0, Math.PI * 2);
      ctx.fill();

      // ── fluid ribbons: four glowing bands that weave around the core ──
      ctx.save();
      ctx.globalCompositeOperation = p.blend;
      ctx.lineJoin = 'round';
      const steps = 140;
      p.bands.forEach((col, k) => {
        const dir = k % 2 ? -1 : 1;
        const rot = t * (0.45 + k * 0.14) * dir;
        const base = R * 0.6 + lv * R * 0.05;
        const lead = k === p.bands.length - 1 || (ap === 'dark' && k === 0);
        const amp = R * (0.04 + lv * 0.07 + (lead ? peak * 0.02 : 0));
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const r = base + wobble(a + rot, t * (1 + k * 0.22), k * 1.9, amp);
          const x = c + Math.cos(a) * r;
          const y = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = col;
        ctx.lineWidth = R * (0.06 + lv * 0.035) * (lead ? 1.05 : 0.95);
        ctx.shadowColor = col;
        ctx.shadowBlur = ap === 'dark' ? 16 + lv * 20 : 8 + lv * 10;
        ctx.stroke();
      });
      ctx.restore();

      // ── voice ticks around the core ──
      const ticks = 72;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.2, R * 0.016);
      for (let i = 0; i < ticks; i++) {
        const a = (i / ticks) * Math.PI * 2 + t * 0.15;
        const e = 0.5 + 0.5 * Math.sin(a * 4 - t * 5) * Math.sin(a * 7 + t * 3.1);
        const len = R * (0.02 + lv * 0.11 * e + peak * 0.03);
        const r0 = coreR + R * 0.035;
        ctx.strokeStyle = `rgba(${p.tick}, ${0.35 + 0.6 * e * lv})`;
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
        ctx.lineTo(c + Math.cos(a) * (r0 + len), c + Math.sin(a) * (r0 + len));
        ctx.stroke();
      }
      ctx.restore();

      // ── the core: UI surface colour, with a soft inner shadow and a lit rim ──
      const breathe = coreR * (1 + lv * 0.035);
      const core = ctx.createRadialGradient(c - breathe * 0.25, c - breathe * 0.3, breathe * 0.1, c, c, breathe);
      core.addColorStop(0, p.surface[0]);
      core.addColorStop(1, p.surface[1]);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(c, c, breathe, 0, Math.PI * 2);
      ctx.fill();
      const inner = ctx.createRadialGradient(c, c, breathe * 0.72, c, c, breathe);
      inner.addColorStop(0, 'rgba(0,0,0,0)');
      inner.addColorStop(1, p.innerShadow);
      ctx.fillStyle = inner;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = p.rim;
      ctx.beginPath();
      ctx.arc(c, c, breathe, Math.PI * 1.05 + t * 0.4, Math.PI * 1.65 + t * 0.4);
      ctx.stroke();

      // ── equaliser in the centre ──
      const bars = 5;
      const bw = R * 0.05;
      const gap = R * 0.035;
      const total = bars * bw + (bars - 1) * gap;
      ctx.fillStyle = p.eq;
      for (let i = 0; i < bars; i++) {
        const shape = [0.55, 0.85, 1, 0.85, 0.55][i];
        const jig = 0.55 + 0.45 * Math.abs(Math.sin(t * (4.2 + i * 0.9) + i * 1.3));
        const h = R * (0.06 + 0.26 * lv * shape * jig);
        const x = c - total / 2 + i * (bw + gap);
        ctx.beginPath();
        ctx.roundRect(x, c - h / 2, bw, h, bw / 2);
        ctx.fill();
      }

      // ── orbiting sparks ──
      ctx.fillStyle = p.spark;
      for (let k = 0; k < 4; k++) {
        const a = t * (0.6 + k * 0.17) * (k % 2 ? -1 : 1) + k * 1.6;
        const r = R * (0.72 + 0.06 * Math.sin(t * 1.3 + k)) + lv * R * 0.05;
        ctx.globalAlpha = 0.35 + 0.5 * lv;
        ctx.beginPath();
        ctx.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, R * (0.012 + 0.008 * k * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      render(now);
      raf = requestAnimationFrame(loop);
    };
    if (active && !paused) raf = requestAnimationFrame(loop);
    else render(performance.now()); // one still frame while hidden
    return () => cancelAnimationFrame(raf);
  }, [size, active, paused]);

  return <canvas ref={canvasRef} aria-label="Tutor speaking" role="img" style={{ width: size, height: size, display: 'block' }} />;
}
