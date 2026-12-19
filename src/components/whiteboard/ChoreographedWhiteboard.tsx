import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  Eraser,
  GraduationCap,
  Loader2,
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
import { RichMathText } from '../test/RichMathText';
import { WhiteboardDusterSweep } from './WhiteboardDuster';
import { MarkerUnderline, PenSweepReveal, PenText, WhiteboardPenOverlay } from './WhiteboardPenWriter';
import type { MarkerTone, PenPoint } from './WhiteboardPenWriter';

export type WhiteboardCommand =
  | { nonce: number; type: 'rub_zone'; zoneId: WhiteboardZoneId }
  | { nonce: number; type: 'wipe_full' };

interface Props {
  card: StemCard | null;
  cardVersion: number;
  lastUiMorph?: { turnId: number; targetZone?: WhiteboardTargetZone; action?: WhiteboardAction } | null;
  bargeInNonce?: number;
  boardCommand?: WhiteboardCommand | null;
  onRecoveryChoose: (optionId: string) => void;
  onStarter?: (id: StarterId) => void;
  onFollowUp?: (text: string) => void;
  selectedFollowUp?: string | null;
  cardLoading?: boolean;
  guardrail?: GuardrailState | null;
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
  right_steps: 'Solution',
};

function splitConceptBullets(text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9$])/g)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

