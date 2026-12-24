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
    <div className="battle-stage-bg min-h-dvh w-full flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-xl border-2 border-slate-600 bg-slate-950/92 rounded-md p-5 sm:p-6">
        <div className="text-center mb-5">
          <div className="text-xs font-bold tracking-widest text-sky-300 uppercase mb-1">
            {difficultyLabel} / {stage.title}
          </div>
          <h1
            className={`text-3xl font-black tracking-wide ${
              outcome.cleared ? "text-emerald-300" : "text-rose-400"
            }`}
          >
            {outcome.cleared ? "STAGE CLEAR!" : "DEFEATED..."}
          </h1>
        </div>

        <div className="grid grid-cols-3 gap-2.5 mb-5 text-center">
          <div className="border border-slate-700 bg-slate-900/90 p-3 rounded">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Score</div>
            <div className="text-lg font-black text-amber-300 tabular-nums">
              {outcome.score.toLocaleString()}
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              BEST {progress.bestScore.toLocaleString()}
            </div>
          </div>
          <div className="border border-slate-700 bg-slate-900/90 p-3 rounded">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Max Combo</div>
            <div className="text-lg font-black text-cyan-300 tabular-nums">{outcome.maxCombo}</div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              BEST {progress.bestCombo}
            </div>
          </div>
          <div className="border border-slate-700 bg-slate-900/90 p-3 rounded">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Correct</div>
            <div className="text-lg font-black text-white tabular-nums">
              {outcome.correctCount} / {stage.questionCount}
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              LIFE {outcome.livesLeft}
            </div>
          </div>
        </div>

        {outcome.mistakes.length > 0 ? (
          <section className="mb-5">
            <h2 className="text-xs font-black tracking-wider text-rose-300 uppercase mb-2">
              間違えた語彙（{outcome.mistakes.length}語）
            </h2>
            <ul className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
              {outcome.mistakes.map(({ question, reason }, i) => {
                const answer = question.choices.find((c) => c.id === question.answerId);
                return (
                  <li
                    key={`${question.id}-${i}`}
                    className="border border-slate-700 bg-slate-900/80 p-2.5 rounded text-sm"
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
                      正解: {answer?.text}
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5">{question.explanation}</div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <div className="mb-5 border border-emerald-500/40 bg-emerald-950/30 p-3 rounded text-center text-sm font-bold text-emerald-200">
            ノーミス制覇！完璧です。
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            className="flex-1 py-3 font-black bg-sky-500 hover:bg-sky-400 text-slate-950 rounded cursor-pointer"
          >
            もう一度挑戦
          </button>
          <button
            type="button"
            onClick={onBackToStages}
            className="flex-1 py-3 font-black border-2 border-slate-500 hover:border-slate-300 text-slate-100 rounded cursor-pointer"
          >
            ステージ選択へ
          </button>
        </div>
      </div>
    </div>
  );
}
