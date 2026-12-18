import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export type Theme = 'light' | 'dark';

interface ThemeCtx {
  theme: Theme;
  toggle: () => void;
  setTheme: (t: Theme) => void;
  /** True once the user has picked a theme by hand; auto-switching then stops. */
  userChose: boolean;
}

const Ctx = createContext<ThemeCtx | null>(null);

const THEME_KEY = 'stemina.theme';

function readSaved(): Theme | null {
  try {
    const t = window.localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : null;
  } catch {
    return null;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Light by default; a theme the user picked with the toggle is remembered across visits.
  const [theme, setThemeState] = useState<Theme>(() => readSaved() ?? 'light');
  const [userChose, setUserChose] = useState(() => readSaved() !== null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
  }, [theme]);

  const toggle = useCallback(() => {
    setUserChose(true);
    setThemeState((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        /* storage disabled */
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ theme, toggle, setTheme: setThemeState, userChose }), [theme, toggle, userChose]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
