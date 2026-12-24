import type { Difficulty, Manifest, Question, QuestionFile, StageMeta } from "../types/question";

const EXPECTED_SCHEMA_VERSION = "1.0";

export const QUESTIONS_PER_STAGE = 10;

let cachedManifest: Manifest | null = null;
const cachedQuestionFiles = new Map<string, QuestionFile>();

export async function loadManifest(): Promise<Manifest> {
  if (cachedManifest) return cachedManifest;
  const res = await fetch("/questions/manifest.json", { cache: "no-cache" });
  if (!res.ok) {
    throw new Error(`manifest.json の取得に失敗しました (${res.status})`);
  }
  const data = (await res.json()) as Manifest;
  if (data.schemaVersion !== EXPECTED_SCHEMA_VERSION) {
    throw new Error(`未対応の schemaVersion です: ${data.schemaVersion}`);
  }
  cachedManifest = data;
  return data;
}

export async function loadQuestionsForDifficulty(
  manifest: Manifest,
  difficulty: Difficulty,
): Promise<QuestionFile> {
  const entry = manifest.difficulties[difficulty];
  const cacheKey = `${difficulty}:${manifest.datasetVersion}`;
  const existing = cachedQuestionFiles.get(cacheKey);
  if (existing) return existing;

  const url = `${entry.file}?v=${encodeURIComponent(manifest.datasetVersion)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`問題データの取得に失敗しました (${res.status})`);
  }
  const data = (await res.json()) as QuestionFile;
  if (data.schemaVersion !== EXPECTED_SCHEMA_VERSION) {
    throw new Error(`未対応の問題データ形式です: ${data.schemaVersion}`);
  }
  if (!Array.isArray(data.questions)) {
    throw new Error("問題データの配列が不正です");
  }
  cachedQuestionFiles.set(cacheKey, data);
  return data;
}

export function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * ステージ用に「通常9問（ランダム）＋ボス1問（最後）」を構成し、
 * 各問題の選択肢順序もシャッフルする（判定は choice.id のためズレない）。
 */
export function buildStageSession(
  questions: Question[],
  stage: StageMeta,
): Question[] {
  const pool = questions.filter((q) => q.stageId === stage.stageId);
  const normals = shuffleArray(pool.filter((q) => q.role !== "boss"));
  const bosses = shuffleArray(pool.filter((q) => q.role === "boss"));

  const neededNormals = Math.max(0, stage.questionCount - 1);
  const selectedNormals = normals.slice(0, neededNormals);
  const selectedBoss = bosses[0];

  const ordered = selectedBoss ? [...selectedNormals, selectedBoss] : pool.slice(0, stage.questionCount);

  return ordered.map((q) => ({
    ...q,
    choices: shuffleArray(q.choices) as Question["choices"],
  }));
}

export function getQuestionTimeLimitMs(
  question: Question,
  difficultyDefaultMs: number,
): number {
  return question.timeLimitMs ?? difficultyDefaultMs;
}
