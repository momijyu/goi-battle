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

export type QuestionWaveKey = "meaning" | "synonym" | "antonym" | "fill_blank" | "boss";

export function getQuestionWaveKey(q: Question): QuestionWaveKey {
  if (q.role === "boss") return "boss";
  if (q.type === "meaning") return "meaning";
  if (q.type === "fill_blank") return "fill_blank";
  return q.relationType === "synonym" ? "synonym" : "antonym";
}

/**
 * ステージ用に「意味 → 類義語 → 対義語 → （穴埋め） → ボス」の順で問題を並べ、
 * 各グループ内と選択肢順序をシャッフルする（判定は choice.id のためズレない）。
 * 10問 (5-2-2-1) でも将来の 15問 (5-5-5) でも同じ関数でそのまま動く。
 */
export function buildStageSession(
  questions: Question[],
  stage: StageMeta,
): Question[] {
  const pool = questions.filter((q) => q.stageId === stage.stageId);
  const normals = pool.filter((q) => q.role !== "boss");
  const bosses = shuffleArray(pool.filter((q) => q.role === "boss"));

  const byWave = {
    meaning: shuffleArray(normals.filter((q) => q.type === "meaning")),
    synonym: shuffleArray(
      normals.filter((q) => q.type === "relation" && q.relationType === "synonym"),
    ),
    antonym: shuffleArray(
      normals.filter((q) => q.type === "relation" && q.relationType === "antonym"),
    ),
    fill_blank: shuffleArray(normals.filter((q) => q.type === "fill_blank")),
  };

  const orderedNormals = [
    ...byWave.meaning,
    ...byWave.synonym,
    ...byWave.antonym,
    ...byWave.fill_blank,
  ];

  // ボスは最大2問（2撃で撃破する山場）。1問しかないステージでもそのまま動く。
  const selectedBosses = bosses.slice(0, Math.min(2, bosses.length, stage.questionCount));
  const neededNormals = Math.max(0, stage.questionCount - selectedBosses.length);
  const selectedNormals = orderedNormals.slice(0, neededNormals);

  const ordered = [...selectedNormals, ...selectedBosses];

  return ordered.map((q) => ({
    ...q,
    choices: shuffleArray(q.choices) as Question["choices"],
  }));
}

export function pickReplacementQuestion(
  pool: readonly Question[],
  currentQuestion: Question,
  usedIds: ReadonlySet<string>,
): Question | null {
  const wave = getQuestionWaveKey(currentQuestion);
  const candidates = pool.filter(
    (q) => q.id !== currentQuestion.id && !usedIds.has(q.id) && getQuestionWaveKey(q) === wave,
  );
  if (candidates.length === 0) return null;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  return {
    ...picked,
    choices: shuffleArray(picked.choices) as Question["choices"],
  };
}

export function reshuffleQuestionChoices(question: Question): Question {
  return {
    ...question,
    choices: shuffleArray(question.choices) as Question["choices"],
  };
}

export function getQuestionTimeLimitMs(
  question: Question,
  difficultyDefaultMs: number,
): number {
  return question.timeLimitMs ?? difficultyDefaultMs;
}
