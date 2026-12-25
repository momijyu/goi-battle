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
}

/**
 * X / SNS で短く読めてネタバレしない共有文を生成する。
 * 敗退時は答えを出さず最後につまずいた語だけ出して好奇心を引く。
 */
export function buildShareText(params: ShareResultParams): string {
  const header = `goi-battle「${params.difficultyLabel}／${params.stageTitle}」`;
  if (params.cleared) {
    const scoreText = params.score.toLocaleString();
    return `${header}\nランク${params.rank}（${scoreText}点・最大${params.maxCombo}コンボ）で制覇！\n${SITE_URL}\n#goibattle`;
  }
  const cause = params.lastMistakeWord ? `「${params.lastMistakeWord}」にやられた` : "惜しくも敗退…";
  return `${header}\n${params.defeatedCount}/${params.enemyTotal}体で敗退…${cause}\n${SITE_URL}\n#goibattle`;
}

export function buildXIntentUrl(text: string): string {
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}
