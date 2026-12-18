import { Languages, Loader2, Volume2, VolumeX } from 'lucide-react';
import { cn } from '../../lib/cn';
import { LEARNING_LANGUAGES, LEARNING_UI, type LearningLanguage } from '../../lib/learningI18n';
import type { SpeechSegment } from '../../hooks/useNaturalVoice';

interface PickerProps {
  language: LearningLanguage;
  onChange: (lang: LearningLanguage) => void;
  className?: string;
}

export function LearningLanguagePicker({ language, onChange, className }: PickerProps) {
  return (
    <div
      role="group"
      aria-label="Test and Mastery language"
      className={cn('inline-flex items-center gap-1 rounded-full border bg-panel p-0.5 shadow-card', className)}
    >
      <span className="hidden items-center gap-1 pl-2.5 pr-1 font-mono text-[10.5px] text-muted sm:inline-flex">
        <Languages size={12} className="text-tomato" />
      </span>
      {LEARNING_LANGUAGES.map((l) => {
        const active = language === l.code;
        return (
          <button
            key={l.code}
            type="button"
            title={l.label}
            onClick={() => onChange(l.code)}
            className={cn(
              'indic rounded-full px-2.5 py-1 text-[11.5px] font-medium transition',
              active ? 'bg-ink text-canvas shadow-sm' : 'text-muted hover:text-ink',
            )}
          >
            {l.native}
          </button>
        );
      })}
    </div>
  );
}

interface SpeakButtonProps {
  id: string;
  text?: string;
  segments?: SpeechSegment[];
  language: LearningLanguage;
  speakingId: string | null;
  loadingId: string | null;
  onSpeak: (id: string, text: string, lang: LearningLanguage) => void;
  onSpeakSequence?: (id: string, segments: SpeechSegment[], lang: LearningLanguage) => void;
  className?: string;
  compact?: boolean;
}

export function SpeakButton({
  id,
  text,
  segments,
  language,
  speakingId,
  loadingId,
  onSpeak,
  onSpeakSequence,
  className,
  compact = false,
}: SpeakButtonProps) {
  const isSpeaking = speakingId === id;
  const isLoading = loadingId === id;
  const ui = LEARNING_UI[language];

  const handleClick = () => {
    if (segments && segments.length > 0 && onSpeakSequence) {
      onSpeakSequence(id, segments, language);
    } else if (text) {
      onSpeak(id, text, language);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition',
        isSpeaking
          ? 'border-tomato bg-tomato/15 text-tomato'
          : 'bg-canvas/60 text-muted hover:border-dusk/45 hover:text-ink',
        className,
      )}
    >
      {isLoading ? (
        <Loader2 size={13} className="animate-spin text-tomato" />
      ) : isSpeaking ? (
        <VolumeX size={13} className="text-tomato" />
      ) : (
        <Volume2 size={13} className="text-dusk" />
      )}
      {!compact && <span className="indic">{isSpeaking ? ui.stopVoice : ui.listen}</span>}
    </button>
  );
}