/** Converts any `StemCard` payload into 4 open-whiteboard classroom zones. */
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
        ? { kind: 'concept_notes', title: 'Concept & Intuition', bullets, misconception }
        : null;
    const ex = card.solved_example;
    const problem: BoardBlock | null = ex
      ? { kind: 'problem_box', title: 'Example Problem', problem: ex.problem, difficulty: ex.difficulty ?? 'medium' }
      : null;
    const steps: BoardBlock | null = ex
      ? { kind: 'worked_steps', title: 'Solution', steps: ex.steps, answer: ex.answer, difficulty: ex.difficulty ?? 'medium' }
      : null;
    return { anchor, concept, problem, steps };
  }

  if (card.card_type === 'code_highlight') {
    const bullets = splitConceptBullets(card.concept_breakdown || '');
    const ex = card.solved_example;
    return {
      anchor: { kind: 'code_block', title: card.title, codeCard: card, misconception },
      concept: bullets.length > 0 ? { kind: 'concept_notes', title: 'How It Works', bullets, misconception } : null,
      problem: ex
        ? { kind: 'problem_box', title: 'Dry-Run Problem', problem: ex.problem, difficulty: ex.difficulty ?? 'medium' }
        : null,
      steps: ex
        ? { kind: 'worked_steps', title: 'Trace Steps', steps: ex.steps, answer: ex.answer, difficulty: ex.difficulty ?? 'medium' }
        : null,
    };
  }

  if (card.card_type === 'mini_plot') {
    const bullets = splitConceptBullets(card.concept_breakdown || '');
    const ex = card.solved_example;
    return {
      anchor: { kind: 'plot_block', title: card.title, plotCard: card, misconception },
      concept: bullets.length > 0 ? { kind: 'concept_notes', title: 'Graph Intuition', bullets, misconception } : null,
      problem: ex
        ? { kind: 'problem_box', title: 'Worked Problem', problem: ex.problem, difficulty: ex.difficulty ?? 'medium' }
        : null,
      steps: ex
        ? { kind: 'worked_steps', title: 'Solution', steps: ex.steps, answer: ex.answer, difficulty: ex.difficulty ?? 'medium' }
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
  return { kind: 'doubt_solution', title: card.title, definition: card.question };
}

export function ChoreographedWhiteboard({
  card,
  cardVersion,
  lastUiMorph,
  bargeInNonce = 0,
  boardCommand,
  onRecoveryChoose,
  onFollowUp,
  selectedFollowUp,
  cardLoading,
  guardrail,
  emptyState,
}: Props) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const dividerTrackRef = useRef<HTMLDivElement | null>(null);

  const [zones, setZones] = useState<ZoneMap>(makeEmptyZones);
  const [phase, setPhase] = useState<ChoreographyPhase>('idle');
  const [tool, setTool] = useState<WhiteboardTool>('view');
  // Default: Auto-Wipe ON so every new question wipes cleanly and draws fresh content.
  const [autoWipeLock, setAutoWipeLock] = useState<boolean>(false);
  const [penSpeed, setPenSpeed] = useState<PenSpeed>('normal');
  const [fullWiping, setFullWiping] = useState(false);
  const [exampleOnlyMode, setExampleOnlyMode] = useState(false);
  const [pendingTopic, setPendingTopic] = useState<WhiteboardPendingTopic | null>(null);
  const pendingAutoDrawRef = useRef<{
    card: StemCard;
    targetZone?: WhiteboardTargetZone;
    action?: WhiteboardAction;
  } | null>(null);

  // Choreography progressive sub-stages
  const [p1Stage, setP1Stage] = useState<'formula' | 'def' | 'done'>('formula');
  const [p2Stage, setP2Stage] = useState<'docking' | 'concept' | 'done'>('docking');
  const [conceptBulletIdx, setConceptBulletIdx] = useState<number>(0);
  const [p3Stage, setP3Stage] = useState<'divider' | 'problem' | 'steps' | 'done'>('divider');
  const [revealedSteps, setRevealedSteps] = useState<number>(0);
  const [rubbedWriting, setRubbedWriting] = useState<WhiteboardZoneId | null>(null);

  // Live marker overlay
  const [penActive, setPenActive] = useState(false);
  const [penTone, setPenTone] = useState<MarkerTone>('navy');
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

  // ── Barge-in: finish/settle current writing cleanly without freezing half-word ──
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
    setConceptBulletIdx(99);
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

  // ── Start choreographed open-board lesson ─────────────────────────────────
  const runLessonChoreography = useCallback(
    (
      incomingCard: StemCard,
      targetZone?: WhiteboardTargetZone,
      action?: WhiteboardAction,
    ) => {
      clearTimers();
      setPendingTopic(null);
      setRubbedWriting(null);
      activeLessonTitleRef.current = incomingCard.title;

      const mapped = cardToZones(incomingCard);
      const spd = penSpeedRef.current;

      if (incomingCard.card_type === 'recovery_prompt') {
        setExampleOnlyMode(false);
        setPhase('phase4_interactive');
        setPenActive(false);
        setZones(makeEmptyZones());
        return;
      }

      const explicitExampleOnly =
        ((incomingCard as { board_layout?: string }).board_layout === 'example_only' ||
          targetZone === 'right_steps' ||
          action === 'solve_example') &&
        Boolean(mapped.problem || mapped.steps);

      setExampleOnlyMode(explicitExampleOnly);

      if (spd === 'instant') {
        setZones({
          top_left_anchor: { id: 'top_left_anchor', status: 'written', locked: true, content: mapped.anchor, updatedAt: Date.now(), wipeKey: 0 },
          bottom_left_concept: {
            id: 'bottom_left_concept',
            status: !explicitExampleOnly && mapped.concept ? 'written' : 'empty',
            locked: true,
            content: explicitExampleOnly ? null : mapped.concept,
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
        setConceptBulletIdx(99);
        setRevealedSteps(mapped.steps?.steps?.length ?? 0);
        setPhase(mapped.problem || mapped.steps ? 'phase3_example' : 'phase2_docked');
        setPenActive(false);
        return;
      }

      if (explicitExampleOnly) {
        // Dedicated Full-Board Worked Example Mode: expand Problem + Solution across 100% width
        setPhase('phase3_example');
        setPenTone('navy');
        setPenActive(true);
        setP1Stage('done');
        setP2Stage('done');
        setConceptBulletIdx(99);
        setRevealedSteps(0);
        const startWithProblem = Boolean(mapped.problem);
        setP3Stage(startWithProblem ? 'problem' : 'steps');
        setZones({
          top_left_anchor: {
            id: 'top_left_anchor',
            status: 'written',
            locked: true,
            content: mapped.anchor,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
          bottom_left_concept: {
            id: 'bottom_left_concept',
            status: 'empty',
            locked: false,
            content: null,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
          right_problem: {
            id: 'right_problem',
            status: startWithProblem ? 'writing' : 'empty',
            locked: false,
            content: mapped.problem,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
          right_steps: {
            id: 'right_steps',
            status: startWithProblem ? 'empty' : mapped.steps ? 'writing' : 'empty',
            locked: false,
            content: mapped.steps,
            updatedAt: Date.now(),
            wipeKey: 0,
          },
        });
        return;
      }

      if (incomingCard.card_type !== 'formula_card') {
        setPhase('phase2_docked');
        setPenTone('blue');
        setPenActive(true);
        setP1Stage('done');
        setP2Stage('concept');
        setConceptBulletIdx(0);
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
        if (!mapped.concept) {
          setP2Stage('done');
          if (mapped.problem || mapped.steps) {
            setPhase('phase3_example');
            setP3Stage('divider');
          } else {
            setPhase('phase4_interactive');
            setPenActive(false);
          }
        }
        return;
      }

      // Phase 1: Center Spotlight (Navy Marker on Formula, Blue Marker on Definition)
      setPhase('phase1_center');
      setPenTone('navy');
      setPenActive(true);
      setP1Stage('formula');
      setP2Stage('docking');
      setConceptBulletIdx(0);
      setP3Stage('divider');
      setRevealedSteps(0);
      setZones({
        top_left_anchor: { id: 'top_left_anchor', status: 'writing', locked: false, content: mapped.anchor, updatedAt: Date.now(), wipeKey: 0 },
        bottom_left_concept: { id: 'bottom_left_concept', status: 'empty', locked: false, content: mapped.concept, updatedAt: Date.now(), wipeKey: 0 },
        right_problem: { id: 'right_problem', status: 'empty', locked: false, content: mapped.problem, updatedAt: Date.now(), wipeKey: 0 },
        right_steps: { id: 'right_steps', status: 'empty', locked: false, content: mapped.steps, updatedAt: Date.now(), wipeKey: 0 },
      });
    },
    [clearTimers],
  );

  const writeDoubtInRubbedZone = useCallback(
    (zoneId: WhiteboardZoneId, incomingCard: StemCard) => {
      clearTimers();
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
        setPenTone('blue');
        setPenActive(true);
        setRubbedWriting(zoneId);
      }
    },
    [clearTimers],
  );

  // ── Route incoming `ui_morph` ─────────────────────────────────────────────
  useEffect(() => {
    if (!card) {
      if (cardVersion === 0) {
        clearTimers();
        setZones(makeEmptyZones());
        setPhase('idle');
        setPendingTopic(null);
        pendingAutoDrawRef.current = null;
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
    const rubbedId = Object.values(currentZones).find((z) => z.status === 'rubbed_ready')?.id ?? null;

    if (action === 'duster_wipe') {
      setFullWiping(true);
      return;
    }

    if (
      action === 'solve_in_rubbed' ||
      targetZone === 'rubbed_slot' ||
      (rubbedId && action !== 'choreograph_lesson')
    ) {
      const dest: WhiteboardZoneId = rubbedId ?? 'right_steps';
      writeDoubtInRubbedZone(dest, card);
      return;
    }

    if (fullWipingRef.current && card.card_type !== 'recovery_prompt') {
      pendingAutoDrawRef.current = { card, targetZone, action };
      return;
    }

    const currentlyWritten = Object.values(currentZones).some(
      (z) => z.status === 'written' || z.status === 'writing',
    );
    if (currentlyWritten && card.card_type !== 'recovery_prompt') {
      if (autoWipeLock && action !== 'choreograph_lesson') {
        setPendingTopic({ card, cardVersion, targetZone, action });
        return;
      }
      clearTimers();
      setPenActive(false);
      pendingAutoDrawRef.current = { card, targetZone, action };
      setFullWiping(true);
      return;
    }

    runLessonChoreography(card, targetZone, action);
  }, [
    card,
    cardVersion,
    lastUiMorph,
    autoWipeLock,
    clearTimers,
    runLessonChoreography,
    writeDoubtInRubbedZone,
  ]);

  // ── Phase progression callbacks ───────────────────────────────────────────
  const advanceToPhase2 = useCallback(() => {
    setZones((prev) => ({
      ...prev,
      top_left_anchor: { ...prev.top_left_anchor, status: 'written', locked: true },
    }));
    setPhase('phase2_docked');
    setP2Stage('docking');
    later(penSpeedRef.current === 'fast' ? 180 : 340, () => {
      const hasConcept = Boolean(zonesRef.current.bottom_left_concept.content);
      if (hasConcept) {
        setPenTone('blue');
        setZones((prev) => ({
          ...prev,
          bottom_left_concept: { ...prev.bottom_left_concept, status: 'writing' },
        }));
        setConceptBulletIdx(0);
        setP2Stage('concept');
      } else {
        setP2Stage('done');
        setPenTone('red');
        setPhase('phase3_example');
        setP3Stage('divider');
      }
    });
  }, [later]);

  const handlePhase1FormulaDone = useCallback(() => {
    if (phase !== 'phase1_center' || p1Stage !== 'formula') return;
    const def = zonesRef.current.top_left_anchor.content?.definition;
    if (def) {
      setPenTone('blue');
      setP1Stage('def');
    } else {
      setP1Stage('done');
      later(penSpeedRef.current === 'fast' ? 140 : 280, advanceToPhase2);
    }
  }, [phase, p1Stage, later, advanceToPhase2]);

  const handlePhase1DefDone = useCallback(() => {
    if (phase !== 'phase1_center' || p1Stage !== 'def') return;
    setP1Stage('done');
    later(penSpeedRef.current === 'fast' ? 160 : 320, advanceToPhase2);
  }, [phase, p1Stage, later, advanceToPhase2]);

  const handleConceptBulletDone = useCallback(
    (idx: number) => {
      if (phase !== 'phase2_docked' || p2Stage !== 'concept') return;
      const bulletsLen = zonesRef.current.bottom_left_concept.content?.bullets?.length ?? 0;
      if (idx + 1 < bulletsLen) {
        later(penSpeedRef.current === 'fast' ? 40 : 90, () => setConceptBulletIdx(idx + 1));
      } else {
        setConceptBulletIdx(bulletsLen);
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
        later(penSpeedRef.current === 'fast' ? 90 : 180, () => {
          setPenTone('red');
          setPhase('phase3_example');
          setP3Stage('divider');
        });
      }
    },
    [phase, p2Stage, later],
  );

  // Phase 3 vertical divider SVG draw: Red marker sweeps straight down from top to bottom
  useEffect(() => {
    if (phase !== 'phase3_example' || p3Stage !== 'divider') return;
    if (penSpeedRef.current === 'instant') {
      setP3Stage('problem');
      return;
    }
    setPenTone('red');
    const dur = penSpeedRef.current === 'fast' ? 220 : 380;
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
          x: tr.left - br.left + tr.width * 0.5 + Math.sin(p * Math.PI * 3) * 1.6,
          y: tr.top - br.top + tr.height * p,
        });
      }
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setPenTone('navy');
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
      setPenTone('navy');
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
        later(penSpeedRef.current === 'fast' ? 40 : 90, () => setRevealedSteps(stepIdx + 1));
      } else {
        setPenTone('green');
        later(penSpeedRef.current === 'fast' ? 90 : 220, () => {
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
      return { ...prev, [zoneId]: { ...prev[zoneId], status: 'erasing' } };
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
    setExampleOnlyMode(false);
    activeLessonTitleRef.current = '';
    const autoNext = pendingAutoDrawRef.current;
    pendingAutoDrawRef.current = null;
    if (autoNext) {
      runLessonChoreography(autoNext.card, autoNext.targetZone, autoNext.action);
      return;
    }
    if (pendingTopic) {
      const next = pendingTopic;
      setPendingTopic(null);
      runLessonChoreography(next.card, next.targetZone, next.action);
    }
  }, [pendingTopic, runLessonChoreography]);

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

  if (card?.card_type === 'recovery_prompt') {
    return (
      <div ref={boardRef} className="relative flex h-full min-h-0 flex-col">
        <RecoveryPromptView card={card} size="lg" onChoose={onRecoveryChoose} />
      </div>
    );
  }

  const isBoardEmpty = phase === 'idle' && !hasWrittenContent && !fullWiping;
  const anchorContent = zones.top_left_anchor.content;
  const conceptContent = zones.bottom_left_concept.content;
  const problemContent = zones.right_problem.content;
  const stepsContent = zones.right_steps.content;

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
      {/* Live Animated Colored Marker Overlay */}
      <WhiteboardPenOverlay active={penActive && !anyErasing} point={penPoint} tone={penTone} />

      {/* Full-board Duster Wipe Overlay */}
      <WhiteboardDusterSweep active={fullWiping} variant="full" onComplete={completeFullWipe} />

      {/* Minimal Top Whiteboard Header */}
      <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ink/[0.08] pb-1.5">
        <div className="flex min-w-0 items-center gap-2">
          {!isBoardEmpty && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-red)]">
              <GraduationCap size={12} />
              <span className="truncate">
                {phase === 'phase1_center'
                  ? 'Topic Spotlight'
                  : phase === 'phase2_docked'
                    ? 'Concept Notes'
                    : phase === 'phase3_example'
                      ? exampleOnlyMode
                        ? 'Worked Example · Full Board'
                        : 'Worked Example'
                      : 'Classroom Board'}
              </span>
            </span>
          )}
          {guardrail?.decision === 'IN_CONTEXT' && guardrail.source && (
            <span className="hidden items-center gap-1 font-mono text-[10px] text-[var(--ink-blue)] md:inline-flex">
              <BookOpenCheck size={10} /> {guardrail.source}
            </span>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <AnimatePresence>
            {cardLoading && (
              <motion.div
                key="loading"
                role="status"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="inline-flex items-center gap-1.5 rounded-full border bg-canvas/90 px-2.5 py-1 font-mono text-[10.5px] text-muted shadow-card"
              >
                <Loader2 size={12} className="animate-spin text-tomato" /> Preparing visual…
              </motion.div>
            )}
          </AnimatePresence>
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
      </div>

      {/* Pending Topic Prompt when user explicitly clicked Lock */}
      <AnimatePresence>
        {pendingTopic && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-1.5 flex shrink-0 items-center justify-between gap-3 border-b border-tomato/30 bg-tomato/[0.07] px-3 py-1 text-[12px]"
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

      {/* Main Open Dry-Erase Whiteboard Surface (NO inner cards!) */}
      {isBoardEmpty ? (
        <div className="min-h-0 flex-1">{emptyState}</div>
      ) : phase === 'phase1_center' && anchorContent ? (
        /* ── PHASE 1: CENTER SPOTLIGHT DIRECTLY ON OPEN BOARD ──────────────── */
        <div className="flex min-h-0 flex-1 items-center justify-center px-6 py-4">
          <motion.div
            layoutId="formula-anchor"
            transition={{ type: 'spring', stiffness: 260, damping: 28 }}
            className="w-full max-w-2xl text-center"
          >
            <div className="mb-1 inline-block font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--ink-red)]">
              <PenText text={anchorContent.title} active={false} done speed="instant" />
              <MarkerUnderline tone="red" className="mx-auto max-w-[180px]" />
            </div>

            {anchorContent.latex && (
              <PenSweepReveal
                active={p1Stage === 'formula'}
                done={p1Stage !== 'formula'}
                speed={penSpeed}
                boardRef={boardRef}
                onCaretMove={setPenPoint}
                onDone={handlePhase1FormulaDone}
                className="my-5"
              >
                <div className="overflow-x-auto text-[clamp(2.2rem,4vw,3.4rem)] text-[var(--ink-navy)]">
                  <Katex latex={anchorContent.latex} />
                </div>
              </PenSweepReveal>
            )}

            {anchorContent.definition && (p1Stage === 'def' || p1Stage === 'done') && (
              <p className="font-marker mx-auto mt-3 max-w-xl text-[18px] leading-relaxed text-[var(--ink-blue)]">
                <PenText
                  text={anchorContent.definition}
                  active={p1Stage === 'def'}
                  done={p1Stage === 'done'}
                  speed={penSpeed}
                  boardRef={boardRef}
                  onCaretMove={setPenPoint}
                  onDone={handlePhase1DefDone}
                />
              </p>
            )}
          </motion.div>
        </div>
      ) : exampleOnlyMode ? (
        /* ── FULL-BOARD WORKED EXAMPLE VIEW (100% WIDTH) ─────────────────────── */
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden px-4 py-2">
          {/* Compact Full-Width Topic + Formula Ribbon on Board */}
          {anchorContent && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-ink/[0.1] pb-2">
              <div className="min-w-0">
                <div className="inline-block max-w-full">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-red)]">
                    {anchorContent.title}
                  </span>
                  <MarkerUnderline tone="red" animate={false} />
                </div>
                {anchorContent.definition && (
                  <p className="font-marker mt-0.5 text-[14.5px] leading-snug text-[var(--ink-navy)]/80 break-words">
                    <RichMathText text={anchorContent.definition} />
                  </p>
                )}
              </div>
              {anchorContent.latex && (
                <div className="max-w-full overflow-x-auto text-[1.25rem] text-[var(--ink-navy)]">
                  <Katex latex={anchorContent.latex} display={false} />
                </div>
              )}
            </div>
          )}

          {/* Full-Width Problem Statement */}
          <div className="relative shrink-0 min-w-0 py-0.5">
            {zones.right_problem.status === 'rubbed_ready' ? (
              <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.right_problem} onAskDoubt={onFollowUp} />
            ) : zones.right_problem.content?.kind === 'doubt_solution' ? (
              <DoubtSolutionInk
                block={zones.right_problem.content}
                writing={rubbedWriting === 'right_problem'}
                speed={penSpeed}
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
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-block">
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-red)]">
                      {problemContent.title}
                    </span>
                    <MarkerUnderline tone="red" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {activeRubbedZoneId && zones.right_problem.status === 'written' && <PreservedBadge />}
                    {problemContent.difficulty && (
                      <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-amber)]">
                        [{problemContent.difficulty}]
                      </span>
                    )}
                  </div>
                </div>
                <p className="font-marker text-[18px] font-normal leading-relaxed text-[var(--ink-navy)] break-words">
                  <PenText
                    text={problemContent.problem || ''}
                    active={zones.right_problem.status === 'writing' && p3Stage === 'problem'}
                    done={zones.right_problem.status === 'written'}
                    speed={penSpeed}
                    boardRef={boardRef}
                    onCaretMove={setPenPoint}
                    onDone={handlePhase3ProblemDone}
                  />
                </p>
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

          {/* Full-Width Worked Steps + Exact Computed Answer */}
          <div className="relative min-h-0 min-w-0 flex-1 py-0.5">
            {zones.right_steps.status === 'rubbed_ready' ? (
              <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.right_steps} onAskDoubt={onFollowUp} />
            ) : zones.right_steps.content?.kind === 'doubt_solution' ? (
              <DoubtSolutionInk
                block={zones.right_steps.content}
                writing={rubbedWriting === 'right_steps'}
                speed={penSpeed}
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
              <div className="flex min-h-0 flex-col justify-between gap-3">
                <div className="min-w-0">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-green)]">
                      {stepsContent.title}
                    </span>
                    {activeRubbedZoneId && zones.right_steps.status === 'written' && <PreservedBadge />}
                  </div>

                  <ol className="space-y-2.5">
                    {(stepsContent.steps ?? []).map((step, idx) => {
                      const isWritingSteps = zones.right_steps.status === 'writing' && p3Stage === 'steps';
                      const isDoneStep = zones.right_steps.status === 'written' || idx < revealedSteps;
                      const isActiveStep = isWritingSteps && idx === revealedSteps;
                      if (!isDoneStep && !isActiveStep) return null;
                      return (
                        <li key={idx} className="flex min-w-0 items-start gap-2.5 text-[16.5px] leading-relaxed text-[var(--ink-navy)]">
                          <span className="font-marker shrink-0 font-bold text-[var(--ink-blue)]">
                            {idx + 1}.
                          </span>
                          <span className="font-marker min-w-0 flex-1 break-words">
                            <PenText
                              text={step}
                              active={isActiveStep}
                              done={isDoneStep}
                              speed={penSpeed}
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
                      initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
                      animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
                      transition={{ duration: 0.42, ease: 'easeOut' }}
                      className="relative mt-1 flex w-fit max-w-full flex-wrap items-center gap-2 border-l-4 border-[var(--ink-green)] pl-3 py-1"
                    >
                      <Check size={17} strokeWidth={2.75} className="shrink-0 text-[var(--ink-green)]" />
                      <span className="font-marker min-w-0 flex-1 break-words text-[17.5px] font-bold text-[var(--ink-green)]">
                        Ans: <PenText text={stepsContent.answer} active={false} done speed="instant" />
                      </span>
                    </motion.div>
                  )}
              </div>
            ) : null}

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
      ) : (
        /* ── PHASE 2, 3, 4: FULL OPEN BOARD (38% LEFT | HAND-DRAWN LINE | 62% RIGHT) ── */
        <div
          className={cn(
            'relative grid min-h-0 flex-1 grid-cols-1 gap-x-4 gap-y-3 overflow-x-hidden px-3 py-1',
            problemContent || stepsContent || zones.right_problem.status === 'rubbed_ready' || zones.right_steps.status === 'rubbed_ready'
              ? 'lg:grid-cols-[minmax(0,38fr)_auto_minmax(0,62fr)]'
              : 'grid-cols-1',
          )}
        >
          {/* LEFT REGION (~38%): Top-Left Anchor Formula + Below Concept Explanation */}
          <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden">
            {/* ZONE 1: top_left_anchor */}
            <div className="relative shrink-0 px-1 py-0.5">
              {zones.top_left_anchor.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.top_left_anchor} onAskDoubt={onFollowUp} />
              ) : zones.top_left_anchor.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionInk
                  block={zones.top_left_anchor.content}
                  writing={rubbedWriting === 'top_left_anchor'}
                  speed={penSpeed}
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
                <div className="h-[220px] overflow-hidden">
                  <CodeHighlightView card={zones.top_left_anchor.content.codeCard} size="sm" />
                </div>
              ) : !isFormulaLayout && zones.top_left_anchor.content?.plotCard ? (
                <div className="h-[220px] overflow-hidden">
                  <MiniPlotView card={zones.top_left_anchor.content.plotCard} size="sm" />
                </div>
              ) : anchorContent ? (
                <motion.div
                  layoutId="formula-anchor"
                  transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                  className="relative"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-block">
                      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-red)]">
                        {anchorContent.title}
                      </span>
                      <MarkerUnderline tone="red" animate={false} />
                    </div>
                    {activeRubbedZoneId && zones.top_left_anchor.status === 'written' && <PreservedBadge />}
                  </div>
                  {anchorContent.latex && (
                    <div className="my-2 overflow-x-auto text-[clamp(1.45rem,2.3vw,2.1rem)] text-[var(--ink-navy)]">
                      <Katex latex={anchorContent.latex} />
                    </div>
                  )}
                  {anchorContent.definition && (
                    <p className="font-marker text-[15px] leading-snug text-[var(--ink-navy)]/85 break-words">
                      <RichMathText text={anchorContent.definition} />
                    </p>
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

            {/* Subtle hand-drawn horizontal marker separator on Left */}
            {anchorContent && conceptContent && zones.bottom_left_concept.status !== 'empty' && (
              <svg viewBox="0 0 300 6" preserveAspectRatio="none" className="h-1.5 w-full shrink-0 opacity-25" aria-hidden>
                <path d="M2 3 Q90 1, 180 4 T298 3" fill="none" stroke="var(--ink-blue)" strokeWidth="1.5" strokeDasharray="6 4" />
              </svg>
            )}

            {/* ZONE 2: bottom_left_concept */}
            <div className="relative min-h-0 flex-1 px-1 py-0.5">
              {zones.bottom_left_concept.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.bottom_left_concept} onAskDoubt={onFollowUp} />
              ) : zones.bottom_left_concept.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionInk
                  block={zones.bottom_left_concept.content}
                  writing={rubbedWriting === 'bottom_left_concept'}
                  speed={penSpeed}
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
                <div className="flex h-full min-h-0 flex-col overflow-y-auto pr-1">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="inline-block">
                      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-blue)]">
                        {conceptContent.title}
                      </span>
                      <MarkerUnderline tone="blue" />
                    </div>
                    {activeRubbedZoneId && zones.bottom_left_concept.status === 'written' && <PreservedBadge />}
                  </div>

                  {conceptContent.misconception && (
                    <div className="mb-2 border-l-2 border-[var(--ink-red)] pl-2.5 text-[13px]">
                      <div className="flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-red)]">
                        <AlertTriangle size={10} /> Common Trap
                      </div>
                      <p className="font-marker text-[var(--ink-red)]/90 break-words">
                        <RichMathText text={conceptContent.misconception.correction} />
                      </p>
                    </div>
                  )}

                  <ul className="space-y-2 text-[15.5px] leading-snug text-[var(--ink-blue)]">
                    {(conceptContent.bullets ?? []).map((b, i) => {
                      const isWritingConcept = zones.bottom_left_concept.status === 'writing' && p2Stage === 'concept';
                      const isDoneBullet = zones.bottom_left_concept.status === 'written' || i < conceptBulletIdx;
                      const isActiveBullet = isWritingConcept && i === conceptBulletIdx;
                      if (!isDoneBullet && !isActiveBullet) return null;
                      return (
                        <li key={i} className="flex min-w-0 items-start gap-2">
                          <span className="mt-1 font-marker font-bold text-[var(--ink-red)]">→</span>
                          <span className="font-marker min-w-0 flex-1 break-words">
                            <PenText
                              text={b}
                              active={isActiveBullet}
                              done={isDoneBullet}
                              speed={penSpeed}
                              boardRef={boardRef}
                              onCaretMove={isActiveBullet ? setPenPoint : undefined}
                              onDone={isActiveBullet ? () => handleConceptBulletDone(i) : undefined}
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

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

          {/* HAND-DRAWN SVG VERTICAL MARKER DIVIDER LINE */}
          <div ref={dividerTrackRef} className="relative hidden w-3 items-stretch justify-center lg:flex" aria-hidden>
            {(phase === 'phase3_example' || phase === 'phase4_interactive') && (
              <motion.div
                className="h-full w-3"
                initial={{ clipPath: penSpeed === 'instant' ? 'inset(0 0 0% 0)' : 'inset(0 0 100% 0)' }}
                animate={{ clipPath: 'inset(0 0 0% 0)' }}
                transition={{ duration: penSpeed === 'fast' ? 0.22 : penSpeed === 'instant' ? 0 : 0.38, ease: 'easeInOut' }}
              >
                <svg className="h-full w-3 overflow-visible" viewBox="0 0 12 100" preserveAspectRatio="none">
                  <path
                    d="M6 1 Q4.6 28 6.4 55 T5.8 99"
                    fill="none"
                    stroke="var(--ink-red)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray="6 4"
                    opacity="0.38"
                  />
                </svg>
              </motion.div>
            )}
          </div>

          {/* RIGHT REGION (~62%): Solved Example Problem + Steps + Green Marker Answer */}
          <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden">
            {/* ZONE 3: right_problem */}
            <div className="relative shrink-0 px-1 py-0.5">
              {zones.right_problem.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.right_problem} onAskDoubt={onFollowUp} />
              ) : zones.right_problem.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionInk
                  block={zones.right_problem.content}
                  writing={rubbedWriting === 'right_problem'}
                  speed={penSpeed}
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
                <div>
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-block">
                      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-red)]">
                        {problemContent.title}
                      </span>
                      <MarkerUnderline tone="red" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeRubbedZoneId && zones.right_problem.status === 'written' && <PreservedBadge />}
                      {problemContent.difficulty && (
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-amber)]">
                          [{problemContent.difficulty}]
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="font-marker text-[16.5px] font-normal leading-snug text-[var(--ink-navy)] break-words">
                    <PenText
                      text={problemContent.problem || ''}
                      active={zones.right_problem.status === 'writing' && p3Stage === 'problem'}
                      done={zones.right_problem.status === 'written'}
                      speed={penSpeed}
                      boardRef={boardRef}
                      onCaretMove={setPenPoint}
                      onDone={handlePhase3ProblemDone}
                    />
                  </p>
                </div>
              ) : phase === 'phase2_docked' ? (
                <p className="font-marker py-2 text-[14.5px] text-muted/65">Writing worked example next…</p>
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
            <div className="relative min-h-0 flex-1 px-1 py-0.5">
              {zones.right_steps.status === 'rubbed_ready' ? (
                <RubbedReadyPlaceholder zoneLabel={ZONE_LABELS.right_steps} onAskDoubt={onFollowUp} />
              ) : zones.right_steps.content?.kind === 'doubt_solution' ? (
                <DoubtSolutionInk
                  block={zones.right_steps.content}
                  writing={rubbedWriting === 'right_steps'}
                  speed={penSpeed}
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
                <div className="flex h-full min-h-0 flex-col justify-between gap-2 overflow-y-auto pr-1">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-green)]">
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
                          <li key={idx} className="flex items-start gap-2 text-[15.5px] leading-snug text-[var(--ink-navy)]">
                            <span className="font-marker shrink-0 font-bold text-[var(--ink-blue)]">
                              {idx + 1}.
                            </span>
                            <span className="font-marker min-w-0 flex-1 break-words">
                              <PenText
                                text={step}
                                active={isActiveStep}
                                done={isDoneStep}
                                speed={penSpeed}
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

                  {/* Hand-drawn green marker bracket around final answer (no UI card!) */}
                  {stepsContent.answer &&
                    (zones.right_steps.status === 'written' ||
                      revealedSteps >= (stepsContent.steps?.length ?? 0)) && (
                      <motion.div
                        initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
                        animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
                        transition={{ duration: 0.42, ease: 'easeOut' }}
                        className="relative mt-1 flex w-fit max-w-full flex-wrap items-center gap-2 border-l-4 border-[var(--ink-green)] pl-3 py-1"
                      >
                        <Check size={16} strokeWidth={2.75} className="shrink-0 text-[var(--ink-green)]" />
                        <span className="font-marker min-w-0 flex-1 break-words text-[16.5px] font-bold text-[var(--ink-green)]">
                          Ans: <PenText text={stepsContent.answer} active={false} done speed="instant" />
                        </span>
                      </motion.div>
                    )}
                </div>
              ) : null}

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

      {/* Ask-Next Classroom Chips */}
      {!isBoardEmpty && onFollowUp && displayFollowUps.length > 0 && phase !== 'phase1_center' && (
        <div className="mt-1.5 flex shrink-0 flex-wrap items-center gap-1.5 border-t border-ink/[0.08] pt-1.5">
          <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
            {activeRubbedZoneId ? 'Solve in cleared space:' : 'Ask next:'}
          </span>
          {displayFollowUps.map((q) => {
            const on = selectedFollowUp === q;
            return (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUp(q)}
                className={cn(
                  'indic rounded-full border px-2.5 py-0.5 text-[12px] transition',
                  on
                    ? 'border-tomato bg-tomato text-white'
                    : 'bg-canvas/50 hover:border-tomato/50 hover:text-tomato-600 dark:hover:text-tomato-400',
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
    <span className="inline-flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.12em] text-[var(--ink-green)]">
      <ShieldCheck size={10} /> Preserved
    </span>
  );
}

/** Open-board doubt resolution written directly with the Blue/Teal marker inside a rubbed space. */
function DoubtSolutionInk({
  block,
  writing,
  speed,
  boardRef,
  onCaretMove,
  onDone,
}: {
  block: BoardBlock;
  writing: boolean;
  speed: PenSpeed;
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
    <div className="flex h-full min-h-0 min-w-0 flex-col justify-between gap-2 overflow-y-auto overflow-x-hidden border-l-2 border-dashed border-[var(--ink-blue)]/45 pl-3">
      <div className="space-y-1.5">
        <div className="inline-block">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-blue)]">
            <Sparkles size={10} /> Doubt Solved Here · {block.title}
          </span>
          <MarkerUnderline tone="blue" />
        </div>

        <p className="font-marker text-[15.5px] leading-snug text-[var(--ink-navy)]">
          <PenText
            text={headline}
            active={writing && stage === 'problem'}
            done={!writing || stage === 'steps'}
            speed={speed}
            boardRef={boardRef}
            onCaretMove={onCaretMove}
            onDone={() => {
              if (steps.length > 0) setStage('steps');
              else onDone();
            }}
          />
        </p>

        {stage === 'steps' && steps.length > 0 && (
          <ol className="space-y-1">
            {steps.map((s, idx) => {
              const isDone = !writing || idx < stepIdx;
              const isActive = writing && idx === stepIdx;
              if (!isDone && !isActive) return null;
              return (
                <li key={idx} className="flex items-start gap-2 text-[15px] leading-snug text-[var(--ink-blue)]">
                  <span className="font-marker shrink-0 font-bold">{idx + 1}.</span>
                  <span className="font-marker min-w-0 flex-1">
                    <PenText
                      text={s}
                      active={isActive}
                      done={isDone}
                      speed={speed}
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
          initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
          animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
          className="flex w-fit max-w-full flex-wrap items-center gap-2 border-l-4 border-[var(--ink-green)] pl-3 py-0.5 text-[15.5px] font-bold text-[var(--ink-green)]"
        >
          <Check size={15} strokeWidth={2.75} className="shrink-0" />
          <span className="font-marker min-w-0 flex-1 break-words">
            Ans: <PenText text={block.answer} active={false} done speed="instant" />
          </span>
        </motion.div>
      )}
    </div>
  );
}
