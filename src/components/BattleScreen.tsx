import { useCallback, useEffect, useRef, useState } from "react";
import {
  getQuestionTimeLimitMs,
  getQuestionWaveKey,
  type QuestionWaveKey,
} from "../lib/questions";
import { recordMistake } from "../lib/storage";
import type { Question, StageMeta } from "../types/question";
import { AttackBurstCanvas } from "./AttackBurstCanvas";
import { EnemySprite } from "./EnemySprite";

export const MAX_LIVES = 3;
const FEEDBACK_AUTO_MS = 1900;
const CUTIN_AUTO_MS = 1150;
const ATTACK_ANIM_MS = 480;
const ENEMY_ANIM_MS = 400;
const INPUT_GUARD_MS = 200;
const TIMER_WARNING_MS = 5000;

type BattlePhase = "cutin" | "question" | "attack_anim" | "enemy_attack_anim" | "feedback";

const WAVE_META: Record<
  QuestionWaveKey,
  {
    label: string;
    sub: string;
    bandClass: string;
    textClass: string;
    badgeClass: string;
    pipActiveClass: string;
    pipDoneClass: string;
  }
> = {
  meaning: {
    label: "意味当て",
    sub: "MEANING",
    bandClass: "border-sky-400 bg-sky-950/92",
    textClass: "text-sky-200",
    badgeClass: "bg-slate-950/80 text-sky-200 border border-sky-400/70",
    pipActiveClass: "bg-sky-400",
    pipDoneClass: "bg-sky-400/60",
  },
  synonym: {
    label: "類義語",
    sub: "SYNONYM",
    bandClass: "border-violet-400 bg-violet-950/92",
    textClass: "text-violet-200",
    badgeClass: "bg-slate-950/80 text-violet-200 border border-violet-400/70",
    pipActiveClass: "bg-violet-400",
    pipDoneClass: "bg-violet-400/60",
  },
  antonym: {
    label: "対義語",
    sub: "ANTONYM",
    bandClass: "border-amber-400 bg-amber-950/92",
    textClass: "text-amber-200",
    badgeClass: "bg-slate-950/80 text-amber-200 border border-amber-400/70",
    pipActiveClass: "bg-amber-400",
    pipDoneClass: "bg-amber-400/60",
  },
  fill_blank: {
    label: "文脈穴埋め",
    sub: "FILL BLANK",
    bandClass: "border-emerald-400 bg-emerald-950/92",
    textClass: "text-emerald-200",
    badgeClass: "bg-slate-950/80 text-emerald-200 border border-emerald-400/70",
    pipActiveClass: "bg-emerald-400",
    pipDoneClass: "bg-emerald-400/60",
  },
  boss: {
    label: "最終決戦",
    sub: "BOSS BATTLE",
    bandClass: "border-rose-400 bg-rose-950/95",
    textClass: "text-rose-200",
    badgeClass: "bg-rose-950/85 text-rose-100 border border-rose-400/80",
    pipActiveClass: "bg-rose-400",
    pipDoneClass: "bg-rose-400/60",
  },
};

export interface BattleOutcome {
  cleared: boolean;
  score: number;
  maxCombo: number;
  correctCount: number;
  livesLeft: number;
  mistakes: { question: Question; reason: "wrong" | "timeout" }[];
}

interface BattleScreenProps {
  stage: StageMeta;
  difficultyLabel: string;
  defaultTimeLimitMs: number;
  questions: Question[];
  onFinish: (outcome: BattleOutcome) => void;
  onExit: () => void;
}

