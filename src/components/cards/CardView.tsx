import type { StemCard } from '../../types/rtvi';
import { CodeHighlightView } from './CodeHighlightView';
import { FormulaCardView } from './FormulaCardView';
import { MiniPlotView } from './MiniPlotView';
import { RecoveryPromptView } from './RecoveryPromptView';

interface Props {
  card: StemCard;
  size?: 'sm' | 'lg';
  onRecoveryChoose?: (optionId: string) => void;
}

/** Dispatches a contract card to its renderer. */
export function CardView({ card, size = 'lg', onRecoveryChoose }: Props) {
  switch (card.type) {
    case 'formula_card':
      return <FormulaCardView card={card} size={size} />;
    case 'code_highlight':
      return <CodeHighlightView card={card} size={size} />;
    case 'mini_plot':
      return <MiniPlotView card={card} size={size} />;
    case 'recovery_prompt':
      return <RecoveryPromptView card={card} size={size} onChoose={onRecoveryChoose} />;
  }
}
