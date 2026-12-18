import { useCallback, useEffect, useState } from 'react';
import * as engine from '../lib/masteryEngine';
import type { LearningLanguage } from '../lib/learningI18n';
import type {
  ActiveTestSession,
  AnswerCheckResult,
  DifficultyLevel,
  LearningSubject,
  RemediationPayload,
  StudentProfileResponse,
  TestAnswerInput,
  TestModeKind,
  TestSubmissionResult,
} from '../types/learning';

/**
 * Adaptive Test Mode + mastery data source.
 *
 * Talks to the voice_full SQLite API (`/api/learning/*`) through the same origin as the
 * voice bot: the Vite proxy in dev/preview, or `VITE_BOT_URL` when UI and bot are hosted
 * apart (`VITE_API_BASE_URL` is accepted as an alias). If the backend is not reachable it
 * falls back to `lib/masteryEngine.ts` over localStorage, which runs the same algorithm.
 */
const STUDENT_ID = 'demo-student';
const STORAGE_KEY = 'vanistem.learning_db.v1';
const BASE = (
  ((import.meta.env.VITE_BOT_URL as string | undefined) ?? (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '') as string
).replace(/\/+$/, '');
const API = `${BASE}/api/learning`;

function loadStore(): engine.LocalStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return engine.normalizeStore(raw ? JSON.parse(raw) : null);
  } catch {
    return engine.defaultStore();
  }
}

function saveStore(store: engine.LocalStore) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* quota / storage disabled */
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const id = window.setTimeout(() => ctrl.abort(), 3500);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(id);
  }
}

const post = <T,>(path: string, body: unknown) => fetchJson<T>(`${API}${path}`, { method: 'POST', body: JSON.stringify(body) });

export function useLearningEngine() {
  const [profile, setProfile] = useState<StudentProfileResponse>(() => engine.buildProfile(loadStore()));
  const [backendMode, setBackendMode] = useState<'sqlite' | 'local'>('local');
  const [loading, setLoading] = useState(false);

  /** Run against SQLite; on any network/server failure run the local mirror instead. */
  const withFallback = useCallback(async <T,>(remote: () => Promise<T>, local: (store: engine.LocalStore) => T): Promise<T> => {
    try {
      const out = await remote();
      setBackendMode('sqlite');
      return out;
    } catch {
      setBackendMode('local');
      const store = loadStore();
      const out = local(store);
      saveStore(store);
      setProfile(engine.buildProfile(store));
      return out;
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const data = await withFallback(
      () => fetchJson<StudentProfileResponse>(`${API}/profile/${STUDENT_ID}`),
      (store) => engine.buildProfile(store),
    );
    setProfile(data);
    return data;
  }, [withFallback]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const startTest = useCallback(
    async (opts: {
      mode: TestModeKind;
      subject?: LearningSubject;
      targetTopic?: string | null;
      difficulty?: DifficultyLevel | null;
      count?: number;
    }): Promise<ActiveTestSession> => {
      setLoading(true);
      try {
        return await withFallback(
          () =>
            post<ActiveTestSession>('/tests/start', {
              student_id: STUDENT_ID,
              mode: opts.mode,
              subject: opts.subject || 'all',
              target_topic: opts.targetTopic || null,
              difficulty: opts.difficulty || null,
              count: opts.count || null,
            }),
          (store) => engine.startTest(store, opts),
        );
      } finally {
        setLoading(false);
      }
    },
    [withFallback],
  );

  const submitTest = useCallback(
    async (session: ActiveTestSession, answers: TestAnswerInput[]): Promise<TestSubmissionResult> => {
      setLoading(true);
      try {
        // A session started locally must be graded locally (the server has never seen it).
        const remote = session.session_id.startsWith('local-')
          ? () => Promise.reject(new Error('local session'))
          : () => post<TestSubmissionResult>(`/tests/${session.session_id}/submit`, { answers });
        const result = await withFallback(remote, (store) => engine.submitTest(store, session, answers));
        if (!session.session_id.startsWith('local-')) void refreshProfile();
        return result;
      } finally {
        setLoading(false);
      }
    },
    [refreshProfile, withFallback],
  );

  /** Instant feedback for one answer (Voice Quiz); records nothing until submitTest. */
  const checkAnswer = useCallback(
    async (session: ActiveTestSession, questionId: string, selected: number | null): Promise<AnswerCheckResult> => {
      if (session.session_id.startsWith('local-')) return engine.checkAnswer(session, questionId, selected);
      try {
        return await post<AnswerCheckResult>(`/tests/${session.session_id}/check`, {
          question_id: questionId,
          selected_option: selected,
        });
      } catch {
        // Server unreachable mid-test: the bank is shared, so grade the same question locally.
        return engine.checkAnswer(session, questionId, selected);
      }
    },
    [],
  );

  const getRemediationContext = useCallback(
    async (topic: string): Promise<RemediationPayload> => {
      const payload = await withFallback(
        () => post<RemediationPayload>('/remediation/context', { student_id: STUDENT_ID, topic, mark_started: true }),
        (store) => engine.buildRemediation(store, topic),
      );
      void refreshProfile();
      return payload;
    },
    [refreshProfile, withFallback],
  );

  const completeRemediation = useCallback(
    async (topic: string) => {
      await withFallback(
        () => post('/remediation/complete', { student_id: STUDENT_ID, topic, notes: 'Completed in Live Studio' }),
        (store) => engine.completeRemediation(store, topic),
      );
      void refreshProfile();
    },
    [refreshProfile, withFallback],
  );

  const resetLocalDemoData = useCallback(() => {
    const fresh = engine.defaultStore();
    saveStore(fresh);
    setProfile(engine.buildProfile(fresh));
  }, []);

  const setPreferredLanguage = useCallback(
    async (lang: LearningLanguage) => {
      // Optimistically update local profile immediately so UI & voice switch at once.
      setProfile((prev) => ({
        ...prev,
        student: { ...prev.student, preferred_language: lang },
      }));
      const store = loadStore();
      store.student.preferred_language = lang;
      saveStore(store);
      try {
        await post(`/student/${STUDENT_ID}/language`, { preferred_language: lang });
      } catch {
        /* localStorage already updated */
      }
    },
    [],
  );

  return {
    profile,
    backendMode,
    loading,
    refreshProfile,
    startTest,
    submitTest,
    checkAnswer,
    getRemediationContext,
    completeRemediation,
    setPreferredLanguage,
    resetLocalDemoData,
  };
}
