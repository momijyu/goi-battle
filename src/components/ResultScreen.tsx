import { useEffect, useState } from "react";
import { setBgmMood } from "../lib/bgm";
import { buildShareText, buildXIntentUrl } from "../lib/share";
import { playResultFanfare, playStampLand, playTap } from "../lib/sound";
import type { StageProgress } from "../lib/storage";
import type { StageMeta } from "../types/question";
import { AttackBurstCanvas } from "./AttackBurstCanvas";
import { MAX_LIVES, type BattleOutcome } from "./BattleScreen";

interface ResultScreenProps {
  stage: StageMeta;
  difficultyLabel: string;
  outcome: BattleOutcome;
  progress: StageProgress;
  isNewBestScore: boolean;
  isNewBestCombo: boolean;
  onRetry: () => void;
  onBackToStages: () => void;
  retryLabel?: string;
  backLabel?: string;
  hideRetry?: boolean;
  hideBestMeta?: boolean;
}

type ClearRank = "S" | "A" | "B" | "C";

function computeRank(outcome: BattleOutcome): ClearRank {
  if (!outcome.cleared) return "C";
  const accuracy = outcome.correctCount / Math.max(1, outcome.correctCount + outcome.mistakes.length);
  if (outcome.livesLeft >= MAX_LIVES || accuracy >= 1) return "S";
  if (outcome.livesLeft >= 2 || accuracy >= 0.8) return "A";
  return "B";
}

const RANK_STYLES: Record<
  ClearRank,
  { text: string; ring: string; innerRing: string; stampBg: string; shadow: string; badge: string; label: string }
> = {
  S: {
    text: "text-yellow-300",
    ring: "border-yellow-300",
    innerRing: "border-yellow-300/60",
    stampBg: "bg-yellow-950/60",
    shadow: "0 0 24px rgba(253,224,71,0.55)",
    badge: "border-yellow-300 bg-yellow-950/70 text-yellow-200",
    label: "完璧制覇",
  },
  A: {
    text: "text-sky-300",
    ring: "border-sky-300",
    innerRing: "border-sky-300/60",
    stampBg: "bg-sky-950/60",
    shadow: "0 0 22px rgba(56,189,248,0.5)",
    badge: "border-sky-400 bg-sky-950/70 text-sky-200",
    label: "好成績",
  },
  B: {
    text: "text-emerald-300",
    ring: "border-emerald-300",
    innerRing: "border-emerald-300/60",
    stampBg: "bg-emerald-950/60",
    shadow: "0 0 18px rgba(52,211,153,0.45)",
    badge: "border-emerald-400 bg-emerald-950/70 text-emerald-200",
    label: "制覇達成",
  },
  C: {
    text: "text-rose-400",
    ring: "border-rose-400",
    innerRing: "border-rose-400/60",
    stampBg: "bg-rose-950/60",
    shadow: "0 0 18px rgba(244,63,94,0.45)",
    badge: "border-rose-500 bg-rose-950/70 text-rose-200",
    label: "再挑戦で突破",
  },
};

