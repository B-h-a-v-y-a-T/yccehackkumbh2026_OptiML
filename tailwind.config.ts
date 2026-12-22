import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Semantic surface tokens resolve via CSS variables so both themes share classes.
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        panel: 'rgb(var(--panel) / <alpha-value>)',
        sunken: 'rgb(var(--sunken) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        line: 'var(--line)',
        // Brand palette — Oat White #EEE6D8 (base) · Slate Blue #485E75 (base) · Tomato Red #E04028 (accent).
        // Tomato red — primary accent (CTAs, highlights, tutor speaking).
        // Accent tokens resolve via CSS variables (src/index.css) so Calm Mode can mute them.
        tomato: { DEFAULT: 'rgb(var(--tomato) / <alpha-value>)', 50: 'rgb(var(--tomato-50) / <alpha-value>)', 100: 'rgb(var(--tomato-100) / <alpha-value>)', 400: 'rgb(var(--tomato-400) / <alpha-value>)', 600: 'rgb(var(--tomato-600) / <alpha-value>)' },
        // Dusk slate-blue — live / listening / pass states.
        dusk: { DEFAULT: 'rgb(var(--dusk) / <alpha-value>)', 50: 'rgb(var(--dusk-50) / <alpha-value>)', 300: 'rgb(var(--dusk-300) / <alpha-value>)', 400: 'rgb(var(--dusk-400) / <alpha-value>)', 600: 'rgb(var(--dusk-600) / <alpha-value>)' },
        oat: { DEFAULT: '#EEE6D8', 200: '#F7F2E9', 400: '#E2D6C2', 600: '#CDBEA5' },
        rose: { DEFAULT: 'rgb(var(--rose) / <alpha-value>)', 300: 'rgb(var(--rose-300) / <alpha-value>)', 400: 'rgb(var(--rose-400) / <alpha-value>)' },
      },
      borderColor: { DEFAULT: 'var(--line)' },
      fontFamily: {
        serif: ['Fraunces', '"Instrument Serif"', 'Georgia', 'serif'],
        sans: ['Inter', 'Mukta', '"Noto Sans Devanagari"', '"Noto Sans Tamil"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      keyframes: {
        marquee: { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
      },
      animation: {
        marquee: 'marquee 38s linear infinite',
        'marquee-rev': 'marquee 44s linear infinite reverse',
      },
      boxShadow: {
        card: '0 1px 2px rgba(35,49,64,0.04), 0 10px 30px -14px rgba(35,49,64,0.18)',
        glow: '0 0 0 1px rgba(224,64,40,0.25), 0 10px 40px -10px rgba(224,64,40,0.45)',
      },
    },
  },
  plugins: [],
} satisfies Config;
