import bank from '../../voice_full/learning_db/question_bank.json';
import type { LocalSeedQuestion } from '../types/learning';

/**
 * Demo-mode fallback question bank + prerequisite graph.
 *
 * Same file the backend seeds SQLite from (`voice_full/learning_db/question_bank.json`),
 * so the Test -> Weak Detection -> Simplified Voice + Whiteboard -> Retest -> Mastery loop
 * behaves the same with or without the voice_full server.
 */
export const LOCAL_SEED_QUESTIONS = bank.questions as unknown as LocalSeedQuestion[];

/** topic -> prerequisite topics (AdaptEd-AI DFS root-cause graph, static). */
export const PREREQUISITES = bank.prerequisites as Record<string, string[]>;
