import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  Eraser,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GuardrailState } from '../../hooks/useStemBrainEvents';
import type { StarterId } from '../../hooks/useMockVoiceSession';
import type { MisconceptionAlert, StemCard } from '../../types/rtvi';
import type {
  BoardBlock,
  BoardZoneState,
  ChoreographyPhase,
  PenSpeed,
  WhiteboardAction,
  WhiteboardPendingTopic,
  WhiteboardTargetZone,
  WhiteboardTool,
  WhiteboardZoneId,
} from '../../types/whiteboard';
import { cn } from '../../lib/cn';
import { Katex } from '../common/Katex';
import { CodeHighlightView } from '../cards/CodeHighlightView';
import { spotlightLatex } from '../cards/FormulaCardView';
import { MiniPlotView } from '../cards/MiniPlotView';
import { RecoveryPromptView } from '../cards/RecoveryPromptView';
import { InteractiveRubOverlay, RubbedReadyPlaceholder, WhiteboardToolDock } from './InteractiveRubLayer';
import { WhiteboardDusterSweep } from './WhiteboardDuster';
import { PenSweepReveal, PenText, WhiteboardPenOverlay } from './WhiteboardPenWriter';
import type { PenPoint } from './WhiteboardPenWriter';

export type WhiteboardCommand =
  | { nonce: number; type: 'rub_zone'; zoneId: WhiteboardZoneId }
  | { nonce: number; type: 'wipe_full' };

interface Props {
  card: StemCard | null;
  cardVersion: number;
  lastUiMorph?: { turnId: number; targetZone?: WhiteboardTargetZone; action?: WhiteboardAction } | null;
  bargeInNonce?: number;
  onRecoveryChoose: (optionId: string) => void;
  onStarter?: (id: StarterId) => void;
  onFollowUp?: (text: string) => void;
  selectedFollowUp?: string | null;
  guardrail?: GuardrailState | null;
  boardCommand?: WhiteboardCommand | null;
  emptyState: React.ReactNode;
}

type ZoneMap = Record<WhiteboardZoneId, BoardZoneState>;

function makeEmptyZones(): ZoneMap {
  const mk = (id: WhiteboardZoneId): BoardZoneState => ({
    id,
    status: 'empty',
    locked: false,
    content: null,
    updatedAt: 0,
    wipeKey: 0,
  });
  return {
    top_left_anchor: mk('top_left_anchor'),
    bottom_left_concept: mk('bottom_left_concept'),
    right_problem: mk('right_problem'),
    right_steps: mk('right_steps'),
  };
}

const ZONE_LABELS: Record<WhiteboardZoneId, string> = {
  top_left_anchor: 'Formula',
  bottom_left_concept: 'Concept',
  right_problem: 'Problem',
  right_steps: 'Solved Steps',
};

function splitConceptBullets(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const sentences = clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9$])/g)
    .map((s) => s.trim())
    .filter(Boolean);
  return sentences.slice(0, 3);
}

/** Converts any `StemCard` payload into the 4 spatial classroom Board Zones. */
function cardToZones(card: StemCard): {
  anchor: BoardBlock;
  concept: BoardBlock | null;
  problem: BoardBlock | null;
  steps: BoardBlock | null;
} {
  const misconception: MisconceptionAlert | null = card.misconception_alert ?? null;

  if (card.card_type === 'formula_card') {
    const anchor: BoardBlock = {
      kind: 'formula_anchor',
      title: card.title,
      latex: spotlightLatex(card.latex, card.highlight_term),
      highlightTerm: card.highlight_term,
      definition: card.note,
      misconception,
    };
    const bullets = splitConceptBullets(card.concept_breakdown || card.note || '');
    const concept: BoardBlock | null =
      bullets.length > 0 || misconception
        ? {
            kind: 'concept_notes',
            title: 'Key Intuition',
            bullets,
            misconception,
          }
        : null;
    const ex = card.solved_example;
    const problem: BoardBlock | null = ex
      ? {
          kind: 'problem_box',
          title: 'Classroom Example',
          problem: ex.problem,
          difficulty: ex.difficulty ?? 'medium',
        }
      : null;
    const steps: BoardBlock | null = ex
      ? {
          kind: 'worked_steps',
          title: 'Step-by-Step Solution',
          steps: ex.steps,
          answer: ex.answer,
          difficulty: ex.difficulty ?? 'medium',
        }
      : null;
    return { anchor, concept, problem, steps };
  }

  if (card.card_type === 'code_highlight') {
    const bullets = splitConceptBullets(card.concept_breakdown || '');
    const ex = card.solved_example;
    return {
      anchor: {
        kind: 'code_block',
        title: card.title,
        codeCard: card,
        misconception,
      },
      concept:
        bullets.length > 0
          ? {
              kind: 'concept_notes',
              title: 'How It Works',
              bullets,
              misconception,
            }
          : null,
      problem: ex
        ? { kind: 'problem_box', title: 'Dry-Run Problem', problem: ex.problem, difficulty: ex.difficulty ?? 'medium' }
        : null,
      steps: ex
        ? {
            kind: 'worked_steps',
            title: 'Step-by-Step Trace',
            steps: ex.steps,
            answer: ex.answer,
            difficulty: ex.difficulty ?? 'medium',
          }
        : null,
    };
  }

  if (card.card_type === 'mini_plot') {
    const bullets = splitConceptBullets(card.concept_breakdown || '');
    const ex = card.solved_example;
    return {
      anchor: {
        kind: 'plot_block',
        title: card.title,
        plotCard: card,
        misconception,
      },
      concept:
        bullets.length > 0
          ? { kind: 'concept_notes', title: 'Graph Intuition', bullets, misconception }
          : null,
      problem: ex
        ? { kind: 'problem_box', title: 'Worked Problem', problem: ex.problem, difficulty: ex.difficulty ?? 'medium' }
        : null,
      steps: ex
        ? {
            kind: 'worked_steps',
            title: 'Step-by-Step Solution',
            steps: ex.steps,
            answer: ex.answer,
            difficulty: ex.difficulty ?? 'medium',
          }
        : null,
    };
  }

  return {
    anchor: { kind: 'formula_anchor', title: card.title, definition: card.question },
    concept: null,
    problem: null,
    steps: null,
  };
}

