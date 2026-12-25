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

const NORMAL_WAVE_QUOTAS: { key: Exclude<QuestionWaveKey, "boss">; count: number }[] = [
  { key: "meaning", count: 5 },
  { key: "synonym", count: 2 },
  { key: "antonym", count: 2 },
  { key: "fill_blank", count: 0 },
];

/**
 * 未出題の問題をシャッフルして先頭に置き、出題済みの問題は「一番昔に出た順」に後ろへ並べる。
 * プールを一周するまで被らず、一周後も直前の問題がすぐ再登場しにくくなる。
 */
export function prioritizeUnseen<T extends { id: string }>(
  items: readonly T[],
  recentIds: readonly string[] = [],
): T[] {
  if (recentIds.length === 0) return shuffleArray(items);
  const orderIndex = new Map<string, number>();
  recentIds.forEach((id, idx) => orderIndex.set(id, idx));

  const unseen: T[] = [];
  const seen: T[] = [];
  for (const item of items) {
    if (orderIndex.has(item.id)) seen.push(item);
    else unseen.push(item);
  }
  seen.sort((a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0));
  return [...shuffleArray(unseen), ...seen];
}

/**
 * ステージ用に「意味5 → 類義語2 → 対義語2 → ボス2」の配分で問題を並べ、
 * 未出題優先（出題済みは古い順）＆選択肢シャッフルを行う（判定は choice.id のためズレない）。
 * allowedTypes が fill_blank のみのステージでは不足分フォールバックにより全問 fill_blank で構成される。
 */
export function buildStageSession(
  questions: Question[],
  stage: StageMeta,
  recentIds: readonly string[] = [],
): Question[] {
  const pool = questions.filter((q) => q.stageId === stage.stageId);
  const normals = pool.filter((q) => q.role !== "boss");
  const bosses = prioritizeUnseen(
    pool.filter((q) => q.role === "boss"),
    recentIds,
  );

  // ボスは最大2問（2撃で撃破する山場）。1問しかないステージでもそのまま動く。
  const selectedBosses = bosses.slice(0, Math.min(2, bosses.length, stage.questionCount));
  const neededNormals = Math.max(0, stage.questionCount - selectedBosses.length);

  const byWave: Record<Exclude<QuestionWaveKey, "boss">, Question[]> = {
    meaning: prioritizeUnseen(
      normals.filter((q) => q.type === "meaning"),
      recentIds,
    ),
    synonym: prioritizeUnseen(
      normals.filter((q) => q.type === "relation" && q.relationType === "synonym"),
      recentIds,
    ),
    antonym: prioritizeUnseen(
      normals.filter((q) => q.type === "relation" && q.relationType === "antonym"),
      recentIds,
    ),
    fill_blank: prioritizeUnseen(
      normals.filter((q) => q.type === "fill_blank"),
      recentIds,
    ),
  };

  const pickedByWave: Record<Exclude<QuestionWaveKey, "boss">, Question[]> = {
    meaning: [],
    synonym: [],
    antonym: [],
    fill_blank: [],
  };

  let remainingNeeded = neededNormals;
  for (const { key, count } of NORMAL_WAVE_QUOTAS) {
    if (remainingNeeded <= 0) break;
    const take = Math.min(count, byWave[key].length, remainingNeeded);
    pickedByWave[key].push(...byWave[key].slice(0, take));
    remainingNeeded -= take;
  }

  // 配分で足りない分があれば他グループの未使用問題で埋める
  if (remainingNeeded > 0) {
    for (const { key } of NORMAL_WAVE_QUOTAS) {
      if (remainingNeeded <= 0) break;
      const already = pickedByWave[key].length;
      const extras = byWave[key].slice(already, already + remainingNeeded);
      pickedByWave[key].push(...extras);
      remainingNeeded -= extras.length;
    }
  }

  const ordered = [
    ...pickedByWave.meaning,
    ...pickedByWave.synonym,
    ...pickedByWave.antonym,
    ...pickedByWave.fill_blank,
    ...selectedBosses,
  ];

  return ordered.map((q) => ({
    ...q,
    choices: shuffleArray(q.choices) as Question["choices"],
  }));
}

export function pickReplacementQuestion(
  pool: readonly Question[],
  currentQuestion: Question,
  usedIds: ReadonlySet<string>,
  recentIds: readonly string[] = [],
): Question | null {
  const wave = getQuestionWaveKey(currentQuestion);
  const candidates = pool.filter(
    (q) => q.id !== currentQuestion.id && !usedIds.has(q.id) && getQuestionWaveKey(q) === wave,
  );
  if (candidates.length === 0) return null;
  const prioritized = prioritizeUnseen(candidates, recentIds);
  const picked = prioritized[0];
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
