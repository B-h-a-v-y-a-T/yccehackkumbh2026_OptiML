import type { CodeHighlightCard, MiniPlotCard, MisconceptionAlert } from './rtvi';

export type WhiteboardZoneId =
  | 'top_left_anchor'
  | 'bottom_left_concept'
  | 'right_problem'
  | 'right_steps';

export type WhiteboardTargetZone =
  | 'auto'
  | 'center_intro'
  | 'top_left_anchor'
  | 'bottom_left_concept'
  | 'right_steps'
  | 'rubbed_slot';

export type WhiteboardAction =
  | 'choreograph_lesson'
  | 'solve_example'
  | 'append_zone'
  | 'solve_in_rubbed'
  | 'duster_wipe';

export type WhiteboardTool = 'view' | 'duster';
export type PenSpeed = 'normal' | 'fast' | 'instant';

export type ZoneStatus = 'empty' | 'writing' | 'written' | 'erasing' | 'rubbed_ready';

export type ChoreographyPhase =
  | 'idle'
  | 'phase1_center'
  | 'phase2_docked'
  | 'phase3_example'
  | 'phase4_interactive';

export interface BoardBlock {
  kind:
    | 'formula_anchor'
    | 'concept_notes'
    | 'code_block'
    | 'plot_block'
    | 'problem_box'
    | 'worked_steps'
    | 'doubt_solution';
  title: string;
  latex?: string;
  highlightTerm?: string | null;
  definition?: string;
  bullets?: string[];
  problem?: string;
  steps?: string[];
  answer?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  codeCard?: CodeHighlightCard;
  plotCard?: MiniPlotCard;
  misconception?: MisconceptionAlert | null;
}

export interface BoardZoneState {
  id: WhiteboardZoneId;
  status: ZoneStatus;
  locked: boolean;
  content: BoardBlock | null;
  updatedAt: number;
  wipeKey: number;
}

export interface WhiteboardPendingTopic {
  card: import('./rtvi').StemCard;
  cardVersion: number;
  targetZone?: WhiteboardTargetZone;
  action?: WhiteboardAction;
}