/** Builds a compact doubt-solution block for a rubbed-ready zone from any incoming `StemCard`. */
function cardToDoubtBlock(card: StemCard): BoardBlock {
  if (card.card_type === 'formula_card' || card.card_type === 'code_highlight' || card.card_type === 'mini_plot') {
    const ex = card.solved_example;
    return {
      kind: 'doubt_solution',
      title: card.title,
      latex: card.card_type === 'formula_card' ? spotlightLatex(card.latex, card.highlight_term) : undefined,
      definition: card.concept_breakdown || (card.card_type === 'formula_card' ? card.note : undefined),
      problem: ex?.problem,
      steps: ex?.steps ?? (card.card_type === 'formula_card' && card.note ? [card.note] : []),
      answer: ex?.answer,
      difficulty: ex?.difficulty,
      misconception: card.misconception_alert ?? null,
    };
  }
  return {
    kind: 'doubt_solution',
    title: card.title,
    definition: card.question,
  };
}

export function ChoreographedWhiteboard({
  card,
  cardVersion,
  lastUiMorph,
  bargeInNonce = 0,
  onRecoveryChoose,
  onFollowUp,
  selectedFollowUp,
  guardrail,
  boardCommand,
  emptyState,
}: Props) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const dividerTrackRef = useRef<HTMLDivElement | null>(null);

  const [zones, setZones] = useState<ZoneMap>(makeEmptyZones);
  const [phase, setPhase] = useState<ChoreographyPhase>('idle');
  const [tool, setTool] = useState<WhiteboardTool>('view');
  // Default: Auto-Wipe ON so every new question cleanly sweeps the board and draws fresh content.
  const [autoWipeLock, setAutoWipeLock] = useState<boolean>(false);
  const [penSpeed, setPenSpeed] = useState<PenSpeed>('normal');
  const [fullWiping, setFullWiping] = useState(false);
  const [pendingTopic, setPendingTopic] = useState<WhiteboardPendingTopic | null>(null);
  const [interrupted, setInterrupted] = useState(false);
  const pendingAutoDrawRef = useRef<StemCard | null>(null);

  // Choreography progressive sub-stages
  const [p1Stage, setP1Stage] = useState<'formula' | 'def' | 'done'>('formula');
  const [p2Stage, setP2Stage] = useState<'docking' | 'concept' | 'done'>('docking');
  const [p3Stage, setP3Stage] = useState<'divider' | 'problem' | 'steps' | 'done'>('divider');
  const [revealedSteps, setRevealedSteps] = useState<number>(0);
  const [rubbedWriting, setRubbedWriting] = useState<WhiteboardZoneId | null>(null);

  // Pen overlay state
  const [penActive, setPenActive] = useState(false);
  const [penTone, setPenTone] = useState<'tomato' | 'teal'>('tomato');
  const [penPoint, setPenPoint] = useState<PenPoint | null>(null);

  const lastProcessedVersionRef = useRef<number>(0);
  const activeLessonTitleRef = useRef<string>('');
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const later = useCallback((ms: number, fn: () => void) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const penSpeedRef = useRef(penSpeed);
  penSpeedRef.current = penSpeed;
  const fullWipingRef = useRef(fullWiping);
  fullWipingRef.current = fullWiping;

  const hasWrittenContent = useMemo(
    () => Object.values(zones).some((z) => z.status === 'written' || z.status === 'writing' || z.status === 'rubbed_ready'),
    [zones],
  );

  const activeRubbedZoneId = useMemo(
    () => (Object.values(zones).find((z) => z.status === 'rubbed_ready')?.id ?? null),
    [zones],
  );

  const anyErasing = useMemo(
    () => Object.values(zones).some((z) => z.status === 'erasing') || fullWiping,
    [zones, fullWiping],
  );

  const isFormulaLayout = useMemo(() => {
    const z = zones.top_left_anchor.content;
    return !z || z.kind === 'formula_anchor' || z.kind === 'doubt_solution';
  }, [zones.top_left_anchor.content]);

  // ── Barge-in handling: settle active writing cleanly (never freeze half-word!) ──
  const prevBargeRef = useRef(bargeInNonce);
  useEffect(() => {
    if (bargeInNonce === prevBargeRef.current) return;
    prevBargeRef.current = bargeInNonce;
    clearTimers();
    setPenActive(false);
    setRubbedWriting(null);
    setP1Stage('done');
    setP2Stage('done');
    setP3Stage('done');
    setRevealedSteps(99);
    setZones((prev) => {
      const next = { ...prev };
      (Object.keys(next) as WhiteboardZoneId[]).forEach((k) => {
        if (next[k].content && (next[k].status === 'writing' || next[k].status === 'empty')) {
          next[k] = { ...next[k], status: 'written', locked: true };
        }
      });
      return next;
    });
    setPhase((p) => {
      if (p === 'idle') return 'idle';
      const z = zonesRef.current;
      return z.right_problem.content || z.right_steps.content ? 'phase3_example' : 'phase2_docked';
    });
  }, [bargeInNonce, clearTimers]);

  // ── Launch a full 4-phase choreographed lesson from a StemCard ────────────
  const runLessonChoreography = useCallback(
    (incomingCard: StemCard) => {
      clearTimers();
      setInterrupted(false);
      setPendingTopic(null);
      setRubbedWriting(null);
      activeLessonTitleRef.current = incomingCard.title;

      const mapped = cardToZones(incomingCard);
      const spd = penSpeedRef.current;

      if (incomingCard.card_type === 'recovery_prompt') {
        setPhase('phase4_interactive');
        setPenActive(false);
        setZones(makeEmptyZones());
        return;
      }

      if (spd === 'instant') {
        setZones({
          top_left_anchor: { id: 'top_left_anchor', status: 'written', locked: true, content: mapped.anchor, updatedAt: Date.now(), wipeKey: 0 },
          bottom_left_concept: {
            id: 'bottom_left_concept',
            status: mapped.concept ? 'written' : 'empty',
            locked: true,
            content: mapped.concept,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
          right_problem: {
            id: 'right_problem',
            status: mapped.problem ? 'written' : 'empty',
            locked: true,
            content: mapped.problem,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
          right_steps: {
            id: 'right_steps',
            status: mapped.steps ? 'written' : 'empty',
            locked: true,
            content: mapped.steps,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
        });
        setP1Stage('done');
        setP2Stage('done');
        setP3Stage('done');
        setRevealedSteps(mapped.steps?.steps?.length ?? 0);
        setPhase(mapped.problem || mapped.steps ? 'phase3_example' : 'phase2_docked');
        setPenActive(false);
        return;
      }

      // Non-formula cards (code_highlight / mini_plot) dock straight into Left/Right classroom split
      if (incomingCard.card_type !== 'formula_card') {
        setPhase('phase2_docked');
        setPenTone('tomato');
        setPenActive(true);
        setP1Stage('done');
        setP2Stage('concept');
        setP3Stage(mapped.problem || mapped.steps ? 'divider' : 'done');
        setRevealedSteps(0);
        setZones({
          top_left_anchor: { id: 'top_left_anchor', status: 'writing', locked: false, content: mapped.anchor, updatedAt: Date.now(), wipeKey: 0 },
          bottom_left_concept: {
            id: 'bottom_left_concept',
            status: mapped.concept ? 'writing' : 'empty',
            locked: false,
            content: mapped.concept,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
          right_problem: { id: 'right_problem', status: 'empty', locked: false, content: mapped.problem, updatedAt: Date.now(), wipeKey: 0 },
          right_steps: { id: 'right_steps', status: 'empty', locked: false, content: mapped.steps, updatedAt: Date.now(), wipeKey: 0 },
        });
        return;
      }

      // Formula Card: Full 4-Phase Choreography
      // Phase 1: Center Spotlight (Formula + Definition)
      setPhase('phase1_center');
      setPenTone('tomato');
      setPenActive(true);
      setP1Stage('formula');
      setP2Stage('docking');
      setP3Stage('divider');
      setRevealedSteps(0);
      setZones({
        top_left_anchor: {
          id: 'top_left_anchor',
          status: 'writing',
          locked: false,
          content: mapped.anchor,
          updatedAt: Date.now(),
          wipeKey: 0,
        },
        bottom_left_concept: {
          id: 'bottom_left_concept',
          status: 'empty',
          locked: false,
          content: mapped.concept,
          updatedAt: Date.now(),
          wipeKey: 0,
        },
        right_problem: {
          id: 'right_problem',
          status: 'empty',
          locked: false,
          content: mapped.problem,
          updatedAt: Date.now(),
          wipeKey: 0,
        },
        right_steps: {
          id: 'right_steps',
          status: 'empty',
          locked: false,
          content: mapped.steps,
          updatedAt: Date.now(),
          wipeKey: 0,
        },
      });
    },
    [clearTimers],
  );

  // ── Solve an incoming doubt directly inside a `rubbed_ready` zone ─────────
  const writeDoubtInRubbedZone = useCallback(
    (zoneId: WhiteboardZoneId, incomingCard: StemCard) => {
      clearTimers();
      setInterrupted(false);
      setPendingTopic(null);
      const block = cardToDoubtBlock(incomingCard);
      const spd = penSpeedRef.current;

      setZones((prev) => ({
        ...prev,
        [zoneId]: {
          ...prev[zoneId],
          status: spd === 'instant' ? 'written' : 'writing',
          locked: true,
          content: block,
          updatedAt: Date.now(),
        },
      }));
      setPhase('phase4_interactive');
      setTool('view');
      if (spd === 'instant') {
        setRubbedWriting(null);
        setPenActive(false);
      } else {
        setPenTone('teal');
        setPenActive(true);
        setRubbedWriting(zoneId);
      }
    },
    [clearTimers],
  );

  // ── Route incoming `card` + `cardVersion` from Demo/Live RTVI ─────────────
  useEffect(() => {
    if (!card) {
      if (cardVersion === 0) {
        clearTimers();
        setZones(makeEmptyZones());
        setPhase('idle');
        setPendingTopic(null);
        setPenActive(false);
        lastProcessedVersionRef.current = 0;
        activeLessonTitleRef.current = '';
      }
      return;
    }

    if (cardVersion === lastProcessedVersionRef.current) return;
    lastProcessedVersionRef.current = cardVersion;

    const action = lastUiMorph?.action;
    const targetZone = lastUiMorph?.targetZone;
    const currentZones = zonesRef.current;
    const rubbedId = (Object.values(currentZones).find((z) => z.status === 'rubbed_ready')?.id ?? null);

    // Explicit duster wipe directive from backend/simulator
    if (action === 'duster_wipe') {
      setFullWiping(true);
      return;
    }

    // Priority 1: If any zone is `rubbed_ready` (or directive targets `rubbed_slot`),
    // route the explanation straight into that cleared box while preserving all other zones!
    if (
      action === 'solve_in_rubbed' ||
      targetZone === 'rubbed_slot' ||
      (rubbedId && action !== 'choreograph_lesson')
    ) {
      const dest: WhiteboardZoneId = rubbedId ?? 'right_steps';
      writeDoubtInRubbedZone(dest, card);
      return;
    }

    // Priority 2: Board already has content on screen (or is currently wiping).
    if (fullWipingRef.current && card.card_type !== 'recovery_prompt') {
      pendingAutoDrawRef.current = card;
      return;
    }
    const currentlyWritten = Object.values(currentZones).some(
      (z) => z.status === 'written' || z.status === 'writing',
    );
    if (currentlyWritten && card.card_type !== 'recovery_prompt') {
      if (autoWipeLock && action !== 'choreograph_lesson') {
        // Explicit Protect Lock is ON: ask user before wiping previous board.
        setPendingTopic({ card, cardVersion, targetZone, action });
        return;
      }
      // Default classroom behavior: wipe the previous board fully with the duster,
      // then immediately draw the newly asked question's content cleanly!
      clearTimers();
      setPenActive(false);
      pendingAutoDrawRef.current = card;
      setFullWiping(true);
      return;
    }

    // Empty board -> run full choreographed lesson directly
    runLessonChoreography(card);
  }, [
    card,
    cardVersion,
    lastUiMorph,
    autoWipeLock,
    clearTimers,
    runLessonChoreography,
    writeDoubtInRubbedZone,
  ]);

  // ── Phase progression callbacks driven by PenText / PenSweepReveal ────────
  const handlePhase1FormulaDone = useCallback(() => {
    if (phase !== 'phase1_center' || p1Stage !== 'formula') return;
    const def = zonesRef.current.top_left_anchor.content?.definition;
    if (def) {
      setP1Stage('def');
    } else {
      setP1Stage('done');
      later(penSpeedRef.current === 'fast' ? 160 : 320, () => {
        setZones((prev) => ({
          ...prev,
          top_left_anchor: { ...prev.top_left_anchor, status: 'written', locked: true },
          bottom_left_concept: {
            ...prev.bottom_left_concept,
            status: prev.bottom_left_concept.content ? 'writing' : 'empty',
          },
        }));
        setPhase('phase2_docked');
        setP2Stage('docking');
        later(340, () => setP2Stage('concept'));
      });
    }
  }, [phase, p1Stage, later]);

  const handlePhase1DefDone = useCallback(() => {
    if (phase !== 'phase1_center' || p1Stage !== 'def') return;
    setP1Stage('done');
    later(penSpeedRef.current === 'fast' ? 180 : 380, () => {
      setZones((prev) => ({
        ...prev,
        top_left_anchor: { ...prev.top_left_anchor, status: 'written', locked: true },
      }));
      setPhase('phase2_docked');
      setP2Stage('docking');
      later(360, () => {
        const hasConcept = Boolean(zonesRef.current.bottom_left_concept.content);
        if (hasConcept) {
          setZones((prev) => ({
            ...prev,
            bottom_left_concept: { ...prev.bottom_left_concept, status: 'writing' },
          }));
          setP2Stage('concept');
        } else {
          setP2Stage('done');
          setPhase('phase3_example');
          setP3Stage('divider');
        }
      });
    });
  }, [phase, p1Stage, later]);

  const handlePhase2ConceptDone = useCallback(() => {
    if (phase !== 'phase2_docked' || p2Stage !== 'concept') return;
    setP2Stage('done');
    setZones((prev) => ({
      ...prev,
      top_left_anchor: { ...prev.top_left_anchor, status: 'written', locked: true },
      bottom_left_concept: { ...prev.bottom_left_concept, status: 'written', locked: true },
    }));

    const hasRight = Boolean(zonesRef.current.right_problem.content || zonesRef.current.right_steps.content);
    if (!hasRight) {
      setPhase('phase4_interactive');
      setPenActive(false);
      return;
    }

    later(penSpeedRef.current === 'fast' ? 120 : 240, () => {
      setPhase('phase3_example');
      setP3Stage('divider');
    });
  }, [phase, p2Stage, later]);

  // Phase 3 SVG vertical divider stroke animation: pen traces down the divider track
  useEffect(() => {
    if (phase !== 'phase3_example' || p3Stage !== 'divider') return;
    if (penSpeedRef.current === 'instant') {
      setP3Stage('problem');
      return;
    }
    const dur = penSpeedRef.current === 'fast' ? 240 : 440;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const track = dividerTrackRef.current;
      const board = boardRef.current;
      if (track && board) {
        const tr = track.getBoundingClientRect();
        const br = board.getBoundingClientRect();
        setPenPoint({
          x: tr.left - br.left + tr.width * 0.5 + Math.sin(p * Math.PI * 3) * 1.5,
          y: tr.top - br.top + tr.height * p,
        });
      }
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        const hasProb = Boolean(zonesRef.current.right_problem.content);
        if (hasProb) {
          setZones((prev) => ({
            ...prev,
            right_problem: { ...prev.right_problem, status: 'writing' },
          }));
          setP3Stage('problem');
        } else {
          setZones((prev) => ({
            ...prev,
            right_steps: { ...prev.right_steps, status: 'writing' },
          }));
          setP3Stage('steps');
          setRevealedSteps(0);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, p3Stage]);

  const handlePhase3ProblemDone = useCallback(() => {
    if (phase !== 'phase3_example' || p3Stage !== 'problem') return;
    setZones((prev) => ({
      ...prev,
      right_problem: { ...prev.right_problem, status: 'written', locked: true },
      right_steps: {
        ...prev.right_steps,
        status: prev.right_steps.content ? 'writing' : 'empty',
      },
    }));
    if (zonesRef.current.right_steps.content) {
      setP3Stage('steps');
      setRevealedSteps(0);
    } else {
      setP3Stage('done');
      setPhase('phase4_interactive');
      setPenActive(false);
    }
  }, [phase, p3Stage]);

  const handleStepDone = useCallback(
    (stepIdx: number) => {
      const stepsLen = zonesRef.current.right_steps.content?.steps?.length ?? 0;
      if (stepIdx + 1 < stepsLen) {
        later(penSpeedRef.current === 'fast' ? 60 : 120, () => setRevealedSteps(stepIdx + 1));
      } else {
        later(penSpeedRef.current === 'fast' ? 80 : 180, () => {
          setRevealedSteps(stepsLen);
          setP3Stage('done');
          setPhase('phase4_interactive');
          setPenActive(false);
          setZones((prev) => ({
            ...prev,
            right_steps: { ...prev.right_steps, status: 'written', locked: true },
          }));
        });
      }
    },
    [later],
  );

  // ── User / Simulator Rubbing & Full Wipe ──────────────────────────────────
  const triggerZoneRub = useCallback((zoneId: WhiteboardZoneId) => {
    setZones((prev) => {
      if (prev[zoneId].status === 'empty' || prev[zoneId].status === 'rubbed_ready') return prev;
      return {
        ...prev,
        [zoneId]: { ...prev[zoneId], status: 'erasing' },
      };
    });
  }, []);

  const completeZoneErase = useCallback((zoneId: WhiteboardZoneId) => {
    setZones((prev) => ({
      ...prev,
      [zoneId]: {
        ...prev[zoneId],
        status: 'rubbed_ready',
        locked: false,
        content: null,
        wipeKey: prev[zoneId].wipeKey + 1,
        updatedAt: Date.now(),
      },
    }));
    setPhase('phase4_interactive');
    setTool('view');
  }, []);

  const triggerFullWipe = useCallback(() => {
    clearTimers();
    setPenActive(false);
    setFullWiping(true);
  }, [clearTimers]);

  const completeFullWipe = useCallback(() => {
    setFullWiping(false);
    setZones(makeEmptyZones());
    setPhase('idle');
    setTool('view');
    activeLessonTitleRef.current = '';
    const autoNext = pendingAutoDrawRef.current;
    pendingAutoDrawRef.current = null;
    if (autoNext) {
      runLessonChoreography(autoNext);
      return;
    }
    if (pendingTopic) {
      const next = pendingTopic;
      setPendingTopic(null);
      runLessonChoreography(next.card);
    }
  }, [pendingTopic, runLessonChoreography]);

  // Listen to explicit Simulator / programmatic board commands
  const lastCmdNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!boardCommand || boardCommand.nonce === lastCmdNonceRef.current) return;
    lastCmdNonceRef.current = boardCommand.nonce;
    if (boardCommand.type === 'rub_zone') {
      setTool('duster');
      triggerZoneRub(boardCommand.zoneId);
    } else if (boardCommand.type === 'wipe_full') {
      triggerFullWipe();
    }
  }, [boardCommand, triggerZoneRub, triggerFullWipe]);

  // Show landing recovery prompt directly if card is recovery_prompt
  if (card?.card_type === 'recovery_prompt') {
    return (
      <div ref={boardRef} className="relative flex h-full min-h-0 flex-col">
        <RecoveryPromptView card={card} size="lg" onChoose={onRecoveryChoose} />
      </div>
    );
  }

  // Show empty state cleanly if idle and no zone has content
  const isBoardEmpty = phase === 'idle' && !hasWrittenContent && !fullWiping;

  const anchorContent = zones.top_left_anchor.content;
  const conceptContent = zones.bottom_left_concept.content;
  const problemContent = zones.right_problem.content;
  const stepsContent = zones.right_steps.content;

  // Classroom action chips
  const rawFollowUps = card?.follow_ups ?? [];
  const chipSet = new Set<string>(rawFollowUps);
  if (card) {
    for (const c of ['Solve another question', 'Explain with an easier example']) {
      if (chipSet.size < 4) chipSet.add(c);
    }
  }
  const displayFollowUps = Array.from(chipSet).slice(0, 4);

  return (
    <div ref={boardRef} className="relative flex h-full min-h-0 flex-col">
      {/* Live Animated Pen Nib Overlay */}
      <WhiteboardPenOverlay active={penActive && !anyErasing} point={penPoint} tone={penTone} />

      {/* Full-board Duster Wipe Overlay */}
      <WhiteboardDusterSweep active={fullWiping} variant="full" onComplete={completeFullWipe} />

      {/* Top Board Toolbar (hidden when empty unless user hovers or content exists) */}
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {!isBoardEmpty && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/[0.04] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted dark:bg-white/[0.06]">
              <GraduationCap size={12} className="text-tomato" />
              <span className="truncate">
                {phase === 'phase1_center'
                  ? 'Phase 1 · Spotlight'
                  : phase === 'phase2_docked'
                    ? 'Phase 2 · Concept Breakdown'
                    : phase === 'phase3_example'
                      ? 'Phase 3 · Worked Example'
                      : 'Phase 4 · Interactive Board'}
              </span>
            </span>
          )}
          {guardrail?.decision === 'IN_CONTEXT' && guardrail.source && (
            <span className="hidden items-center gap-1 rounded-full bg-dusk/10 px-2 py-0.5 font-mono text-[10px] text-dusk dark:text-dusk-300 md:inline-flex">
              <BookOpenCheck size={10} /> {guardrail.source}
            </span>
          )}
        </div>

        <WhiteboardToolDock
          tool={tool}
          onToolChange={setTool}
          autoWipeLock={autoWipeLock}
          onToggleLock={() => setAutoWipeLock((v) => !v)}
          penSpeed={penSpeed}
          onSpeedChange={setPenSpeed}
          onWipeFull={triggerFullWipe}
          hasContent={hasWrittenContent}
        />
      </div>

      {/* Pending Topic Prompt when Auto-Wipe Lock protects the current notes */}
      <AnimatePresence>
        {pendingTopic && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-2 flex shrink-0 items-center justify-between gap-3 rounded-xl border border-tomato/35 bg-tomato/10 px-3 py-1.5 text-[12px]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles size={13} className="shrink-0 text-tomato" />
              <span className="truncate font-medium">
                New topic ready (<span className="text-tomato">{pendingTopic.card.title}</span>) — Board protected
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={triggerFullWipe}
                className="inline-flex items-center gap-1 rounded-full bg-tomato px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-white transition hover:bg-tomato/90"
              >
                <Eraser size={10} /> Wipe board with duster
              </button>
              <button
                type="button"
                aria-label="Keep current board"
                onClick={() => setPendingTopic(null)}
                className="grid h-5 w-5 place-items-center rounded-full text-muted hover:bg-ink/10 hover:text-ink"
              >
                <X size={12} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Whiteboard Stage */}
      {isBoardEmpty ? (
        <div className="min-h-0 flex-1">{emptyState}</div>
      ) : phase === 'phase1_center' && anchorContent ? (
        /* ── PHASE 1: CENTER SPOTLIGHT ─────────────────────────────────────── */
        <div className="flex min-h-0 flex-1 items-center justify-center p-2">
          <motion.div
            layoutId="formula-anchor"
            transition={{ type: 'spring', stiffness: 260, damping: 28 }}
            className="w-full max-w-2xl rounded-2xl border bg-canvas/80 p-6 text-center shadow-card"
          >
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-tomato/10 px-3 py-0.5 font-mono text-[11px] font-medium tracking-[0.06em] text-tomato-600 dark:text-tomato-400">
              <PenText text={anchorContent.title} active={false} done speed="instant" />
            </div>
            {anchorContent.latex && (
              <PenSweepReveal
                active={p1Stage === 'formula'}
                done={p1Stage !== 'formula'}
                speed={penSpeed}
                interrupted={interrupted}
                boardRef={boardRef}
                onCaretMove={setPenPoint}
                onDone={handlePhase1FormulaDone}
                className="my-4"
              >
                <div className="overflow-x-auto text-[clamp(2rem,3.8vw,3.3rem)]">
                  <Katex latex={anchorContent.latex} />
                </div>
              </PenSweepReveal>
            )}
            {anchorContent.definition && (p1Stage === 'def' || p1Stage === 'done') && (
              <p className="indic mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-ink/85">
                <PenText
                  text={anchorContent.definition}
                  active={p1Stage === 'def'}
                  done={p1Stage === 'done'}
                  speed={penSpeed}
                  interrupted={interrupted}
                  boardRef={boardRef}
                  onCaretMove={setPenPoint}
                  onDone={handlePhase1DefDone}
                />
              </p>
            )}
          </motion.div>
        </div>
      ) : (
        /* ── PHASE 2, 3, 4: 42% LEFT / DIVIDER / 58% RIGHT SPATIAL BOARD ─── */
        <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[42fr_auto_58fr]">
          {/* LEFT COLUMN (~42%): Top-Left Formula Anchor + Bottom-Left Concept */}
          <div className="flex min-h-0 flex-col gap-2.5">
            {/* ZONE 1: top_left_anchor */}
            <div className="relative shrink-0">
              {zones.top_left_anchor.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.top_left_anchor} onAskDoubt={onFollowUp} />
              ) : zones.top_left_anchor.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionCard
                  block={zones.top_left_anchor.content}
                  writing={rubbedWriting === 'top_left_anchor'}
                  speed={penSpeed}
                  interrupted={interrupted}
                  boardRef={boardRef}
                  onCaretMove={setPenPoint}
                  onDone={() => {
                    setRubbedWriting(null);
                    setPenActive(false);
                    setZones((prev) => ({
                      ...prev,
                      top_left_anchor: { ...prev.top_left_anchor, status: 'written', locked: true },
                    }));
                  }}
                />
              ) : !isFormulaLayout && zones.top_left_anchor.content?.codeCard ? (
                <div className="h-[235px] overflow-hidden rounded-2xl border bg-canvas/70 p-3">
                  <CodeHighlightView card={zones.top_left_anchor.content.codeCard} size="sm" />
                </div>
              ) : !isFormulaLayout && zones.top_left_anchor.content?.plotCard ? (
                <div className="h-[235px] overflow-hidden rounded-2xl border bg-canvas/70 p-3">
                  <MiniPlotView card={zones.top_left_anchor.content.plotCard} size="sm" />
                </div>
              ) : anchorContent ? (
                <motion.div
                  layoutId="formula-anchor"
                  transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                  className="relative rounded-2xl border bg-canvas/80 p-3.5 shadow-sm"
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-tomato-600 dark:text-tomato-400">
                      {anchorContent.title}
                    </span>
                    {activeRubbedZoneId && zones.top_left_anchor.status === 'written' && (
                      <PreservedBadge />
                    )}
                  </div>
                  {anchorContent.latex && (
                    <div className="my-1.5 overflow-x-auto text-[clamp(1.35rem,2.1vw,1.9rem)]">
                      <Katex latex={anchorContent.latex} />
                    </div>
                  )}
                  {anchorContent.definition && (
                    <p className="indic text-[12.5px] leading-snug text-ink/80">{anchorContent.definition}</p>
                  )}
                </motion.div>
              ) : null}

              <WhiteboardDusterSweep
                active={zones.top_left_anchor.status === 'erasing'}
                variant="zone"
                onComplete={() => completeZoneErase('top_left_anchor')}
              />
              {tool === 'duster' && zones.top_left_anchor.status === 'written' && (
                <InteractiveRubOverlay
                  zoneId="top_left_anchor"
                  label={ZONE_LABELS.top_left_anchor}
                  onTriggerRub={triggerZoneRub}
                />
              )}
            </div>

            {/* ZONE 2: bottom_left_concept */}
            <div className="relative min-h-0 flex-1">
              {zones.bottom_left_concept.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.bottom_left_concept} onAskDoubt={onFollowUp} />
              ) : zones.bottom_left_concept.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionCard
                  block={zones.bottom_left_concept.content}
                  writing={rubbedWriting === 'bottom_left_concept'}
                  speed={penSpeed}
                  interrupted={interrupted}
                  boardRef={boardRef}
                  onCaretMove={setPenPoint}
                  onDone={() => {
                    setRubbedWriting(null);
                    setPenActive(false);
                    setZones((prev) => ({
                      ...prev,
                      bottom_left_concept: { ...prev.bottom_left_concept, status: 'written', locked: true },
                    }));
                  }}
                />
              ) : conceptContent && zones.bottom_left_concept.status !== 'empty' ? (
                <div className="flex h-full min-h-0 flex-col overflow-y-auto rounded-2xl border border-dusk/20 bg-dusk/[0.04] p-3.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-dusk dark:text-dusk-300">
                      {conceptContent.title}
                    </span>
                    {activeRubbedZoneId && zones.bottom_left_concept.status === 'written' && (
                      <PreservedBadge />
                    )}
                  </div>

                  {conceptContent.misconception && (
                    <div className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.07] px-2.5 py-1.5 text-[11.5px]">
                      <div className="flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-rose">
                        <AlertTriangle size={10} /> Watch out
                      </div>
                      <p className="indic mt-0.5 text-ink/85">{conceptContent.misconception.correction}</p>
                    </div>
                  )}

                  <ul className="space-y-2 text-[13px] leading-relaxed text-ink/85">
                    {(conceptContent.bullets ?? []).map((b, i) => {
                      const isLast = i === (conceptContent.bullets?.length ?? 0) - 1;
                      const isWriting = zones.bottom_left_concept.status === 'writing' && p2Stage === 'concept';
                      return (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-tomato" />
                          <span className="indic min-w-0 flex-1">
                            <PenText
                              text={b}
                              active={isWriting}
                              done={zones.bottom_left_concept.status === 'written' || !isWriting}
                              speed={penSpeed}
                              interrupted={interrupted}
                              boardRef={boardRef}
                              onCaretMove={isLast ? setPenPoint : undefined}
                              onDone={isLast ? handlePhase2ConceptDone : undefined}
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <div className="h-full rounded-2xl border border-dashed border-ink/10 bg-canvas/30" />
              )}

              <WhiteboardDusterSweep
                active={zones.bottom_left_concept.status === 'erasing'}
                variant="zone"
                onComplete={() => completeZoneErase('bottom_left_concept')}
              />
              {tool === 'duster' && zones.bottom_left_concept.status === 'written' && (
                <InteractiveRubOverlay
                  zoneId="bottom_left_concept"
                  label={ZONE_LABELS.bottom_left_concept}
                  onTriggerRub={triggerZoneRub}
                />
              )}
            </div>
          </div>

          {/* HAND-DRAWN SVG VERTICAL DIVIDER LINE */}
          <div ref={dividerTrackRef} className="relative hidden w-3 items-stretch justify-center lg:flex" aria-hidden>
            {(phase === 'phase3_example' || phase === 'phase4_interactive') && (
              <motion.div
                className="h-full w-3"
                initial={{ clipPath: penSpeed === 'instant' ? 'inset(0 0 0% 0)' : 'inset(0 0 100% 0)' }}
                animate={{ clipPath: 'inset(0 0 0% 0)' }}
                transition={{ duration: penSpeed === 'fast' ? 0.24 : penSpeed === 'instant' ? 0 : 0.44, ease: 'easeInOut' }}
              >
                <svg className="h-full w-3 overflow-visible" viewBox="0 0 12 100" preserveAspectRatio="none">
                  <path
                    d="M6 2 Q4.8 30 6.2 55 T5.8 98"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeDasharray="4 3"
                    className="text-ink/25"
                  />
                </svg>
              </motion.div>
            )}
          </div>

          {/* RIGHT COLUMN (~58%): Example Problem + Step-by-Step Solution */}
          <div className="flex min-h-0 flex-col gap-2.5">
            {/* ZONE 3: right_problem */}
            <div className="relative shrink-0">
              {zones.right_problem.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.right_problem} onAskDoubt={onFollowUp} />
              ) : zones.right_problem.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionCard
                  block={zones.right_problem.content}
                  writing={rubbedWriting === 'right_problem'}
                  speed={penSpeed}
                  interrupted={interrupted}
                  boardRef={boardRef}
                  onCaretMove={setPenPoint}
                  onDone={() => {
                    setRubbedWriting(null);
                    setPenActive(false);
                    setZones((prev) => ({
                      ...prev,
                      right_problem: { ...prev.right_problem, status: 'written', locked: true },
                    }));
                  }}
                />
              ) : problemContent && zones.right_problem.status !== 'empty' ? (
                <div className="rounded-2xl border bg-canvas/75 p-3 shadow-sm">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-tomato-600 dark:text-tomato-400">
                      <BookOpenCheck size={11} /> {problemContent.title}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeRubbedZoneId && zones.right_problem.status === 'written' && <PreservedBadge />}
                      {problemContent.difficulty && (
                        <span className="rounded-full bg-tomato/10 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-tomato-600 dark:text-tomato-400">
                          {problemContent.difficulty}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="indic text-[13.5px] font-medium leading-snug text-ink">
                    <PenText
                      text={problemContent.problem || ''}
                      active={zones.right_problem.status === 'writing' && p3Stage === 'problem'}
                      done={zones.right_problem.status === 'written'}
                      speed={penSpeed}
                      interrupted={interrupted}
                      boardRef={boardRef}
                      onCaretMove={setPenPoint}
                      onDone={handlePhase3ProblemDone}
                    />
                  </p>
                </div>
              ) : phase === 'phase2_docked' ? (
                <div className="rounded-2xl border border-dashed border-ink/10 bg-canvas/25 px-3 py-4 text-center font-mono text-[11px] text-muted/70">
                  Solved example coming up next…
                </div>
              ) : null}

              <WhiteboardDusterSweep
                active={zones.right_problem.status === 'erasing'}
                variant="zone"
                onComplete={() => completeZoneErase('right_problem')}
              />
              {tool === 'duster' && zones.right_problem.status === 'written' && (
                <InteractiveRubOverlay
                  zoneId="right_problem"
                  label={ZONE_LABELS.right_problem}
                  onTriggerRub={triggerZoneRub}
                />
              )}
            </div>

            {/* ZONE 4: right_steps */}
            <div className="relative min-h-0 flex-1">
              {zones.right_steps.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.right_steps} onAskDoubt={onFollowUp} />
              ) : zones.right_steps.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionCard
                  block={zones.right_steps.content}
                  writing={rubbedWriting === 'right_steps'}
                  speed={penSpeed}
                  interrupted={interrupted}
                  boardRef={boardRef}
                  onCaretMove={setPenPoint}
                  onDone={() => {
                    setRubbedWriting(null);
                    setPenActive(false);
                    setZones((prev) => ({
                      ...prev,
                      right_steps: { ...prev.right_steps, status: 'written', locked: true },
                    }));
                  }}
                />
              ) : stepsContent && zones.right_steps.status !== 'empty' ? (
                <div className="flex h-full min-h-0 flex-col justify-between gap-2 overflow-y-auto rounded-2xl border bg-canvas/65 p-3.5">
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                        {stepsContent.title}
                      </span>
                      {activeRubbedZoneId && zones.right_steps.status === 'written' && <PreservedBadge />}
                    </div>

                    <ol className="space-y-1.5">
                      {(stepsContent.steps ?? []).map((step, idx) => {
                        const isWritingSteps = zones.right_steps.status === 'writing' && p3Stage === 'steps';
                        const isDoneStep = zones.right_steps.status === 'written' || idx < revealedSteps;
                        const isActiveStep = isWritingSteps && idx === revealedSteps;
                        if (!isDoneStep && !isActiveStep) return null;
                        return (
                          <li key={idx} className="flex items-start gap-2 text-[13px] leading-snug text-ink/90">
                            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink/[0.06] font-mono text-[10px] font-semibold text-ink/75 dark:bg-white/[0.08]">
                              {idx + 1}
                            </span>
                            <span className="indic min-w-0 flex-1">
                              <PenText
                                text={step}
                                active={isActiveStep}
                                done={isDoneStep}
                                speed={penSpeed}
                                interrupted={interrupted}
                                boardRef={boardRef}
                                onCaretMove={isActiveStep ? setPenPoint : undefined}
                                onDone={isActiveStep ? () => handleStepDone(idx) : undefined}
                              />
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>

                  {stepsContent.answer &&
                    (zones.right_steps.status === 'written' ||
                      revealedSteps >= (stepsContent.steps?.length ?? 0)) && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="mt-1 flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.09] px-3 py-2 text-[13px] font-medium text-ink"
                      >
                        <CheckCircle2 size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="indic min-w-0 flex-1">
                          <span className="mr-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-300">
                            Answer:
                          </span>
                          <PenText text={stepsContent.answer} active={false} done speed="instant" />
                        </span>
                      </motion.div>
                    )}
                </div>
              ) : (
                <div className="h-full rounded-2xl border border-dashed border-ink/10 bg-canvas/25" />
              )}

              <WhiteboardDusterSweep
                active={zones.right_steps.status === 'erasing'}
                variant="zone"
                onComplete={() => completeZoneErase('right_steps')}
              />
              {tool === 'duster' && zones.right_steps.status === 'written' && (
                <InteractiveRubOverlay
                  zoneId="right_steps"
                  label={ZONE_LABELS.right_steps}
                  onTriggerRub={triggerZoneRub}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Ask-Next Classroom Chips */}
      {!isBoardEmpty && onFollowUp && displayFollowUps.length > 0 && phase !== 'phase1_center' && (
        <div className="mt-2 flex shrink-0 flex-wrap items-center gap-1.5 border-t pt-2">
          <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
            {activeRubbedZoneId ? 'Solve in cleared box:' : 'Ask next:'}
          </span>
          {displayFollowUps.map((q) => {
            const on = selectedFollowUp === q;
            return (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUp(q)}
                className={cn(
                  'indic rounded-full border px-2.5 py-1 text-[12px] transition',
                  on
                    ? 'border-tomato bg-tomato text-white'
                    : 'bg-canvas/70 hover:border-tomato/50 hover:text-tomato-600 dark:hover:text-tomato-400',
                )}
              >
                {q}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PreservedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-400">
      <ShieldCheck size={10} /> Preserved
    </span>
  );
}

/**
 * Targeted doubt resolution written directly inside a rubbed-ready zone
 * using teal pen animation.
 */
function DoubtSolutionCard({
  block,
  writing,
  speed,
  interrupted,
  boardRef,
  onCaretMove,
  onDone,
}: {
  block: BoardBlock;
  writing: boolean;
  speed: PenSpeed;
  interrupted: boolean;
  boardRef: React.RefObject<HTMLDivElement | null>;
  onCaretMove: (pt: PenPoint) => void;
  onDone: () => void;
}) {
  const [stage, setStage] = useState<'problem' | 'steps'>(() => (writing && speed !== 'instant' ? 'problem' : 'steps'));
  const [stepIdx, setStepIdx] = useState(() => (writing && speed !== 'instant' ? 0 : block.steps?.length ?? 0));

  const steps = block.steps ?? [];
  const headline = block.problem || block.definition || block.title;

  useEffect(() => {
    if (!writing || speed === 'instant') {
      setStage('steps');
      setStepIdx(steps.length);
      if (writing) onDone();
    } else {
      setStage('problem');
      setStepIdx(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block, writing, speed]);

  return (
    <div className="flex h-full min-h-0 flex-col justify-between gap-2 overflow-y-auto rounded-2xl border-2 border-dusk/35 bg-dusk/[0.05] p-3.5 shadow-sm">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-dusk dark:text-dusk-300">
            <Sparkles size={11} /> Doubt Solved Here · {block.title}
          </span>
        </div>

        <p className="indic text-[13px] font-medium leading-snug text-ink">
          <PenText
            text={headline}
            active={writing && stage === 'problem'}
            done={!writing || stage === 'steps'}
            speed={speed}
            interrupted={interrupted}
            boardRef={boardRef}
            onCaretMove={onCaretMove}
            onDone={() => {
              if (steps.length > 0) setStage('steps');
              else onDone();
            }}
          />
        </p>

        {stage === 'steps' && steps.length > 0 && (
          <ol className="space-y-1.5">
            {steps.map((s, idx) => {
              const isDone = !writing || idx < stepIdx;
              const isActive = writing && idx === stepIdx;
              if (!isDone && !isActive) return null;
              return (
                <li key={idx} className="flex items-start gap-2 text-[12.5px] leading-snug text-ink/90">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-dusk/15 font-mono text-[10px] font-semibold text-dusk dark:text-dusk-300">
                    {idx + 1}
                  </span>
                  <span className="indic min-w-0 flex-1">
                    <PenText
                      text={s}
                      active={isActive}
                      done={isDone}
                      speed={speed}
                      interrupted={interrupted}
                      boardRef={boardRef}
                      onCaretMove={isActive ? onCaretMove : undefined}
                      onDone={() => {
                        if (idx + 1 < steps.length) setStepIdx(idx + 1);
                        else onDone();
                      }}
                    />
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {block.answer && (!writing || stepIdx >= steps.length) && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.09] px-3 py-1.5 text-[12.5px] font-medium text-ink"
        >
          <CheckCircle2 size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="indic min-w-0 flex-1">
            <PenText text={block.answer} active={false} done speed="instant" />
          </span>
        </motion.div>
      )}
    </div>
  );
}