export function ResultScreen({
  stage,
  difficultyLabel,
  outcome,
  progress,
  isNewBestScore,
  isNewBestCombo,
  onRetry,
  onBackToStages,
  retryLabel = "もう一度挑戦",
  backLabel = "ステージ選択",
  hideRetry = false,
  hideBestMeta = false,
}: ResultScreenProps) {
  const rank = computeRank(outcome);
  const rankStyle = RANK_STYLES[rank];
  const [burstKey, setBurstKey] = useState(0);
  const [copied, setCopied] = useState(false);

  const lastMistakeWord = outcome.mistakes[outcome.mistakes.length - 1]?.question.targetWord;
  const shareText = buildShareText({
    difficultyLabel,
    stageTitle: stage.title,
    cleared: outcome.cleared,
    rank,
    score: outcome.score,
    maxCombo: outcome.maxCombo,
    defeatedCount: outcome.defeatedCount,
    enemyTotal: outcome.enemyTotal,
    lastMistakeWord,
  });

  const handleCopyShare = async () => {
    playTap();
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // クリップボード非対応環境では何もしない
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      playStampLand();
      playResultFanfare(rank);
      if (outcome.cleared) {
        setBurstKey(1);
      }
    }, 230);
    // ファンファーレが鳴り終わるタイミングで結果専用 BGM（勝利 / 敗北）を開始
    const bgmTimer = window.setTimeout(
      () => {
        setBgmMood(outcome.cleared ? "victory" : "defeat");
      },
      outcome.cleared ? 1050 : 1020,
    );
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(bgmTimer);
    };
  }, [outcome.cleared, rank]);

  return (
    <div className="battle-stage-bg min-h-dvh w-full flex flex-col items-center justify-center p-4">
      <div className="perspective-floor-wrap" aria-hidden="true">
        <div className="perspective-floor" />
      </div>

      <div className="relative z-10 w-full max-w-xl border-2 border-slate-600 bg-slate-950/92 rounded-[3px] p-5 sm:p-6 animate-stamp-thud">
        {outcome.cleared && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <AttackBurstCanvas
              burstKey={burstKey}
              wave={rank === "S" ? "boss" : "meaning"}
              critical={rank === "S"}
              isBoss={rank === "S"}
            />
          </div>
        )}

        <div className="relative z-10 text-center mb-5">
          <div className="text-xs font-bold tracking-wider text-sky-300 mb-2">
            {difficultyLabel} / {stage.title}
          </div>

          <div className="flex items-center justify-start gap-5 pl-3 sm:pl-12 mb-3">
            {/* 丸い評価印（ハンコが上から降ってきて着地＋衝撃リング） */}
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center">
              <span
                className={`pointer-events-none absolute inset-0 rounded-full border-4 ${rankStyle.ring} animate-stamp-ring`}
                aria-hidden="true"
              />
              <div
                className={`relative w-full h-full rounded-full border-[5px] ${rankStyle.ring} ${rankStyle.stampBg} flex items-center justify-center animate-rank-stamp`}
                style={{ boxShadow: rankStyle.shadow }}
                aria-label={`ランク ${rank}`}
              >
                <div
                  className={`absolute inset-1.5 rounded-full border-2 border-dashed ${rankStyle.innerRing}`}
                  aria-hidden="true"
                />
                <span className={`text-5xl sm:text-6xl font-black leading-none ${rankStyle.text}`}>
                  {rank}
                </span>
              </div>
            </div>

            <div className="text-left">
              <div
                className={`text-2xl sm:text-3xl font-black tracking-wide ${
                  outcome.cleared ? "text-white" : "text-rose-400"
                }`}
              >
                {outcome.cleared ? "ステージ制覇" : "敗退"}
              </div>
              <span
                className={`inline-block mt-1.5 px-2.5 py-0.5 text-[11px] font-black border rounded-[2px] ${rankStyle.badge}`}
              >
                {rankStyle.label}
              </span>
            </div>
          </div>

          {(isNewBestScore || isNewBestCombo) && (
            <div className="flex items-center justify-center gap-2 mt-2">
              {isNewBestScore && (
                <span className="px-2 py-0.5 text-[10px] font-black bg-amber-500/25 border border-amber-300 text-amber-200 rounded-[2px]">
                  最高スコア更新
                </span>
              )}
              {isNewBestCombo && (
                <span className="px-2 py-0.5 text-[10px] font-black bg-sky-500/25 border border-sky-300 text-sky-200 rounded-[2px]">
                  最大コンボ更新
                </span>
              )}
            </div>
          )}
        </div>

        <div className="relative z-10 grid grid-cols-3 gap-2.5 mb-5 text-center">
          <div className="border border-slate-700 bg-slate-900/90 p-3 rounded-[3px]">
            <div className="text-[10px] font-bold text-slate-400">スコア</div>
            <div className="text-lg font-black text-amber-300 tabular-nums">
              {outcome.score.toLocaleString()}
            </div>
            {!hideBestMeta && (
              <div className="text-[10px] text-slate-400 tabular-nums">
                最高 {progress.bestScore.toLocaleString()}
              </div>
            )}
          </div>
          <div className="border border-slate-700 bg-slate-900/90 p-3 rounded-[3px]">
            <div className="text-[10px] font-bold text-slate-400">最大コンボ</div>
            <div className="text-lg font-black text-cyan-300 tabular-nums">{outcome.maxCombo}</div>
            {!hideBestMeta && (
              <div className="text-[10px] text-slate-400 tabular-nums">
                最高 {progress.bestCombo}
              </div>
            )}
          </div>
          <div className="border border-slate-700 bg-slate-900/90 p-3 rounded-[3px]">
            <div className="text-[10px] font-bold text-slate-400">討伐数</div>
            <div className="text-lg font-black text-white tabular-nums">
              {outcome.defeatedCount} / {outcome.enemyTotal}
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              残ライフ {outcome.livesLeft}
            </div>
          </div>
        </div>

        {outcome.mistakes.length > 0 && (
          <section className="relative z-10 mb-5">
            <h2 className="text-xs font-black tracking-wider text-rose-300 mb-2">
              間違えた語彙（{outcome.mistakes.length}語）
            </h2>
            <ul className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
              {outcome.mistakes.map(({ question, reason }, i) => {
                const answer = question.choices.find((c) => c.id === question.answerId);
                return (
                  <li
                    key={`${question.id}-${i}`}
                    className="border border-slate-700 bg-slate-900/80 p-2.5 rounded-[3px] text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-white">
                        {question.targetWord}
                        {question.reading && (
                          <span className="ml-1 text-xs font-normal text-slate-400">
                            （{question.reading}）
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] font-bold text-rose-400">
                        {reason === "timeout" ? "時間切れ" : "誤答"}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-emerald-300 mt-0.5">
                      正解：{answer?.text}
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5">{question.explanation}</div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <div className="relative z-10 flex flex-col sm:flex-row gap-3">
          {!hideRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="game-btn-primary flex-1 py-3 font-black cursor-pointer"
            >
              {retryLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onBackToStages}
            className={`${hideRetry ? "game-btn-primary" : "game-btn-ghost"} flex-1 py-3 font-black cursor-pointer`}
          >
            {backLabel}
          </button>
        </div>

        <div className="relative z-10 mt-3 flex items-center justify-center gap-3 text-xs font-bold">
          <a
            href={buildXIntentUrl(shareText)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => playTap()}
            className="px-3 py-1.5 border border-slate-600 bg-slate-900/90 hover:border-sky-400 hover:text-sky-200 text-slate-200 rounded-[3px] transition-colors cursor-pointer whitespace-nowrap"
          >
            Xで共有
          </a>
          <button
            type="button"
            onClick={() => void handleCopyShare()}
            className="px-3 py-1.5 border border-slate-600 bg-slate-900/90 hover:border-emerald-400 hover:text-emerald-200 text-slate-200 rounded-[3px] transition-colors cursor-pointer whitespace-nowrap"
          >
            {copied ? "コピーしました" : "結果をコピー"}
          </button>
        </div>
      </div>
    </div>
  );
}
