import { AnimatePresence, motion } from 'framer-motion';
import { Coffee, Leaf, Settings, X } from 'lucide-react';
import { useEffect } from 'react';
import { BREAK_MODE_CONFIG, CALM_MODE_CONFIG } from '../../config/calmModeConfig';
import { useCalmMode } from '../../lib/calmMode';
import { cn } from '../../lib/cn';

interface Props {
  open: boolean;
  onClose: () => void;
}

/** Header gear button that opens the Settings drawer. */
export function SettingsButton({ onClick, open }: { onClick: () => void; open: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open settings"
      aria-expanded={open}
      title="Settings"
      className="grid h-9 w-9 place-items-center rounded-full border bg-panel text-ink/80 shadow-card transition hover:text-ink"
    >
      <Settings size={16} />
    </button>
  );
}

/** "{label} Preset": which features the header master toggle turns on. */
function CalmModePresetSection() {
  const { state, setPresetFeature } = useCalmMode();
  return (
    <section aria-labelledby="calm-preset-title" className="space-y-3">
      <div>
        <h3 id="calm-preset-title" className="flex items-center gap-2 text-[14px] font-semibold">
          <Leaf size={15} className="text-dusk" /> {CALM_MODE_CONFIG.label} Preset
        </h3>
        <p className="mt-1 text-[12.5px] text-muted">{CALM_MODE_CONFIG.presetHelpText}</p>
        <p className="mt-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted">
          {CALM_MODE_CONFIG.label} is {state.master_enabled ? 'on' : 'off'}
        </p>
      </div>
      <ul className="space-y-2">
        {CALM_MODE_CONFIG.features.map((f) => {
          const checked = state.preset[f.key];
          const id = `calm-feature-${f.key}`;
          return (
            <li key={f.key}>
              <label
                htmlFor={id}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition',
                  checked ? 'border-dusk/35 bg-dusk/5' : 'bg-panel hover:border-dusk/30',
                )}
              >
                <input
                  id={id}
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setPresetFeature(f.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#485E75]"
                />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium">{f.label}</span>
                  <span className="block text-[12px] text-muted">{f.description}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="flex items-center gap-1.5 text-[12px] text-muted">
        <Coffee size={13} className="shrink-0" aria-hidden /> {BREAK_MODE_CONFIG.settingsNote}
      </p>
    </section>
  );
}

/** Right-hand Settings slide-over (same pattern as LectureNotesDrawer). */
export function SettingsDrawer({ open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="settings-scrim"
            className="absolute inset-0 z-40 bg-ink/20 backdrop-blur-[2px] dark:bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            key="settings-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            initial={{ x: 24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 24, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="absolute bottom-0 right-0 top-0 z-50 flex w-[min(420px,100vw)] flex-col border-l bg-panel shadow-2xl"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
              <span className="flex items-center gap-2 text-[14px] font-semibold">
                <Settings size={15} /> Settings
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                className="grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-ink/5 hover:text-ink"
              >
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <CalmModePresetSection />
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
