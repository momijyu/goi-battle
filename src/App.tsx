import { useEffect, useRef, useState } from "react";
import { BattleScreen, type BattleOutcome } from "./components/BattleScreen";
import { GameLogo } from "./components/GameLogo";
import { ResultScreen } from "./components/ResultScreen";
import { ReviewModal } from "./components/ReviewModal";
import {
  buildStageSession,
  getQuestionWaveKey,
  loadManifest,
  loadQuestionsForDifficulty,
  shuffleArray,
} from "./lib/questions";
import { parseChallengeParams } from "./lib/share";
import {
  isBgmEnabled,
  resumeBgmAfterGesture,
  setBgmEnabled,
  setBgmMood,
} from "./lib/bgm";
import {
  isSoundEnabled,
  onSoundEnabledChange,
  playTap,
  setSoundEnabled,
  unlockAudio,
} from "./lib/sound";
import {
  loadPlayMode,
  loadRecentQuestionIds,
  loadStageProgress,
  loadWrongWords,
  recordRecentQuestionIds,
  removeMistake,
  savePlayMode,
  saveStageResult,
  type PlayMode,
  type StageProgress,
} from "./lib/storage";
import type { Difficulty, Manifest, Question, StageMeta } from "./types/question";

type Screen =
  | { kind: "home" }
  | { kind: "stages"; difficulty: Difficulty }
  | {
      kind: "battle";
      difficulty: Difficulty;
      stage: StageMeta;
      questions: Question[];
      stagePool: Question[];
      isReview?: boolean;
    }
  | {
      kind: "result";
      difficulty: Difficulty;
      stage: StageMeta;
      outcome: BattleOutcome;
      progress: StageProgress;
      isNewBestScore: boolean;
      isNewBestCombo: boolean;
      isReview?: boolean;
    };

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingStageId, setLoadingStageId] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, StageProgress>>(() =>
    loadStageProgress(),
  );
  const [wrongCount, setWrongCount] = useState<number>(() => Object.keys(loadWrongWords()).length);
  const [showReview, setShowReview] = useState(false);
  const [showLicense, setShowLicense] = useState(false);
  const [challengeInfo, setChallengeInfo] = useState<{
    difficulty: Difficulty;
    stage: StageMeta;
    questionIds: string[];
  } | null>(null);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [bgmOn, setBgmOn] = useState(() => isBgmEnabled());
  const [playMode, setPlayMode] = useState<PlayMode>(() => loadPlayMode());
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const startRequestIdRef = useRef(0);
  const licenseDialogRef = useRef<HTMLDivElement | null>(null);
  const licenseTriggerRef = useRef<HTMLButtonElement | null>(null);

  // 戦闘画面などで変更した音設定をフッター表示にもリアルタイム同期
  useEffect(() => onSoundEnabledChange(setSoundOn), []);

  // クレジットダイアログ：Esc で閉じ、Tab フォーカスをダイアログ内に留める
  useEffect(() => {
    if (!showLicense) return;
    const dialog = licenseDialogRef.current;
    if (!dialog) return;

    const getFocusable = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    getFocusable()[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShowLicense(false);
        return;
      }
      if (e.key === "Tab") {
        const items = getFocusable();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      licenseTriggerRef.current?.focus();
    };
  }, [showLicense]);

  const selectPlayMode = (next: PlayMode) => {
    if (next === playMode) return;
    unlockAudio();
    playTap();
    setPlayMode(next);
    savePlayMode(next);
  };

  const filterStagesByMode = (stages: readonly StageMeta[]): StageMeta[] =>
    playMode === "fill_blank"
      ? stages.filter((s) => s.allowedTypes.includes("fill_blank"))
      : stages.filter((s) => !s.allowedTypes.every((t) => t === "fill_blank"));

  const renderModeTabs = (compact = false) => {
    const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const next: PlayMode = playMode === "vocab" ? "fill_blank" : "vocab";
      selectPlayMode(next);
      const list = e.currentTarget.parentElement;
      const targetBtn = list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[
        next === "vocab" ? 0 : 1
      ];
      targetBtn?.focus();
    };
    return (
      <div
        role="tablist"
        aria-label="出題モード"
        className={`grid grid-cols-2 gap-1.5 p-1 rounded-[4px] border-2 border-slate-700 bg-slate-950/85 ${
          compact ? "mb-4" : "mb-5"
        }`}
      >
        <button
          type="button"
          role="tab"
          aria-selected={playMode === "vocab"}
          tabIndex={playMode === "vocab" ? 0 : -1}
          onKeyDown={onTabKeyDown}
          onClick={() => selectPlayMode("vocab")}
          className={`py-2 px-2 text-xs sm:text-sm font-black rounded-[3px] border transition-colors cursor-pointer whitespace-nowrap ${
            playMode === "vocab"
              ? "border-sky-400 bg-sky-950/90 text-sky-100 shadow-[inset_0_-2px_0_rgba(56,189,248,0.65)]"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          意味・類義・対義
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={playMode === "fill_blank"}
          tabIndex={playMode === "fill_blank" ? 0 : -1}
          onKeyDown={onTabKeyDown}
          onClick={() => selectPlayMode("fill_blank")}
          className={`py-2 px-2 text-xs sm:text-sm font-black rounded-[3px] border transition-colors cursor-pointer whitespace-nowrap ${
            playMode === "fill_blank"
              ? "border-emerald-400 bg-emerald-950/90 text-emerald-100 shadow-[inset_0_-2px_0_rgba(52,211,153,0.65)]"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          文脈穴埋め
        </button>
      </div>
    );
  };

  // ブラウザの「戻る」でサイト外へ離脱せずステージ選択／ホームへ戻れるようにする
  useEffect(() => {
    window.history.replaceState({ kind: "home" }, "");
    const onPopState = (e: PopStateEvent) => {
      cancelPendingStart();
      setShowLicense(false);
      setShowReview(false);
      const state = e.state as { kind?: string; difficulty?: Difficulty } | null;
      refreshLocalMeta();
      if (state?.kind === "stages" && state.difficulty) {
        setScreen({ kind: "stages", difficulty: state.difficulty });
      } else {
        setScreen({ kind: "home" });
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigateToStages = (difficulty: Difficulty) => {
    window.history.pushState({ kind: "stages", difficulty }, "");
    setScreen({ kind: "stages", difficulty });
  };

  const navigateToHome = () => {
    cancelPendingStart();
    if (window.history.state?.kind === "stages") {
      window.history.back();
      return;
    }
    window.history.replaceState({ kind: "home" }, "");
    setScreen({ kind: "home" });
  };

  // 画面に応じた BGM 切り替え（バトル中は BattleScreen、結果画面は ResultScreen 側で制御）
  useEffect(() => {
    if (screen.kind === "home" || screen.kind === "stages") {
      setBgmMood("title");
    } else if (screen.kind === "result") {
      // 結果画面のファンファーレを邪魔しないよう一度止めてから victory/defeat へ繋ぐ
      setBgmMood("off");
    }
  }, [screen]);

  // 初回のユーザー操作で AudioContext と BGM を自動解除・開始
  useEffect(() => {
    const onFirstGesture = () => {
      unlockAudio();
      resumeBgmAfterGesture();
    };
    window.addEventListener("pointerdown", onFirstGesture, { once: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, []);

  useEffect(() => {
    loadManifest()
      .then((m) => {
        setManifest(m);
        const parsed = parseChallengeParams();
        if (!parsed) return;
        for (const diff of ["normal", "hard", "extreme"] as Difficulty[]) {
          const found = m.difficulties[diff].stages.find((s) => s.stageId === parsed.stageId);
          if (found) {
            setChallengeInfo({ difficulty: diff, stage: found, questionIds: parsed.questionIds });
            break;
          }
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "データの読み込みに失敗しました");
      });
  }, []);

  const clearChallengeUrl = () => {
    setChallengeInfo(null);
    if (window.location.search) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  };

  const startChallenge = async () => {
    if (!manifest || !challengeInfo) return;
    const reqId = ++startRequestIdRef.current;
    unlockAudio();
    playTap();
    setError(null);
    setLoadingStageId(challengeInfo.stage.stageId);
    try {
      const qFile = await loadQuestionsForDifficulty(manifest, challengeInfo.difficulty);
      if (startRequestIdRef.current !== reqId) return;
      const byId = new Map(qFile.questions.map((q) => [q.id, q]));
      const session = challengeInfo.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q))
        .map((q) => ({
          ...q,
          choices: shuffleArray(q.choices) as Question["choices"],
        }));
      if (session.length === 0) {
        throw new Error("共有された問題が見つかりませんでした");
      }
      const stagePool = qFile.questions.filter((q) => q.stageId === challengeInfo.stage.stageId);
      const { difficulty, stage } = challengeInfo;
      clearChallengeUrl();
      setScreen({ kind: "battle", difficulty, stage, questions: session, stagePool });
    } catch (err: unknown) {
      if (startRequestIdRef.current !== reqId) return;
      setError(err instanceof Error ? err.message : "挑戦状の読み込みに失敗しました");
    } finally {
      if (startRequestIdRef.current === reqId) {
        setLoadingStageId(null);
      }
    }
  };

  const refreshLocalMeta = () => {
    setProgressMap(loadStageProgress());
    setWrongCount(Object.keys(loadWrongWords()).length);
  };

  const cancelPendingStart = () => {
    startRequestIdRef.current += 1;
    setLoadingStageId(null);
  };

  const startStage = async (difficulty: Difficulty, stage: StageMeta) => {
    if (!manifest) return;
    const reqId = ++startRequestIdRef.current;
    unlockAudio();
    playTap();
    setError(null);
    setLoadingStageId(stage.stageId);
    try {
      const qFile = await loadQuestionsForDifficulty(manifest, difficulty);
      if (startRequestIdRef.current !== reqId) return;
      const stagePool = qFile.questions.filter((q) => q.stageId === stage.stageId);
      const recentIds = loadRecentQuestionIds(stage.stageId);
      const session = buildStageSession(qFile.questions, stage, recentIds);
      if (session.length === 0) {
        throw new Error(`ステージ ${stage.stageId} の問題が見つかりません`);
      }
      if (startRequestIdRef.current !== reqId) return;
      recordRecentQuestionIds(
        stage.stageId,
        session.map((q) => q.id),
      );
      setScreen({ kind: "battle", difficulty, stage, questions: session, stagePool });
    } catch (err: unknown) {
      if (startRequestIdRef.current !== reqId) return;
      setError(err instanceof Error ? err.message : "問題データの読み込みに失敗しました");
    } finally {
      if (startRequestIdRef.current === reqId) {
        setLoadingStageId(null);
      }
    }
  };

  const startReviewBattle = (selectedQuestions: Question[]) => {
    if (selectedQuestions.length === 0) return;
    unlockAudio();
    playTap();
    setShowReview(false);
    setError(null);

    const waveOrder: Record<string, number> = {
      meaning: 0,
      synonym: 1,
      antonym: 2,
      fill_blank: 3,
      boss: 4,
    };
    const session: Question[] = [...selectedQuestions]
      .map((q) => ({
        ...q,
        role: "normal" as const,
        choices: shuffleArray(q.choices) as Question["choices"],
      }))
      .sort((a, b) => (waveOrder[getQuestionWaveKey(a)] ?? 9) - (waveOrder[getQuestionWaveKey(b)] ?? 9));

    const reviewStage: StageMeta = {
      stageId: "__review__",
      order: 1,
      title: "間違えた語彙",
      description: "正解して克服しよう",
      questionCount: session.length,
      allowedTypes: ["meaning", "relation", "fill_blank"],
      bossEnemyId: "slime_king",
    };

    setScreen({
      kind: "battle",
      difficulty: "normal",
      stage: reviewStage,
      questions: session,
      stagePool: [],
      isReview: true,
    });
  };

  const launchNextReview = async () => {
    if (!manifest) return;
    const records = Object.values(loadWrongWords()).sort((a, b) => {
      const countDiff = b.wrongCount + b.timeoutCount - (a.wrongCount + a.timeoutCount);
      if (countDiff !== 0) return countDiff;
      return b.lastWrongAt.localeCompare(a.lastWrongAt);
    });
    if (records.length === 0) {
      refreshLocalMeta();
      setScreen({ kind: "home" });
      return;
    }
    const neededDiffs = new Set(records.map((r) => r.difficulty));
    const files = await Promise.all(
      Array.from(neededDiffs).map((d) => loadQuestionsForDifficulty(manifest, d)),
    );
    const map = new Map<string, Question>();
    for (const f of files) {
      for (const q of f.questions) map.set(q.id, q);
    }
    const nextQs = records
      .map((r) => map.get(r.questionId))
      .filter((q): q is Question => Boolean(q))
      .slice(0, 10);
    if (nextQs.length === 0) {
      refreshLocalMeta();
      setScreen({ kind: "home" });
      return;
    }
    startReviewBattle(nextQs);
  };

  if (screen.kind === "battle" && manifest) {
    const diffMeta = manifest.difficulties[screen.difficulty];
    const isReview = Boolean(screen.isReview);
    return (
      <BattleScreen
        stage={screen.stage}
        difficultyLabel={isReview ? "復習モード" : diffMeta.label}
        defaultTimeLimitMs={isReview ? 12000 : diffMeta.defaultTimeLimitMs}
        questions={screen.questions}
        stagePool={screen.stagePool}
        skipRecentHistory={isReview}
        onQuestionCorrect={isReview ? (id) => removeMistake(id) : undefined}
        onExit={() => {
          refreshLocalMeta();
          setScreen(isReview ? { kind: "home" } : { kind: "stages", difficulty: screen.difficulty });
        }}
        onFinish={(outcome) => {
          if (isReview) {
            refreshLocalMeta();
            setScreen({
              kind: "result",
              difficulty: screen.difficulty,
              stage: screen.stage,
              outcome,
              progress: {
                cleared: outcome.cleared,
                bestScore: outcome.score,
                bestCombo: outcome.maxCombo,
              },
              isNewBestScore: false,
              isNewBestCombo: false,
              isReview: true,
            });
            return;
          }
          const prev = loadStageProgress()[screen.stage.stageId];
          const isNewBestScore = outcome.score > (prev?.bestScore ?? 0);
          const isNewBestCombo = outcome.maxCombo > (prev?.bestCombo ?? 0);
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
            isNewBestScore,
            isNewBestCombo,
          });
        }}
      />
    );
  }

  if (screen.kind === "result" && manifest) {
    const diffMeta = manifest.difficulties[screen.difficulty];
    const isReview = Boolean(screen.isReview);
    const remainingReview = isReview ? Object.keys(loadWrongWords()).length : 0;
    const sameModeStages = isReview
      ? []
      : diffMeta.stages.filter((s) => {
          const isFill = screen.stage.allowedTypes.includes("fill_blank");
          return isFill
            ? s.allowedTypes.includes("fill_blank")
            : !s.allowedTypes.every((t) => t === "fill_blank");
        });
    const curIdx = sameModeStages.findIndex((s) => s.stageId === screen.stage.stageId);
    const nextStage =
      !isReview && curIdx !== -1 && curIdx + 1 < sameModeStages.length
        ? sameModeStages[curIdx + 1]
        : null;
    return (
      <ResultScreen
        stage={screen.stage}
        difficultyLabel={isReview ? "復習モード" : diffMeta.label}
        outcome={screen.outcome}
        progress={screen.progress}
        isNewBestScore={screen.isNewBestScore}
        isNewBestCombo={screen.isNewBestCombo}
        hideRetry={isReview && remainingReview === 0}
        hideBestMeta={isReview}
        nextStageTitle={nextStage?.title}
        onNextStage={
          nextStage ? () => void startStage(screen.difficulty, nextStage) : undefined
        }
        retryLabel={
          isReview ? `残りの問題で再戦（${Math.min(remainingReview, 10)}問）` : undefined
        }
        backLabel={isReview ? "ホームに戻る" : undefined}
        onRetry={() => {
          if (isReview) void launchNextReview();
          else void startStage(screen.difficulty, screen.stage);
        }}
        onBackToStages={() => {
          refreshLocalMeta();
          setScreen(isReview ? { kind: "home" } : { kind: "stages", difficulty: screen.difficulty });
        }}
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
          <div className="w-full text-center pb-8 sm:pb-20">
            <GameLogo />

            {error && (
              <div className="mb-4 border-2 border-rose-500 bg-rose-950/85 p-3 text-xs font-bold text-rose-100 rounded-[3px]">
                {error}
              </div>
            )}

            {challengeInfo && manifest && (
              <div className="mb-4 border-2 border-amber-400 bg-amber-950/80 p-3.5 rounded-[4px] text-left">
                <div className="text-[11px] font-black text-amber-300 mb-1">
                  同じ問題への挑戦状
                </div>
                <div className="text-sm font-black text-white mb-2">
                  {manifest.difficulties[challengeInfo.difficulty].label}／{challengeInfo.stage.title}（{challengeInfo.questionIds.length}問）
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={loadingStageId === challengeInfo.stage.stageId}
                    onClick={() => void startChallenge()}
                    className="game-btn-primary flex-1 py-2 text-xs font-black cursor-pointer disabled:opacity-60"
                  >
                    {loadingStageId === challengeInfo.stage.stageId ? "読込中..." : "同じ問題で挑戦"}
                  </button>
                  <button
                    type="button"
                    onClick={clearChallengeUrl}
                    className="game-btn-ghost px-3 py-2 text-xs font-black cursor-pointer"
                  >
                    閉じる
                  </button>
                </div>
              </div>
            )}

            {renderModeTabs()}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
              {(["normal", "hard", "extreme"] as Difficulty[]).map((diff) => {
                const meta = manifest?.difficulties[diff];
                const btnClass =
                  diff === "extreme"
                    ? "game-btn-extreme"
                    : diff === "hard"
                      ? "game-btn-danger"
                      : "game-btn-primary";
                const subClass =
                  diff === "extreme"
                    ? "text-purple-200/80"
                    : diff === "hard"
                      ? "text-rose-200/80"
                      : "text-sky-200/80";
                const fallbackLabel =
                  diff === "extreme" ? "超難" : diff === "hard" ? "難しい" : "普通";
                const subtitle =
                  playMode === "fill_blank"
                    ? diff === "extreme"
                      ? "激ムズ穴埋め（13〜14秒）"
                      : diff === "hard"
                        ? "硬質な穴埋め（12〜13秒）"
                        : "日常・仕事の穴埋め（11〜12秒）"
                    : diff === "extreme"
                      ? "漢検1級・文豪（12〜15秒）"
                      : diff === "hard"
                        ? "評論文・硬質（10〜13秒）"
                        : "日常・仕事（8〜11秒）";
                return (
                  <button
                    key={diff}
                    type="button"
                    disabled={!manifest}
                    onClick={() => {
                      unlockAudio();
                      playTap();
                      navigateToStages(diff);
                    }}
                    className={`p-4 sm:p-5 text-left cursor-pointer disabled:opacity-50 ${btnClass}`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-2xl font-black">
                        {meta?.label ?? fallbackLabel}
                      </span>
                      {playMode === "fill_blank" && (
                        <span className="px-1.5 py-0.5 text-[10px] font-black border border-emerald-400/80 bg-emerald-950/80 text-emerald-200 rounded-[2px]">
                          穴埋め
                        </span>
                      )}
                    </div>
                    <div className={`text-[11px] sm:text-xs font-bold leading-snug ${subClass}`}>
                      {subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {wrongCount > 0 && manifest && (
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  playTap();
                  setShowReview(true);
                }}
                className="game-btn-ghost px-4 py-2 text-xs font-black cursor-pointer"
              >
                間違えた問題を見る（<span className="text-rose-300 tabular-nums">{wrongCount}問</span>）
              </button>
            )}

            <p className="hidden sm:block mt-5 text-[11px] font-bold text-slate-500">
              PCは1〜4キーで即回答
            </p>
          </div>
        )}

        {screen.kind === "stages" && manifest && (
          <div className="w-full">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={navigateToHome}
                className="game-btn-ghost px-3 py-1.5 text-xs font-black cursor-pointer"
              >
                戻る
              </button>
              <span
                className={`text-base font-black tracking-wider ${
                  screen.difficulty === "extreme"
                    ? "text-purple-300"
                    : screen.difficulty === "hard"
                      ? "text-rose-300"
                      : "text-sky-300"
                }`}
              >
                {manifest.difficulties[screen.difficulty].label}
              </span>
            </div>

            {error && (
              <div className="mb-4 border-2 border-rose-500 bg-rose-950/85 p-3 text-xs font-bold text-rose-100 rounded-[3px]">
                {error}
              </div>
            )}

            {renderModeTabs(true)}

            <div className="flex flex-col gap-3">
              {filterStagesByMode(manifest.difficulties[screen.difficulty].stages).map(
                (stage, idx) => {
                  const prog = progressMap[stage.stageId];
                  const isLoading = loadingStageId === stage.stageId;
                  const isFillBlank = stage.allowedTypes.includes("fill_blank");
                  return (
                    <button
                      key={stage.stageId}
                      type="button"
                      disabled={isLoading}
                      onClick={() => void startStage(screen.difficulty, stage)}
                      className={`w-full p-4 text-left cursor-pointer disabled:opacity-60 ${
                        screen.difficulty === "extreme"
                          ? "game-btn-extreme"
                          : screen.difficulty === "hard"
                            ? "game-btn-danger"
                            : "game-btn-primary"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-slate-300">
                            ステージ {idx + 1}
                          </span>
                          {isFillBlank && (
                            <span className="px-1.5 py-0.5 text-[10px] font-black border border-emerald-400/80 bg-emerald-950/80 text-emerald-200 rounded-[2px]">
                              穴埋め
                            </span>
                          )}
                        </div>
                        {prog?.cleared && (
                          <span className="px-2 py-0.5 text-[10px] font-black bg-emerald-500/20 border border-emerald-400 text-emerald-200 rounded-[2px]">
                            クリア済
                          </span>
                        )}
                      </div>
                      <div className="text-xl font-black text-white mb-1">{stage.title}</div>
                      <div className="text-xs font-bold text-slate-200/80 mb-2">
                        {stage.description}
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-black text-slate-200/90">
                        <span>敵10体撃破 / ライフ3</span>
                        {prog ? (
                          <span className="text-amber-300 tabular-nums">
                            最高 {prog.bestScore.toLocaleString()}
                          </span>
                        ) : (
                          <span
                            className={
                              screen.difficulty === "extreme"
                                ? "text-purple-200"
                                : screen.difficulty === "hard"
                                  ? "text-rose-200"
                                  : "text-sky-200"
                            }
                          >
                            {isLoading ? "読込中..." : "挑戦する"}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                },
              )}
            </div>
          </div>
        )}
      </div>

      <footer className="relative z-10 w-full max-w-xl mx-auto pt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-slate-500">
        <span className="whitespace-nowrap">
          <span className="hidden sm:inline">Dataset </span>v{manifest?.datasetVersion ?? "-"}
        </span>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <button
            type="button"
            onClick={() => {
              const next = !bgmOn;
              setBgmEnabled(next);
              setBgmOn(next);
              if (next) {
                unlockAudio();
                resumeBgmAfterGesture();
              }
            }}
            className="py-2 px-1.5 hover:text-slate-300 underline cursor-pointer whitespace-nowrap"
          >
            BGM: {bgmOn ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !soundOn;
              setSoundEnabled(next);
              setSoundOn(next);
              if (next) {
                unlockAudio();
                resumeBgmAfterGesture();
                playTap();
              }
            }}
            className="py-2 px-1.5 hover:text-slate-300 underline cursor-pointer whitespace-nowrap"
          >
            音: {soundOn ? "ON" : "OFF"}
          </button>
          <button
            ref={licenseTriggerRef}
            type="button"
            onClick={() => setShowLicense(true)}
            className="py-2 px-1.5 hover:text-slate-300 underline cursor-pointer whitespace-nowrap"
          >
            <span className="hidden sm:inline">クレジット / </span>ライセンス
          </button>
        </div>
      </footer>

      {showReview && manifest && (
        <ReviewModal
          manifest={manifest}
          onClose={() => setShowReview(false)}
          onChangeCount={setWrongCount}
          onStartReview={startReviewBattle}
        />
      )}

      {showLicense && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setShowLicense(false)}
        >
          <div
            ref={licenseDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="license-dialog-title"
            className="w-full max-w-md border-2 border-slate-600 bg-slate-900 p-5 rounded-md"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="license-dialog-title" className="text-base font-black text-white mb-3">
              クレジット / ライセンス
            </h2>
            <ul className="space-y-2 text-xs text-slate-300 mb-3 list-disc pl-4">
              {(manifest?.licenseNotices ?? []).map((notice, i) => (
                <li key={i}>{notice}</li>
              ))}
            </ul>
            <p className="text-xs text-slate-400 mb-4">
              原典配布ページ：
              <a
                href="https://bond-lab.github.io/wnja/jpn/downloads.html"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 hover:text-sky-200 underline ml-1"
              >
                日本語 WordNet（wn-ja v1.1）
              </a>
            </p>
            <button
              type="button"
              onClick={() => setShowLicense(false)}
              className="game-btn-ghost w-full py-2 text-sm font-black cursor-pointer"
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