export function BattleScreen({
  stage,
  difficultyLabel,
  defaultTimeLimitMs,
  questions,
  onFinish,
  onExit,
}: BattleScreenProps) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<BattlePhase>("cutin");
  const [lives, setLives] = useState(MAX_LIVES);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [lastOutcome, setLastOutcome] = useState<{
    kind: "correct" | "wrong" | "timeout";
    gain?: number;
    critical?: boolean;
  } | null>(null);
  const [remainingMs, setRemainingMs] = useState(() =>
    questions[0] ? getQuestionTimeLimitMs(questions[0], defaultTimeLimitMs) : defaultTimeLimitMs,
  );
  const [paused, setPaused] = useState(false);
  const [flashKind, setFlashKind] = useState<"hit" | "damage" | null>(null);
  const [burstKey, setBurstKey] = useState(0);

  const currentQuestion = questions[index];
  const timeLimitMs = currentQuestion
    ? getQuestionTimeLimitMs(currentQuestion, defaultTimeLimitMs)
    : defaultTimeLimitMs;

  // 二重発火・クロージャ古さ・誤爆防止用の ref
  const phaseRef = useRef<BattlePhase>("cutin");
  const pausedRef = useRef(false);
  const phaseEnteredAtRef = useRef<number>(performance.now());
  const remainingRef = useRef<number>(timeLimitMs);
  const lastTickRef = useRef<number>(performance.now());
  const timersRef = useRef<number[]>([]);
  const livesRef = useRef(MAX_LIVES);
  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const maxComboRef = useRef(0);
  const correctRef = useRef(0);
  const mistakesRef = useRef<{ question: Question; reason: "wrong" | "timeout" }[]>([]);

  const clearScheduledTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const setPhaseSafe = useCallback((next: BattlePhase) => {
    phaseRef.current = next;
    phaseEnteredAtRef.current = performance.now();
    setPhase(next);
  }, []);

  useEffect(() => {
    return () => clearScheduledTimers();
  }, [clearScheduledTimers]);

  // 開始時の最初のカットイン
  useEffect(() => {
    if (questions.length === 0) return;
    schedule(() => {
      if (phaseRef.current === "cutin") {
        lastTickRef.current = performance.now();
        setPhaseSafe("question");
      }
    }, CUTIN_AUTO_MS);
  }, [questions.length, schedule, setPhaseSafe]);

  // タブ離脱時にタイマーを一時停止して復帰時の即死を防ぐ
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden && phaseRef.current === "question") {
        pausedRef.current = true;
        setPaused(true);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  const finishBattle = useCallback(
    (cleared: boolean) => {
      clearScheduledTimers();
      onFinish({
        cleared,
        score: scoreRef.current,
        maxCombo: maxComboRef.current,
        correctCount: correctRef.current,
        livesLeft: livesRef.current,
        mistakes: mistakesRef.current,
      });
    },
    [clearScheduledTimers, onFinish],
  );

  const advanceNext = useCallback(() => {
    clearScheduledTimers();
    if (livesRef.current <= 0) {
      finishBattle(false);
      return;
    }
    const nextIdx = index + 1;
    if (nextIdx >= questions.length) {
      finishBattle(true);
      return;
    }
    const prevWave = getQuestionWaveKey(questions[index]);
    const nextWave = getQuestionWaveKey(questions[nextIdx]);
    const nextLimit = getQuestionTimeLimitMs(questions[nextIdx], defaultTimeLimitMs);
    remainingRef.current = nextLimit;
    lastTickRef.current = performance.now();
    setIndex(nextIdx);
    setSelectedChoiceId(null);
    setLastOutcome(null);
    setFlashKind(null);
    setRemainingMs(nextLimit);

    if (prevWave !== nextWave) {
      setPhaseSafe("cutin");
      schedule(() => {
        if (phaseRef.current === "cutin") {
          lastTickRef.current = performance.now();
          setPhaseSafe("question");
        }
      }, CUTIN_AUTO_MS);
    } else {
      setPhaseSafe("question");
    }
  }, [clearScheduledTimers, defaultTimeLimitMs, finishBattle, index, questions, schedule, setPhaseSafe]);

  const handleWrongOrTimeout = useCallback(
    (reason: "wrong" | "timeout", choiceId: string | null) => {
      if (phaseRef.current !== "question" || pausedRef.current || !currentQuestion) return;
      clearScheduledTimers();
      setPhaseSafe("enemy_attack_anim");
      setSelectedChoiceId(choiceId);
      setFlashKind("damage");

      const nextLives = Math.max(0, livesRef.current - 1);
      livesRef.current = nextLives;
      comboRef.current = 0;
      setLives(nextLives);
      setCombo(0);

      recordMistake(currentQuestion.id, currentQuestion.difficulty, reason);
      mistakesRef.current = [...mistakesRef.current, { question: currentQuestion, reason }];
      setLastOutcome({ kind: reason });

      schedule(() => {
        setFlashKind(null);
        setPhaseSafe("feedback");
        schedule(() => {
          advanceNext();
        }, FEEDBACK_AUTO_MS);
      }, ENEMY_ANIM_MS);
    },
    [advanceNext, clearScheduledTimers, currentQuestion, schedule, setPhaseSafe],
  );

  const handleAnswer = useCallback(
    (choiceId: string) => {
      if (phaseRef.current !== "question" || pausedRef.current || !currentQuestion) return;
      if (performance.now() - phaseEnteredAtRef.current < INPUT_GUARD_MS) return;

      if (choiceId !== currentQuestion.answerId) {
        handleWrongOrTimeout("wrong", choiceId);
        return;
      }

      clearScheduledTimers();
      setPhaseSafe("attack_anim");
      setSelectedChoiceId(choiceId);
      setFlashKind("hit");

      const ratio = Math.max(0, Math.min(1, remainingRef.current / timeLimitMs));
      const nextCombo = comboRef.current + 1;
      const nextMaxCombo = Math.max(maxComboRef.current, nextCombo);
      const critical = ratio >= 0.6;
      const speedBonus = Math.round(ratio * 150);
      const comboBonus = Math.min(nextCombo - 1, 10) * 20;
      const bossBonus = currentQuestion.role === "boss" ? 200 : 0;
      const gain = (100 + speedBonus + comboBonus + bossBonus) * (critical ? 2 : 1);

      comboRef.current = nextCombo;
      maxComboRef.current = nextMaxCombo;
      correctRef.current += 1;
      scoreRef.current += gain;

      setCombo(nextCombo);
      setScore(scoreRef.current);
      setLastOutcome({ kind: "correct", gain, critical });
      setBurstKey((k) => k + 1);

      schedule(() => {
        setFlashKind(null);
        advanceNext();
      }, ATTACK_ANIM_MS);
    },
    [
      advanceNext,
      clearScheduledTimers,
      currentQuestion,
      handleWrongOrTimeout,
      schedule,
      setPhaseSafe,
      timeLimitMs,
    ],
  );

  const handleSkipFeedback = useCallback(() => {
    if (phaseRef.current !== "feedback") return;
    if (performance.now() - phaseEnteredAtRef.current < INPUT_GUARD_MS) return;
    advanceNext();
  }, [advanceNext]);

  const handleSkipCutin = useCallback(() => {
    if (phaseRef.current !== "cutin") return;
    if (performance.now() - phaseEnteredAtRef.current < INPUT_GUARD_MS) return;
    clearScheduledTimers();
    lastTickRef.current = performance.now();
    setPhaseSafe("question");
  }, [clearScheduledTimers, setPhaseSafe]);

  // 制限時間カウントダウン（requestAnimationFrame）
  useEffect(() => {
    if (phase !== "question" || paused) return;
    lastTickRef.current = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      if (phaseRef.current !== "question" || pausedRef.current) return;
      const dt = Math.min(100, now - lastTickRef.current);
      lastTickRef.current = now;
      const next = Math.max(0, remainingRef.current - dt);
      remainingRef.current = next;
      setRemainingMs(next);

      if (next <= 0) {
        handleWrongOrTimeout("timeout", null);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [handleWrongOrTimeout, index, paused, phase]);

  // キーボード操作（1〜4キー / テンキー / Enter・Spaceで解説スキップ）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (pausedRef.current) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pausedRef.current = false;
          setPaused(false);
        }
        return;
      }

      if (phaseRef.current === "cutin") {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleSkipCutin();
        }
        return;
      }

      if (phaseRef.current === "feedback") {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleSkipFeedback();
        }
        return;
      }

      if (phaseRef.current !== "question" || !currentQuestion) return;

      const keyMap: Record<string, number> = {
        "1": 0,
        "2": 1,
        "3": 2,
        "4": 3,
      };
      const choiceIdx = keyMap[e.key];
      if (choiceIdx !== undefined && currentQuestion.choices[choiceIdx]) {
        e.preventDefault();
        handleAnswer(currentQuestion.choices[choiceIdx].id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentQuestion, handleAnswer, handleSkipCutin, handleSkipFeedback]);

  if (!currentQuestion) return null;

  const ratio = Math.max(0, Math.min(1, remainingMs / timeLimitMs));
  const elapsed = 1 - ratio;
  const showWarningTimer = remainingMs <= TIMER_WARNING_MS && phase === "question";
  const warningRatio = Math.max(0, Math.min(1, remainingMs / TIMER_WARNING_MS));
  const isDanger = showWarningTimer;
  const isBoss = currentQuestion.role === "boss";
  const waveKey = getQuestionWaveKey(currentQuestion);
  const waveMeta = WAVE_META[waveKey];
  const correctChoice = currentQuestion.choices.find((c) => c.id === currentQuestion.answerId);

  const enemyAnimState =
    phase === "attack_anim" ? "hit" : phase === "enemy_attack_anim" ? "lunge" : "idle";

  // 単語が奥から手前へ迫るスケール（2乗寄りカーブで終盤ほどグッと迫る）
  const approachScale = 0.62 + Math.pow(elapsed, 1.3) * 0.62;
  const wordOpacity = Math.min(1, 0.78 + elapsed * 0.22);

  // 「〜の意味はどれ？」は表示せず、短いモードラベルだけ添える
  const typeBadge =
    currentQuestion.type === "meaning"
      ? "意味"
      : currentQuestion.type === "relation"
        ? currentQuestion.relationType === "synonym"
          ? "類義語"
          : "対義語"
        : "穴埋め";

  // その陣の何問目か（カットイン用）
  const waveQuestionsCount = questions.filter((q) => getQuestionWaveKey(q) === waveKey).length;
  const cutinSubText = isBoss
    ? `${typeBadge} / ${waveMeta.sub}`
    : `${waveQuestionsCount}問連続 / ${waveMeta.sub}`;

  const wordLen = currentQuestion.targetWord.length;
  const wordSizeClass =
    wordLen <= 2
      ? "text-6xl sm:text-8xl"
      : wordLen <= 4
        ? "text-5xl sm:text-7xl"
        : "text-4xl sm:text-5xl";

  return (
    <div
      className={`battle-stage-bg min-h-dvh w-full flex flex-col justify-between ${
        flashKind === "damage"
          ? "animate-screen-shake"
          : flashKind === "hit"
            ? "animate-attack-recoil"
            : ""
      }`}
      data-mode={isBoss ? "boss" : "normal"}
      data-wave={waveKey}
    >
      {/* 擬似3D背景グリッド */}
      <div className="perspective-floor-wrap" aria-hidden="true">
        <div className="perspective-floor" />
      </div>

      {/* ヒット／被弾フラッシュ */}
      {flashKind && (
        <div
          className={`pointer-events-none fixed inset-0 z-30 animate-flash-fade ${
            flashKind === "hit" ? "bg-sky-200" : "bg-rose-600"
          }`}
          aria-hidden="true"
        />
      )}

      {/* 上部HUD */}
      <header className="relative z-10 w-full max-w-2xl mx-auto px-3 pt-3 pb-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onExit}
              className="game-btn-ghost px-2.5 py-1 text-xs font-black cursor-pointer"
            >
              やめる
            </button>
            <div className="min-w-0">
              <div className="text-[10px] font-bold tracking-wider text-sky-300 uppercase">
                {difficultyLabel} / {stage.title}
              </div>
              <div className="text-sm font-black tabular-nums">
                {index + 1} <span className="text-slate-400 font-semibold">/ {questions.length}</span>
              </div>
            </div>
          </div>

          {/* ライフ3 & スコア・コンボ */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1" aria-label={`ライフ ${lives} / ${MAX_LIVES}`}>
              {Array.from({ length: MAX_LIVES }).map((_, i) => (
                <span
                  key={i}
                  className={`text-lg leading-none transition-transform ${
                    i < lives ? "text-rose-500 scale-100" : "text-slate-700 scale-90"
                  }`}
                >
                  {i < lives ? "♥" : "♡"}
                </span>
              ))}
            </div>
            <div className="text-right tabular-nums leading-tight">
              <div className="text-xs font-black text-amber-300">{score.toLocaleString()}</div>
              <div className="text-[10px] font-bold text-slate-300">
                {combo > 0 ? `${combo} COMBO` : "0 COMBO"}
              </div>
            </div>
          </div>
        </div>

        {/* 進行ゲージ（10問分・陣ごとに色分けして全体の流れを可視化） */}
        <div className="w-full flex gap-1 mt-2" aria-hidden="true">
          {questions.map((q, idx) => {
            const qWave = WAVE_META[getQuestionWaveKey(q)];
            return (
              <div
                key={q.id}
                className={`h-1.5 flex-1 rounded-sm ${
                  idx < index
                    ? qWave.pipDoneClass
                    : idx === index
                      ? `${qWave.pipActiveClass} ring-1 ring-white/80`
                      : q.role === "boss"
                        ? "bg-rose-950"
                        : "bg-slate-800/90"
                }`}
              />
            );
          })}
        </div>
      </header>

      {/* 敵＋お題（重ね表示）と4択を画面中央寄りにまとめる */}
      <main className="relative z-10 flex-1 w-full max-w-2xl mx-auto px-3 pb-6 flex flex-col items-center justify-center select-none">
        {/* 敵にお題を重ねたバトルステージ */}
        <div className="relative w-full h-[210px] sm:h-[250px] flex items-center justify-center">
          {/* 敵スプライト（お題の背後に配置） */}
          <div className="scale-110 sm:scale-125 opacity-90 flex items-center justify-center">
            <EnemySprite
              index={index}
              isBoss={isBoss}
              bossEnemyId={stage.bossEnemyId}
              animState={enemyAnimState}
            />
          </div>

          {/* 種別バッジ（敵の頭に被らないよう少し上に配置・撃破中は消してスッキリさせる） */}
          {phase !== "attack_anim" && (
            <span
              className={`absolute top-1 sm:top-2 z-20 px-2.5 py-0.5 text-[10px] font-black tracking-[0.2em] rounded backdrop-blur-[2px] pointer-events-none ${waveMeta.badgeClass}`}
            >
              {isBoss ? `BOSS・${typeBadge}` : typeBadge}
            </span>
          )}

          {/* お題（敵に重ねて迫ってくる表示） */}
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pt-5 pointer-events-none">

            <div className={isDanger && phase === "question" ? "animate-word-tremble" : ""}>
              {currentQuestion.type === "fill_blank" ? (
                <p
                  className="text-xl sm:text-2xl font-black text-center text-white leading-snug tracking-wide px-3"
                  style={{
                    transform: `scale(${0.88 + Math.pow(elapsed, 1.3) * 0.2})`,
                    textShadow: "0 2px 10px rgba(0,0,0,0.95), 0 0 20px rgba(0,0,0,0.85)",
                  }}
                >
                  {currentQuestion.prompt.split("{{blank}}").map((part, i, arr) => (
                    <span key={i}>
                      {part}
                      {i < arr.length - 1 && (
                        <span className="inline-block min-w-[3.6rem] mx-1 border-b-2 border-sky-300 text-transparent">
                          空欄
                        </span>
                      )}
                    </span>
                  ))}
                </p>
              ) : (
                <div
                  className={`font-black tracking-[0.12em] leading-none whitespace-nowrap will-change-transform ${wordSizeClass} ${
                    phase === "attack_anim"
                      ? "animate-word-slashed"
                      : phase === "enemy_attack_anim"
                        ? "animate-word-impact"
                        : isDanger
                          ? "text-rose-200"
                          : "text-white"
                  }`}
                  style={{
                    transform:
                      phase === "question"
                        ? `scale(${approachScale})`
                        : phase === "feedback"
                          ? "scale(1.06)"
                          : undefined,
                    opacity:
                      phase === "question"
                        ? wordOpacity
                        : phase === "feedback"
                          ? 0.35
                          : undefined,
                    WebkitTextStroke: "2px rgba(2, 6, 23, 0.72)",
                    paintOrder: "stroke fill",
                    textShadow: isBoss
                      ? "0 0 26px rgba(244,63,94,0.85), 0 6px 20px rgba(0,0,0,0.95)"
                      : isDanger
                        ? "0 0 24px rgba(244,63,94,0.8), 0 6px 20px rgba(0,0,0,0.95)"
                        : "0 0 20px rgba(14,165,233,0.55), 0 6px 20px rgba(0,0,0,0.95)",
                  }}
                >
                  {currentQuestion.targetWord}
                </div>
              )}
            </div>
          </div>

          {/* ドット火花パーティクル（Canvas 2D） */}
          <AttackBurstCanvas
            burstKey={burstKey}
            wave={waveKey}
            critical={Boolean(lastOutcome?.critical)}
            isBoss={isBoss}
          />

          {/* 衝撃波・閃光・クロス斬撃エフェクト */}
          {phase === "attack_anim" && (
            <>
              <div
                className={`pointer-events-none absolute w-48 h-48 rounded-full animate-hit-bloom z-10 ${
                  lastOutcome?.critical || isBoss
                    ? "bg-[radial-gradient(circle,rgba(254,240,138,0.85)_0%,rgba(255,255,255,0.45)_35%,transparent_72%)]"
                    : "bg-[radial-gradient(circle,rgba(224,242,254,0.8)_0%,rgba(56,189,248,0.45)_38%,transparent_72%)]"
                }`}
                aria-hidden="true"
              />
              <div
                className={`pointer-events-none absolute w-48 h-48 rounded-full border-solid animate-shockwave z-20 ${
                  isBoss
                    ? "border-rose-300"
                    : lastOutcome?.critical
                      ? "border-yellow-200"
                      : "border-cyan-200"
                }`}
                aria-hidden="true"
              />
              {(lastOutcome?.critical || isBoss) && (
                <div
                  className="pointer-events-none absolute w-56 h-56 rounded-full border-solid border-white/80 animate-shockwave-delay z-20"
                  aria-hidden="true"
                />
              )}
              <div
                className={`pointer-events-none absolute w-96 sm:w-[28rem] h-4 rounded-full animate-slash-cross-a z-20 ${
                  lastOutcome?.critical || isBoss
                    ? "bg-gradient-to-r from-transparent via-white to-transparent shadow-[0_0_32px_#fde047,0_0_12px_#ffffff]"
                    : "bg-gradient-to-r from-transparent via-white to-transparent shadow-[0_0_28px_#38bdf8,0_0_10px_#e0f2fe]"
                }`}
                aria-hidden="true"
              />
              <div
                className={`pointer-events-none absolute w-80 sm:w-96 h-3 rounded-full animate-slash-cross-b z-20 ${
                  isBoss
                    ? "bg-gradient-to-r from-transparent via-rose-100 to-transparent shadow-[0_0_26px_#fb7185]"
                    : lastOutcome?.critical
                      ? "bg-gradient-to-r from-transparent via-yellow-100 to-transparent shadow-[0_0_24px_#fde047]"
                      : "bg-gradient-to-r from-transparent via-sky-100 to-transparent shadow-[0_0_22px_#38bdf8]"
                }`}
                aria-hidden="true"
              />
            </>
          )}

          {/* ダメージ / スコアポップ */}
          {phase === "attack_anim" && lastOutcome?.kind === "correct" && (
            <div className="pointer-events-none absolute top-0 right-2 sm:right-10 text-right animate-score-pop z-30">
              {(lastOutcome.critical || isBoss) && (
                <div
                  className={`text-xs font-black tracking-[0.2em] drop-shadow ${
                    isBoss ? "text-rose-300" : "text-yellow-300"
                  }`}
                >
                  {isBoss ? "BOSS 撃破!" : "CRITICAL!"}
                </div>
              )}
              <div
                className="text-3xl sm:text-4xl font-black text-white tabular-nums"
                style={{
                  textShadow: lastOutcome.critical
                    ? "0 0 18px rgba(253,224,71,0.9), 0 3px 0 #713f12"
                    : "0 0 16px rgba(56,189,248,0.85), 0 3px 0 #0c4a6e",
                }}
              >
                +{lastOutcome.gain}
              </div>
            </div>
          )}

          {phase === "enemy_attack_anim" && (
            <div className="pointer-events-none absolute top-2 whitespace-nowrap text-base sm:text-lg font-black tracking-wider text-rose-300 drop-shadow z-20">
              {lastOutcome?.kind === "timeout" ? "TIME UP! 敵の強攻撃!" : "MISS! 反撃を受けた!"}
            </div>
          )}
        </div>

        {/* 残り5秒のときだけ警告カウントダウンを表示（高さ固定でレイアウトズレを防ぐ） */}
        <div className="w-full h-7 flex flex-col items-center justify-center mb-2">
          {showWarningTimer && (
            <div className="w-full max-w-xs flex items-center gap-2">
              <div className="flex-1 h-2 bg-rose-950/90 border border-rose-500/70 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-600 to-amber-300 transition-[width] duration-75"
                  style={{ width: `${warningRatio * 100}%` }}
                />
              </div>
              <span className="shrink-0 text-sm font-black tabular-nums text-rose-300 animate-pulse">
                {Math.ceil(remainingMs / 1000)}
              </span>
            </div>
          )}
        </div>

        {/* 4択（筐体キーキャップ風・押し込みの手触り＋高コントラスト） */}
        <div className="w-full">
          {phase === "feedback" ? (
            <button
              type="button"
              onClick={handleSkipFeedback}
              className="w-full text-left border-2 border-rose-500/80 bg-[#1a0b12]/95 p-4 rounded-[3px] shadow-[inset_0_1px_0_rgba(254,205,211,0.22),0_4px_0_#4c0519] cursor-pointer active:translate-y-[3px] active:shadow-[0_1px_0_#4c0519]"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-black tracking-wider text-rose-300">
                  {lastOutcome?.kind === "timeout" ? "時間切れ" : "不正解"}
                </span>
                <span className="text-[11px] font-bold text-slate-400">タップ / Enter で次へ</span>
              </div>
              <div className="text-base font-black text-white leading-snug">
                {currentQuestion.targetWord}
                {currentQuestion.reading && (
                  <span className="ml-1.5 text-xs font-bold text-slate-300">
                    （{currentQuestion.reading}）
                  </span>
                )}
              </div>
              <div className="text-sm sm:text-base font-black text-emerald-300 mt-0.5 mb-1.5 leading-snug">
                正解：{correctChoice?.text}
                {correctChoice?.reading && (
                  <span className="ml-1 text-xs font-semibold text-emerald-200/80">
                    （{correctChoice.reading}）
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                {currentQuestion.explanation}
              </p>
            </button>
          ) : (
            <div className="flex flex-col gap-2.5">
              {currentQuestion.choices.map((choice, idx) => {
                const isSelected = selectedChoiceId === choice.id;
                const isAnswer = choice.id === currentQuestion.answerId;
                let stateClass = "game-key";

                if (phase === "attack_anim" && isAnswer) {
                  stateClass = "game-key game-key-correct";
                } else if (phase === "enemy_attack_anim") {
                  if (isAnswer) {
                    stateClass = "game-key game-key-correct";
                  } else if (isSelected) {
                    stateClass = "game-key game-key-wrong";
                  } else {
                    stateClass = "game-key game-key-dim";
                  }
                }

                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={phase !== "question" || paused}
                    onClick={() => handleAnswer(choice.id)}
                    className={`w-full min-h-[52px] px-3 py-2 flex items-center gap-3 text-left cursor-pointer disabled:cursor-default ${stateClass}`}
                  >
                    <span className="game-key-cap shrink-0 w-7 h-7 flex items-center justify-center text-xs font-black tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="text-[15px] sm:text-base font-black tracking-wide leading-snug">
                      {choice.text}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* 形式切り替わりカットイン（タップ / Enter でスキップ可） */}
      {phase === "cutin" && (
        <button
          type="button"
          onClick={handleSkipCutin}
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] cursor-pointer"
        >
          <div
            className={`w-full border-y-2 py-8 px-4 text-center shadow-2xl animate-cutin-band ${waveMeta.bandClass}`}
          >
            <div className="animate-cutin-text">
              <div className={`text-[11px] font-black tracking-[0.35em] mb-1.5 ${waveMeta.textClass}`}>
                {cutinSubText}
              </div>
              <div className="text-4xl sm:text-5xl font-black tracking-[0.18em] text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.8)]">
                {waveMeta.label}
              </div>
              <div className="text-[11px] font-bold text-slate-300/80 mt-2">
                タップ / Enter でスキップ
              </div>
            </div>
          </div>
        </button>
      )}

      {/* タブ復帰時の一時停止オーバーレイ */}
      {paused && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/85 p-4">
          <div className="w-full max-w-xs border-2 border-sky-400 bg-slate-900 p-5 rounded-md text-center">
            <h2 className="text-lg font-black text-white mb-2">一時停止中</h2>
            <p className="text-xs text-slate-300 mb-4">
              残り時間 {(remainingMs / 1000).toFixed(1)}s から再開します
            </p>
            <button
              type="button"
              onClick={() => {
                pausedRef.current = false;
                lastTickRef.current = performance.now();
                setPaused(false);
              }}
              className="game-btn-primary w-full py-2.5 font-black cursor-pointer"
            >
              再開する
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
