import { useEffect, useState } from "react";
import { BattleScreen, type BattleOutcome } from "./components/BattleScreen";
import { ResultScreen } from "./components/ResultScreen";
import {
  buildStageSession,
  loadManifest,
  loadQuestionsForDifficulty,
} from "./lib/questions";
import {
  loadStageProgress,
  loadWrongWords,
  saveStageResult,
  type StageProgress,
} from "./lib/storage";
import type { Difficulty, Manifest, Question, StageMeta } from "./types/question";

type Screen =
  | { kind: "home" }
  | { kind: "stages"; difficulty: Difficulty }
  | { kind: "battle"; difficulty: Difficulty; stage: StageMeta; questions: Question[] }
  | {
      kind: "result";
      difficulty: Difficulty;
      stage: StageMeta;
      outcome: BattleOutcome;
      progress: StageProgress;
    };

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingStageId, setLoadingStageId] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, StageProgress>>(() =>
    loadStageProgress(),
  );
  const [wrongCount, setWrongCount] = useState<number>(() => Object.keys(loadWrongWords()).length);
  const [showLicense, setShowLicense] = useState(false);
  const [screen, setScreen] = useState<Screen>({ kind: "home" });

  useEffect(() => {
    loadManifest()
      .then(setManifest)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "データの読み込みに失敗しました");
      });
  }, []);

  const refreshLocalMeta = () => {
    setProgressMap(loadStageProgress());
    setWrongCount(Object.keys(loadWrongWords()).length);
  };

  const startStage = async (difficulty: Difficulty, stage: StageMeta) => {
    if (!manifest) return;
    setError(null);
    setLoadingStageId(stage.stageId);
    try {
      const qFile = await loadQuestionsForDifficulty(manifest, difficulty);
      const session = buildStageSession(qFile.questions, stage);
      if (session.length === 0) {
        throw new Error(`ステージ ${stage.stageId} の問題が見つかりません`);
      }
      setScreen({ kind: "battle", difficulty, stage, questions: session });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "問題データの読み込みに失敗しました");
    } finally {
      setLoadingStageId(null);
    }
  };

  if (screen.kind === "battle" && manifest) {
    const diffMeta = manifest.difficulties[screen.difficulty];
    return (
      <BattleScreen
        difficultyLabel={diffMeta.label}
        defaultTimeLimitMs={diffMeta.defaultTimeLimitMs}
        questions={screen.questions}
        onExit={() => {
          refreshLocalMeta();
          setScreen({ kind: "stages", difficulty: screen.difficulty });
        }}
        onFinish={(outcome) => {
          const progress = saveStageResult(
            screen.stage.stageId,
            outcome.cleared,
            outcome.score,
            outcome.maxCombo,
          );
          refreshLocalMeta();
          setScreen({
            kind: "result",
            difficulty: screen.difficulty,
            stage: screen.stage,
            outcome,
            progress,
          });
        }}
      />
    );
  }

  if (screen.kind === "result" && manifest) {
    const diffMeta = manifest.difficulties[screen.difficulty];
    return (
      <ResultScreen
        stage={screen.stage}
        difficultyLabel={diffMeta.label}
        outcome={screen.outcome}
        progress={screen.progress}
        onRetry={() => void startStage(screen.difficulty, screen.stage)}
        onBackToStages={() => setScreen({ kind: "stages", difficulty: screen.difficulty })}
      />
    );
  }

  return (
    <div className="arcade-arena min-h-dvh w-full flex flex-col justify-between p-4">
      <div className="corridor-wrap" aria-hidden="true">
        <div className="corridor-floor" />
      </div>
      <div className="horizon-glow" aria-hidden="true" />

      <div className="relative z-10 flex-1 w-full max-w-xl mx-auto flex flex-col items-center justify-center">
        {screen.kind === "home" && (
          <div className="w-full text-center">
            <h1 className="font-display-jp text-5xl sm:text-7xl font-black tracking-[0.14em] text-[#f7f3ea] drop-shadow-[0_8px_24px_rgba(0,0,0,0.9)] mb-2">
              語彙<span className="text-[#e6c989]">決戦</span>
            </h1>
            <div className="text-[11px] font-bold tracking-[0.35em] text-stone-400 uppercase mb-10">
              GOI-BATTLE
            </div>

            {error && (
              <div className="mb-4 border border-red-500 bg-red-950/70 p-3 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              {(["normal", "hard"] as Difficulty[]).map((diff) => {
                const meta = manifest?.difficulties[diff];
                const isHard = diff === "hard";
                return (
                  <button
                    key={diff}
                    type="button"
                    disabled={!manifest}
                    onClick={() => setScreen({ kind: "stages", difficulty: diff })}
                    className={`p-5 border-l-4 border-y border-r text-left transition-colors cursor-pointer active:scale-[0.99] disabled:opacity-50 ${
                      isHard
                        ? "border-red-500 border-y-stone-800 border-r-stone-800 bg-[#180d10]/90 hover:bg-[#241014]"
                        : "border-[#e6c989] border-y-stone-800 border-r-stone-800 bg-[#121116]/90 hover:bg-[#1e1b22]"
                    }`}
                  >
                    <div
                      className={`text-[10px] font-black tracking-[0.28em] mb-1 ${
                        isHard ? "text-red-400" : "text-[#e6c989]"
                      }`}
                    >
                      {isHard ? "HARD" : "NORMAL"}
                    </div>
                    <div className="font-display-jp text-3xl font-black tracking-widest text-[#f7f3ea] mb-1">
                      {meta?.label ?? (isHard ? "難しい" : "普通")}
                    </div>
                    <div className="text-xs text-stone-400">
                      {isHard ? "評論文・硬質語彙" : "日常・ニュース・仕事"}
                    </div>
                  </button>
                );
              })}
            </div>

            {wrongCount > 0 && (
              <div className="text-xs text-stone-500">
                記録済み誤答: <span className="font-bold text-stone-300">{wrongCount}語</span>
              </div>
            )}
          </div>
        )}

        {screen.kind === "stages" && manifest && (
          <div className="w-full">
            <div className="flex items-center justify-between mb-5">
              <button
                type="button"
                onClick={() => setScreen({ kind: "home" })}
                className="text-xs font-bold tracking-wider text-stone-400 hover:text-stone-100 cursor-pointer"
              >
                ← 戻る
              </button>
              <span
                className={`font-display-jp text-lg font-black tracking-[0.2em] ${
                  screen.difficulty === "normal" ? "text-[#e6c989]" : "text-red-400"
                }`}
              >
                {manifest.difficulties[screen.difficulty].label}
              </span>
            </div>

            {error && (
              <div className="mb-4 border border-red-500 bg-red-950/70 p-3 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {manifest.difficulties[screen.difficulty].stages.map((stage) => {
                const prog = progressMap[stage.stageId];
                const isLoading = loadingStageId === stage.stageId;
                const isHard = screen.difficulty === "hard";
                return (
                  <button
                    key={stage.stageId}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void startStage(screen.difficulty, stage)}
                    className={`w-full p-5 border-l-4 border-y border-r bg-[#121116]/92 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                      isHard
                        ? "border-red-500 border-y-stone-800 border-r-stone-800 hover:bg-[#1f1014]"
                        : "border-[#e6c989] border-y-stone-800 border-r-stone-800 hover:bg-[#1d1b22]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[11px] font-black tracking-[0.24em] text-stone-400">
                        第 {stage.order} 幕
                      </span>
                      {prog?.cleared && (
                        <span className="px-2 py-0.5 text-[10px] font-black tracking-widest border border-[#e6c989]/70 text-[#e6c989]">
                          制覇済
                        </span>
                      )}
                    </div>
                    <div className="font-display-jp text-2xl font-black tracking-wider text-[#f7f3ea] mb-1">
                      {stage.title}
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-stone-400">
                      <span>{stage.questionCount}問 ／ ライフ3</span>
                      {prog ? (
                        <span className="text-[#e6c989] tabular-nums">
                          最高 {prog.bestScore.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-stone-200">
                          {isLoading ? "読込中..." : "出陣 →"}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <footer className="relative z-10 w-full max-w-xl mx-auto pt-4 flex items-center justify-between text-[11px] text-stone-600">
        <span>v{manifest?.datasetVersion ?? "-"}</span>
        <button
          type="button"
          onClick={() => setShowLicense(true)}
          className="hover:text-stone-400 underline cursor-pointer"
        >
          クレジット
        </button>
      </footer>

      {showLicense && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setShowLicense(false)}
        >
          <div
            className="w-full max-w-md border border-stone-700 bg-[#121116] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display-jp text-base font-black tracking-widest text-[#f4f1ea] mb-3">
              クレジット / ライセンス
            </h2>
            <ul className="space-y-2 text-xs text-stone-300 mb-4 list-disc pl-4">
              {(manifest?.licenseNotices ?? []).map((notice, i) => (
                <li key={i}>{notice}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setShowLicense(false)}
              className="w-full py-2 text-sm font-black bg-stone-800 hover:bg-stone-700 text-stone-100 cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
