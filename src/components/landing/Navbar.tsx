import { ArrowRight } from 'lucide-react';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { BrandMark } from '../common/BrandMark';
import { ThemeToggle } from '../common/ThemeToggle';
import { cn } from '../../lib/cn';
import type { PreviewTab } from '../../data/stemContent';

export const LANG_PILLS: Array<{ id: PreviewTab['id']; native: string; code: string }> = [
  { id: 'dsa', native: 'हिन्दी', code: 'hi' },
  { id: 'circuits', native: 'मराठी', code: 'mr' },
  { id: 'linalg', native: 'தமிழ்', code: 'ta' },
];

interface Props {
  activeLang: PreviewTab['id'];
  onLang: (id: PreviewTab['id']) => void;
  onLaunch: () => void;
}

export function Navbar({ activeLang, onLang, onLaunch }: Props) {
  // Transparent with light ink while it floats over the hero video; solid oat once scrolled past it.
  const [overHero, setOverHero] = useState(true);
  useEffect(() => {
    const on = () => setOverHero(window.scrollY < window.innerHeight - 90);
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return (
    <header
      className={cn(
        'sticky top-0 z-40 transition-colors duration-300',
        overHero ? 'dark bg-transparent' : 'bg-canvas/80 backdrop-blur-xl',
      )}
    >
      <nav className="flex h-[72px] w-full items-center justify-between gap-4 px-6 sm:px-10 lg:px-14 xl:px-16">
        <a href="#top" aria-label="VaniSTEM home"><BrandMark /></a>

        <div className="flex items-center gap-1 sm:gap-2">
          <div className="hidden items-center gap-1 md:flex" role="tablist" aria-label="Preview language">
            {LANG_PILLS.map((l) => {
              const on = l.id === activeLang;
              return (
                <button
                  key={l.id}
                  role="tab"
                  aria-selected={on}
                  onClick={() => onLang(l.id)}
                  className={cn('relative px-3 py-1.5 text-[13.5px] transition', on ? 'text-ink' : 'text-muted hover:text-ink')}
                >
                  <span className="indic">{l.native}</span>
                  <span className="ml-1 text-[11.5px] text-muted">+ Eng</span>
                  {on && <motion.span layoutId="nav-lang" className="absolute inset-x-3 -bottom-0.5 h-[2px] rounded-full bg-tomato" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                </button>
              );
            })}
          </div>
          <a href="#how" className="hidden px-3 py-1.5 text-[13.5px] text-muted transition hover:text-ink lg:inline">How it works</a>
          <a href="#subjects" className="hidden px-3 py-1.5 text-[13.5px] text-muted transition hover:text-ink xl:inline">Subjects</a>
          <ThemeToggle className="ml-1" />
          <button
            onClick={onLaunch}
            className="group ml-1 inline-flex items-center gap-2 rounded-full border border-ink/25 px-4 py-2 text-[13.5px] text-ink transition hover:border-tomato hover:text-tomato"
          >
            Launch Live Tutor
            <ArrowRight size={14} className="transition group-hover:translate-x-0.5" />
          </button>
        </div>
      </nav>
    </header>
  );
}
