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

export type PlayMode = "vocab" | "fill_blank";

const WRONG_WORDS_KEY = "goi-battle:wrong-words:v1";
const STAGE_PROGRESS_KEY = "goi-battle:stage-progress:v1";
const RECENT_QUESTIONS_KEY = "goi-battle:recent-questions:v1";
const PLAY_MODE_KEY = "goi-battle:play-mode:v1";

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

/** ステージごとの直近出題ID（古い順 → 末尾が最新） */
export function loadRecentQuestionIds(stageId: string): string[] {
  const all = safeReadJson<Record<string, string[]>>(RECENT_QUESTIONS_KEY, {});
  const list = all[stageId];
  return Array.isArray(list) ? list : [];
}

/** 出題済みIDを末尾（最新）へ移動して記録し、次回の重複を防ぐ */
export function recordRecentQuestionIds(
  stageId: string,
  questionIds: readonly string[],
  maxKeep = 200,
): void {
  if (questionIds.length === 0) return;
  const all = safeReadJson<Record<string, string[]>>(RECENT_QUESTIONS_KEY, {});
  const seenNew = new Set(questionIds);
  const kept = (Array.isArray(all[stageId]) ? all[stageId] : []).filter((id) => !seenNew.has(id));
  const merged = [...kept, ...questionIds];
  all[stageId] = merged.length > maxKeep ? merged.slice(merged.length - maxKeep) : merged;
  safeWriteJson(RECENT_QUESTIONS_KEY, all);
}

export function loadPlayMode(): PlayMode {
  try {
    const raw = window.localStorage.getItem(PLAY_MODE_KEY);
    return raw === "fill_blank" ? "fill_blank" : "vocab";
  } catch {
    return "vocab";
  }
}

export function savePlayMode(mode: PlayMode): void {
  try {
    window.localStorage.setItem(PLAY_MODE_KEY, mode);
  } catch {
    // ストレージ不可時はメモリのみ
  }
}
