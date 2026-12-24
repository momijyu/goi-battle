import type { StageProgress } from "../lib/storage";
import type { StageMeta } from "../types/question";
import type { BattleOutcome } from "./BattleScreen";

interface ResultScreenProps {
  stage: StageMeta;
  difficultyLabel: string;
  outcome: BattleOutcome;
  progress: StageProgress;
  onRetry: () => void;
  onBackToStages: () => void;
}

export function ResultScreen({
  stage,
  difficultyLabel,
  outcome,
  progress,
  onRetry,
  onBackToStages,
}: ResultScreenProps) {
  return (
    <div className="arcade-arena min-h-dvh w-full flex flex-col items-center justify-center p-4">
      <div className="corridor-wrap" aria-hidden="true">
        <div className="corridor-floor" />
      </div>

      <div className="relative z-10 w-full max-w-xl border border-stone-700 bg-[#100f14]/94 p-6">
        <div className="text-center mb-6">
          <div className="text-[11px] font-bold tracking-[0.22em] text-stone-400 mb-2">
            {difficultyLabel} ／ {stage.title}
          </div>
          <h1
            className={`font-display-jp text-4xl font-black tracking-[0.18em] ${
              outcome.cleared ? "text-[#e6c989]" : "text-red-400"
            }`}
          >
            {outcome.cleared ? "制覇" : "敗退"}
          </h1>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-6 text-center">
          <div className="border-t-2 border-stone-700 bg-black/40 p-3">
            <div className="text-[10px] font-bold tracking-widest text-stone-500">SCORE</div>
            <div className="text-lg font-black text-[#e6c989] tabular-nums mt-0.5">
              {outcome.score.toLocaleString()}
            </div>
            <div className="text-[10px] text-stone-500 tabular-nums">
              最高 {progress.bestScore.toLocaleString()}
            </div>
          </div>
          <div className="border-t-2 border-stone-700 bg-black/40 p-3">
            <div className="text-[10px] font-bold tracking-widest text-stone-500">COMBO</div>
            <div className="text-lg font-black text-[#f4f1ea] tabular-nums mt-0.5">
              {outcome.maxCombo}
            </div>
            <div className="text-[10px] text-stone-500 tabular-nums">
              最高 {progress.bestCombo}
            </div>
          </div>
          <div className="border-t-2 border-stone-700 bg-black/40 p-3">
            <div className="text-[10px] font-bold tracking-widest text-stone-500">CLEAR</div>
            <div className="text-lg font-black text-[#f4f1ea] tabular-nums mt-0.5">
              {outcome.correctCount} / {stage.questionCount}
            </div>
            <div className="text-[10px] text-stone-500 tabular-nums">
              残機 {outcome.livesLeft}
            </div>
          </div>
        </div>

        {outcome.mistakes.length > 0 ? (
          <section className="mb-6">
            <h2 className="text-[11px] font-black tracking-[0.2em] text-red-400 mb-2">
              取りこぼした語彙（{outcome.mistakes.length}）
            </h2>
            <ul className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
              {outcome.mistakes.map(({ question, reason }, i) => {
                const answer = question.choices.find((c) => c.id === question.answerId);
                return (
                  <li
                    key={`${question.id}-${i}`}
                    className="border-l-2 border-red-500/80 bg-black/45 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display-jp font-black text-[#f4f1ea] tracking-wider">
                        {question.targetWord}
                        {question.reading && (
                          <span className="ml-1.5 font-sans text-xs font-normal text-stone-400">
                            （{question.reading}）
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] font-bold text-red-400">
                        {reason === "timeout" ? "時間切れ" : "誤答"}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#e6c989] mt-0.5">{answer?.text}</div>
                    <div className="text-xs text-stone-400 mt-0.5">{question.explanation}</div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <div className="mb-6 border border-[#e6c989]/50 bg-[#2a2316]/40 p-3 text-center text-sm font-bold tracking-wider text-[#e6c989]">
            全問正解・ノーミス制覇
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={onRetry}
            className="flex-1 py-3 font-black tracking-widest bg-[#e6c989] hover:bg-[#f0d8a1] text-stone-950 cursor-pointer"
          >
            もう一度挑む
          </button>
          <button
            type="button"
            onClick={onBackToStages}
            className="flex-1 py-3 font-black tracking-widest border border-stone-600 hover:border-stone-300 text-stone-200 cursor-pointer"
          >
            ステージ選択
          </button>
        </div>
      </div>
    </div>
  );
}
