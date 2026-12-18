import { motion } from 'framer-motion';
import { useCallback, useEffect, useState } from 'react';
import { LandingPage } from './components/landing/LandingPage';
import { StudioPage } from './components/studio/StudioPage';
import { useTheme } from './lib/theme';

type View = 'landing' | 'studio';

const viewFromHash = (): View => (window.location.hash.startsWith('#studio') ? 'studio' : 'landing');

export default function App() {
  const [view, setView] = useState<View>(viewFromHash);
  const [demo, setDemo] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const { setTheme, userChose } = useTheme();

  // Projector-friendly default: Studio dark, Landing light — until the user picks.
  useEffect(() => {
    if (!userChose) setTheme(view === 'studio' ? 'dark' : 'light');
  }, [view, userChose, setTheme]);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const launch = useCallback((opts?: { demo?: boolean }) => {
    setDemo(!!opts?.demo);
    setSessionKey((k) => k + 1);
    window.history.pushState(null, '', '#studio');
    setView('studio');
    window.scrollTo({ top: 0 });
  }, []);

  const back = useCallback(() => {
    window.history.pushState(null, '', '#');
    setView('landing');
  }, []);

  return (
    // Incoming view fades in; the outgoing one unmounts at once so the
    // Studio's live session never overlaps the landing page.
    view === 'landing' ? (
      <motion.div key="landing" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
        <LandingPage onLaunch={launch} />
      </motion.div>
    ) : (
      <motion.div key={`studio-${sessionKey}`} initial={{ opacity: 0, scale: 0.995 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35 }}>
        <StudioPage onBack={back} autoplayDemo={demo} />
      </motion.div>
    )
  );
}
