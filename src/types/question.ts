export type Difficulty = "normal" | "hard" | "extreme";
export type PartOfSpeech = "n" | "v" | "a" | "r";
export type QuestionType = "meaning" | "fill_blank" | "relation";
export type RelationType = "synonym" | "antonym";

export interface Choice {
  id: string;
  text: string;
  reading?: string;
}

export interface QuestionSource {
  kind: "wordnet" | "manual" | "community";
  synsetId?: string | null;
  rewrittenBy?: "rule" | "llm" | "human";
}

interface BaseQuestion {
  id: string;
  difficulty: Difficulty;
  stageId: string;
  role: "normal" | "boss";
  pos: PartOfSpeech;
  targetWord: string;
  reading?: string;
  prompt: string;
  choices: [Choice, Choice, Choice, Choice];
  answerId: string;
  explanation: string;
  timeLimitMs?: number;
  tags?: string[];
  source?: QuestionSource;
}

export interface MeaningQuestion extends BaseQuestion {
  type: "meaning";
}

export interface FillBlankQuestion extends BaseQuestion {
  type: "fill_blank";
}

export interface RelationQuestion extends BaseQuestion {
  type: "relation";
  relationType: RelationType;
}

export type Question = MeaningQuestion | FillBlankQuestion | RelationQuestion;

export interface QuestionFile {
  schemaVersion: "1.0";
  datasetVersion: string;
  difficulty: Difficulty;
  questions: Question[];
}

export interface StageMeta {
  stageId: string;
  order: number;
  title: string;
  description: string;
  questionCount: number;
  allowedTypes: QuestionType[];
  bossEnemyId: string;
}

export interface DifficultyMeta {
  label: string;
  defaultTimeLimitMs: number;
  file: string;
  stages: StageMeta[];
}

export interface Manifest {
  schemaVersion: "1.0";
  datasetVersion: string;
  generatedAt: string;
  licenseNotices: string[];
  difficulties: Record<Difficulty, DifficultyMeta>;
}
