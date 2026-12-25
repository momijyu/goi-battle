import type { Difficulty } from "../types/question";

export interface WrongWordRecord {
  questionId: string;
  difficulty: Difficulty;
  wrongCount: number;
  timeoutCount: number;
  lastWrongAt: string;
}

export interface StageProgress {
  cleared: boolean;
  bestScore: number;
  bestCombo: number;
  clearedAt?: string;
}

const WRONG_WORDS_KEY = "goi-battle:wrong-words:v1";
const STAGE_PROGRESS_KEY = "goi-battle:stage-progress:v1";

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ストレージ制限・シークレットモード時は黙って無視
  }
}

export function loadWrongWords(): Record<string, WrongWordRecord> {
  return safeReadJson<Record<string, WrongWordRecord>>(WRONG_WORDS_KEY, {});
}

export function recordMistake(
  questionId: string,
  difficulty: Difficulty,
  reason: "wrong" | "timeout",
): void {
  const map = loadWrongWords();
  const prev = map[questionId];
  map[questionId] = {
    questionId,
    difficulty,
    wrongCount: (prev?.wrongCount ?? 0) + (reason === "wrong" ? 1 : 0),
    timeoutCount: (prev?.timeoutCount ?? 0) + (reason === "timeout" ? 1 : 0),
    lastWrongAt: new Date().toISOString(),
  };
  safeWriteJson(WRONG_WORDS_KEY, map);
}

export function removeMistake(questionId: string): void {
  const map = loadWrongWords();
  delete map[questionId];
  safeWriteJson(WRONG_WORDS_KEY, map);
}

export function clearMistakes(): void {
  safeWriteJson(WRONG_WORDS_KEY, {});
}

export function loadStageProgress(): Record<string, StageProgress> {
  return safeReadJson<Record<string, StageProgress>>(STAGE_PROGRESS_KEY, {});
}

export function saveStageResult(
  stageId: string,
  cleared: boolean,
  score: number,
  maxCombo: number,
): StageProgress {
  const all = loadStageProgress();
  const prev = all[stageId];
  const next: StageProgress = {
    cleared: Boolean(prev?.cleared || cleared),
    bestScore: Math.max(prev?.bestScore ?? 0, score),
    bestCombo: Math.max(prev?.bestCombo ?? 0, maxCombo),
    clearedAt: cleared ? new Date().toISOString() : prev?.clearedAt,
  };
  all[stageId] = next;
  safeWriteJson(STAGE_PROGRESS_KEY, all);
  return next;
}
