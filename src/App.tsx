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
        stage={screen.stage}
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
    <div className="battle-stage-bg min-h-dvh w-full flex flex-col justify-between p-4">
      <div className="perspective-floor-wrap" aria-hidden="true">
        <div className="perspective-floor" />
      </div>

      <div className="relative z-10 flex-1 w-full max-w-xl mx-auto flex flex-col items-center justify-center">
        {screen.kind === "home" && (
          <div className="w-full text-center">
            <div className="inline-block px-2.5 py-0.5 mb-3 text-[11px] font-black tracking-[0.2em] border border-sky-400/60 bg-sky-500/10 text-sky-300 rounded">
              4-CHOICE VOCABULARY BATTLE
            </div>
            <h1 className="text-5xl sm:text-6xl font-black tracking-tight text-white drop-shadow-[0_6px_18px_rgba(56,189,248,0.45)] mb-3">
              goi-battle
            </h1>
            <p className="text-sm text-slate-300 mb-8">
              10問連続撃破のテンポ系・4択語彙バトル（PCは1〜4キー対応）
            </p>

            {error && (
              <div className="mb-4 border border-rose-500 bg-rose-950/70 p-3 text-xs text-rose-200 rounded">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              {(["normal", "hard"] as Difficulty[]).map((diff) => {
                const meta = manifest?.difficulties[diff];
                return (
                  <button
                    key={diff}
                    type="button"
                    disabled={!manifest}
                    onClick={() => setScreen({ kind: "stages", difficulty: diff })}
                    className={`group p-5 border-2 rounded-md text-left transition-transform active:scale-[0.99] cursor-pointer disabled:opacity-50 ${
                      diff === "normal"
                        ? "border-sky-400 bg-slate-950/90 hover:bg-sky-950/70"
                        : "border-rose-400 bg-slate-950/90 hover:bg-rose-950/70"
                    }`}
                  >
                    <div
                      className={`text-xs font-black tracking-widest uppercase mb-1 ${
                        diff === "normal" ? "text-sky-300" : "text-rose-300"
                      }`}
                    >
                      {diff === "normal" ? "NORMAL" : "HARD"}
                    </div>
                    <div className="text-2xl font-black text-white mb-1">
                      {meta?.label ?? (diff === "normal" ? "普通" : "難しい")}
                    </div>
                    <div className="text-xs text-slate-300">
                      {diff === "normal"
                        ? "日常・ビジネス語彙（目安 8〜11秒）"
                        : "評論文・硬質語彙（目安 10〜13秒）"}
                    </div>
                  </button>
                );
              })}
            </div>

            {wrongCount > 0 && (
              <div className="text-xs text-slate-400">
                復習用に記録された語彙: <span className="font-bold text-rose-300">{wrongCount}語</span>
                （フェーズ2で弱点攻略ステージに追加予定）
              </div>
            )}
          </div>
        )}

        {screen.kind === "stages" && manifest && (
          <div className="w-full">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={() => setScreen({ kind: "home" })}
                className="px-3 py-1.5 text-xs font-bold border border-slate-600 bg-slate-900/80 text-slate-200 hover:border-slate-400 rounded cursor-pointer"
              >
                ← 難易度へ戻る
              </button>
              <span
                className={`text-sm font-black tracking-wider ${
                  screen.difficulty === "normal" ? "text-sky-300" : "text-rose-300"
                }`}
              >
                {manifest.difficulties[screen.difficulty].label}
              </span>
            </div>

            {error && (
              <div className="mb-4 border border-rose-500 bg-rose-950/70 p-3 text-xs text-rose-200 rounded">
                {error}
              </div>
            )}

            <div className="flex flex-col gap-3">
              {manifest.difficulties[screen.difficulty].stages.map((stage) => {
                const prog = progressMap[stage.stageId];
                const isLoading = loadingStageId === stage.stageId;
                return (
                  <button
                    key={stage.stageId}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void startStage(screen.difficulty, stage)}
                    className="w-full p-4 border-2 border-slate-600 hover:border-sky-400 bg-slate-950/90 rounded-md text-left transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-black text-sky-300 uppercase tracking-wider">
                        STAGE {stage.order}
                      </span>
                      {prog?.cleared && (
                        <span className="px-2 py-0.5 text-[10px] font-black bg-emerald-500/20 border border-emerald-400 text-emerald-300 rounded">
                          CLEAR
                        </span>
                      )}
                    </div>
                    <div className="text-xl font-black text-white mb-1">{stage.title}</div>
                    <div className="text-xs text-slate-300 mb-2">{stage.description}</div>
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                      <span>{stage.questionCount}問（通常9 + ボス1） / ライフ3</span>
                      {prog ? (
                        <span className="text-amber-300 tabular-nums">
                          BEST {prog.bestScore.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-sky-300">
                          {isLoading ? "読込中..." : "START →"}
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

      <footer className="relative z-10 w-full max-w-xl mx-auto pt-4 flex items-center justify-between text-[11px] text-slate-500">
        <span>Dataset v{manifest?.datasetVersion ?? "-"}</span>
        <button
          type="button"
          onClick={() => setShowLicense(true)}
          className="hover:text-slate-300 underline cursor-pointer"
        >
          クレジット / ライセンス
        </button>
      </footer>

      {showLicense && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setShowLicense(false)}
        >
          <div
            className="w-full max-w-md border-2 border-slate-600 bg-slate-900 p-5 rounded-md"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-black text-white mb-3">クレジット / ライセンス</h2>
            <ul className="space-y-2 text-xs text-slate-300 mb-4 list-disc pl-4">
              {(manifest?.licenseNotices ?? []).map((notice, i) => (
                <li key={i}>{notice}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setShowLicense(false)}
              className="w-full py-2 text-sm font-black bg-slate-700 hover:bg-slate-600 text-white rounded cursor-pointer"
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
