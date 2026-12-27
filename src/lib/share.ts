export const SITE_URL = "https://goi-battle.momijyu.dev/";

export interface ShareResultParams {
  difficultyLabel: string;
  stageTitle: string;
  cleared: boolean;
  rank: "S" | "A" | "B" | "C";
  score: number;
  maxCombo: number;
  defeatedCount: number;
  enemyTotal: number;
  lastMistakeWord?: string;
  url?: string;
}

/** 同じステージ・同じ問題順に挑戦できる共有 URL を生成する */
export function buildChallengeUrl(stageId: string, questionIds: readonly string[]): string {
  if (!stageId || stageId.startsWith("__") || questionIds.length === 0) return SITE_URL;
  const params = new URLSearchParams({
    stage: stageId,
    q: questionIds.join(","),
  });
  return `${SITE_URL}?${params.toString()}`;
}

/** URL クエリの挑戦状パラメータを読み取る（不正値は null） */
export function parseChallengeParams(): { stageId: string; questionIds: string[] } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const stageId = (params.get("stage") ?? "").trim();
  const rawQ = (params.get("q") ?? "").trim();
  if (!stageId || stageId.startsWith("__") || !rawQ) return null;
  const questionIds = rawQ
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (questionIds.length === 0 || questionIds.length > 20) return null;
  return { stageId, questionIds };
}

/**
 * X / SNS で短く読めてネタバレしない共有文を生成する。
 * 敗退時は答えを出さず最後につまずいた語だけ出して好奇心を引く。
 */
export function buildShareText(params: ShareResultParams): string {
  const url = params.url ?? SITE_URL;
  const header = `goi-battle「${params.difficultyLabel}／${params.stageTitle}」`;
  if (params.cleared) {
    const scoreText = params.score.toLocaleString();
    return `${header}\nランク${params.rank}（${scoreText}点・最大${params.maxCombo}コンボ）で制覇！\n${url}\n#goibattle`;
  }
  const cause = params.lastMistakeWord ? `（最後のミス：${params.lastMistakeWord}）` : "";
  return `${header}\n${params.defeatedCount}/${params.enemyTotal}体で敗退${cause}\n${url}\n#goibattle`;
}

export function buildXIntentUrl(text: string): string {
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}
