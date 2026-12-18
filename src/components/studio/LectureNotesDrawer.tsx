import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Download, NotebookText, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LectureNotes } from '../../hooks/useStemBrainEvents';
import { Markdown } from '../../lib/markdown';

interface Props {
  open: boolean;
  notes: LectureNotes | null;
  onClose: () => void;
}

/** Right-hand slide-over that renders `lecture_notes.markdown`, with copy + download. */
export function LectureNotesDrawer({ open, notes, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    if (!notes) return;
    try {
      await navigator.clipboard.writeText(notes.markdown);
    } catch {
      // Clipboard API blocked (e.g. insecure context): fall back to a hidden textarea.
      const ta = document.createElement('textarea');
      ta.value = notes.markdown;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
  };

  const download = () => {
    if (!notes) return;
    const stamp = new Date(notes.receivedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const url = URL.createObjectURL(new Blob([notes.markdown], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `stemina-notes-${stamp}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <AnimatePresence>
      {open && notes && (
        <>
          <motion.div
            key="scrim"
            className="absolute inset-0 z-40 bg-ink/20 backdrop-blur-[2px] dark:bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            key="drawer"
            role="dialog"
            aria-label="Session notes"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            className="absolute bottom-0 right-0 top-0 z-50 flex w-[min(560px,100vw)] flex-col border-l bg-panel shadow-2xl"
          >
            <header className="flex h-16 shrink-0 items-center gap-3 border-b px-5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-tomato/10 text-tomato"><NotebookText size={16} /></span>
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">lecture_notes · turn {notes.turnId}</div>
                <div className="truncate text-[15px] font-medium">Session notes</div>
              </div>
              <button
                onClick={copy}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition hover:border-dusk/40"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {copied ? (
                    <motion.span key="ok" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                      <Check size={13} /> Copied
                    </motion.span>
                  ) : (
                    <motion.span key="copy" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="inline-flex items-center gap-1.5">
                      <Copy size={13} /> Copy Markdown
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
              <button
                onClick={download}
                className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-[12.5px] font-medium text-canvas transition hover:opacity-90"
              >
                <Download size={13} /> .md
              </button>
              <button onClick={onClose} aria-label="Close notes" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink">
                <X size={16} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
              <Markdown source={notes.markdown} />
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
