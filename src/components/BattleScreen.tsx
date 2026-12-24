import { useCallback, useEffect, useRef, useState } from "react";
import { getQuestionTimeLimitMs } from "../lib/questions";
import { recordMistake } from "../lib/storage";
import type { Question } from "../types/question";

export const MAX_LIVES = 3;
const FEEDBACK_AUTO_MS = 1900;
const ATTACK_ANIM_MS = 360;
const ENEMY_ANIM_MS = 390;
const INPUT_GUARD_MS = 200;

type BattlePhase = "question" | "attack_anim" | "enemy_attack_anim" | "feedback";

export interface BattleOutcome {
  cleared: boolean;
  score: number;
  maxCombo: number;
  correctCount: number;
  livesLeft: number;
  mistakes: { question: Question; reason: "wrong" | "timeout" }[];
}

interface BattleScreenProps {
  difficultyLabel: string;
  defaultTimeLimitMs: number;
  questions: Question[];
  onFinish: (outcome: BattleOutcome) => void;
  onExit: () => void;
}

export function BattleScreen({
  difficultyLabel,
  defaultTimeLimitMs,
  questions,
  onFinish,
  onExit,
}: BattleScreenProps) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<BattlePhase>("question");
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

  const currentQuestion = questions[index];
  const timeLimitMs = currentQuestion
    ? getQuestionTimeLimitMs(currentQuestion, defaultTimeLimitMs)
    : defaultTimeLimitMs;

  // 二重発火・クロージャ古さ・誤爆防止用の ref
  const phaseRef = useRef<BattlePhase>("question");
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
    const nextLimit = getQuestionTimeLimitMs(questions[nextIdx], defaultTimeLimitMs);
    remainingRef.current = nextLimit;
    lastTickRef.current = performance.now();
    setIndex(nextIdx);
    setSelectedChoiceId(null);
    setLastOutcome(null);
    setFlashKind(null);
    setRemainingMs(nextLimit);
    setPhaseSafe("question");
  }, [clearScheduledTimers, defaultTimeLimitMs, finishBattle, index, questions, setPhaseSafe]);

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
  }, [currentQuestion, handleAnswer, handleSkipFeedback]);

  if (!currentQuestion) return null;

  const ratio = Math.max(0, Math.min(1, remainingMs / timeLimitMs));
  const elapsed = 1 - ratio; // 0（遠い）→ 1（目の前）
  const isDanger = ratio < 0.3 && phase === "question";
  const isBoss = currentQuestion.role === "boss";
  const correctChoice = currentQuestion.choices.find((c) => c.id === currentQuestion.answerId);

  // 漢字でGO!風に、時間経過で単語が奥から手前へ迫るスケール（2乗カーブで終盤ほど急に迫る）
  const approachScale = 0.56 + Math.pow(elapsed, 1.35) * 0.72;
  const wordOpacity = Math.min(1, 0.72 + elapsed * 0.28);

  // 問題文の「〜の意味はどれ？」は表示せず、最短のモード印だけ添える
  const modeCue =
    currentQuestion.type === "meaning"
      ? "意味"
      : currentQuestion.type === "relation"
        ? currentQuestion.relationType === "synonym"
          ? "類義"
          : "対義"
        : "穴埋";

  const wordCharLen = currentQuestion.targetWord.length;
  const wordSizeClass =
    wordCharLen <= 2
      ? "text-[76px] sm:text-[108px]"
      : wordCharLen <= 4
        ? "text-[58px] sm:text-[84px]"
        : "text-[42px] sm:text-[62px]";

  return (
    <div
      className={`arcade-arena min-h-dvh w-full flex flex-col justify-between ${
        flashKind === "damage" ? "animate-arena-shake" : ""
      }`}
      data-mode={isBoss ? "boss" : "normal"}
      data-danger={isDanger ? "true" : "false"}
    >
      {/* 奥行きのある床パース */}
      <div className="corridor-wrap" aria-hidden="true">
        <div className="corridor-floor" />
      </div>
      <div className="horizon-glow" aria-hidden="true" />

      {/* 画面フラッシュ */}
      {flashKind && (
        <div
          className={`pointer-events-none fixed inset-0 z-30 animate-flash-out ${
            flashKind === "hit" ? "bg-[#f5efe0]" : "bg-red-700"
          }`}
          aria-hidden="true"
        />
      )}

      {/* 上部アーケードバー（情報最小限・高コントラスト） */}
      <header className="relative z-10 w-full max-w-2xl mx-auto px-4 pt-3.5 pb-1 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="text-xs font-bold tracking-wider text-stone-400 hover:text-stone-100 cursor-pointer"
          >
            ← 終了
          </button>
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className={`text-lg font-black ${isBoss ? "text-red-400" : "text-stone-100"}`}>
              {isBoss ? "FINAL" : `${String(index + 1).padStart(2, "0")}`}
            </span>
            <span className="text-xs font-bold text-stone-500">
              / {questions.length}
            </span>
          </div>
          <span className="hidden sm:inline text-[11px] font-bold tracking-widest text-stone-500">
            {difficultyLabel}
          </span>
        </div>

        {/* ライフバー（3本）+ スコア */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5" aria-label={`ライフ ${lives} / ${MAX_LIVES}`}>
            {Array.from({ length: MAX_LIVES }).map((_, i) => (
              <span
                key={i}
                className={`block w-3.5 h-3.5 rotate-45 border transition-all ${
                  i < lives
                    ? "bg-red-500 border-red-200 shadow-[0_0_8px_rgba(239,68,68,0.65)]"
                    : "bg-transparent border-stone-700"
                }`}
              />
            ))}
          </div>
          <div className="text-right tabular-nums leading-none">
            <div className="text-sm font-black text-[#e6c989]">{score.toLocaleString()}</div>
            {combo > 1 && (
              <div className="text-[10px] font-black tracking-wider text-stone-200 mt-0.5">
                {combo} 連続
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 中央：迫ってくる単語ステージ（画面の主役） */}
      <main className="relative z-10 flex-1 w-full max-w-2xl mx-auto px-4 flex flex-col items-center justify-center">
        <div className="relative w-full flex-1 min-h-[240px] sm:min-h-[300px] flex flex-col items-center justify-center select-none">
          <div className="target-halo" aria-hidden="true" />

          {/* 最短のモード印（意味 / 類義 / 対義） */}
          <div className="mb-3 flex items-center gap-2">
            <span
              className={`px-2.5 py-0.5 text-[11px] font-black tracking-[0.22em] border ${
                isBoss
                  ? "border-red-400/80 bg-red-950/70 text-red-200"
                  : currentQuestion.type === "meaning"
                    ? "border-[#e6c989]/60 bg-black/50 text-[#e6c989]"
                    : "border-stone-400/60 bg-black/50 text-stone-200"
              }`}
            >
              {isBoss ? `最終・${modeCue}` : modeCue}
            </span>
          </div>

          {/* 迫ってくる単語本体 */}
          <div
            className={`relative flex items-center justify-center ${
              isDanger && phase === "question" ? "animate-word-tremble" : ""
            }`}
          >
            {currentQuestion.type === "fill_blank" ? (
              <p
                className="font-display-jp text-2xl sm:text-4xl font-bold text-center text-[#f4f1ea] leading-relaxed tracking-wider px-2"
                style={{
                  transform: `scale(${0.86 + Math.pow(elapsed, 1.35) * 0.24})`,
                  transition: phase === "question" ? "transform 70ms linear" : undefined,
                }}
              >
                {currentQuestion.prompt.split("{{blank}}").map((part, i, arr) => (
                  <span key={i}>
                    {part}
                    {i < arr.length - 1 && (
                      <span className="inline-block min-w-[4.2rem] mx-1 border-b-2 border-[#e6c989] text-transparent align-baseline">
                        空欄
                      </span>
                    )}
                  </span>
                ))}
              </p>
            ) : (
              <div
                className={`font-display-jp font-black tracking-[0.14em] leading-none whitespace-nowrap will-change-transform ${wordSizeClass} ${
                  phase === "attack_anim"
                    ? "animate-word-slashed"
                    : phase === "enemy_attack_anim"
                      ? "animate-word-impact"
                      : isDanger
                        ? "text-red-200"
                        : "text-[#f7f3ea]"
                }`}
                style={{
                  transform:
                    phase === "question"
                      ? `scale(${approachScale})`
                      : phase === "feedback"
                        ? "scale(1.08)"
                        : undefined,
                  opacity:
                    phase === "question"
                      ? wordOpacity
                      : phase === "feedback"
                        ? 0.32
                        : undefined,
                  textShadow: isBoss
                    ? "0 0 28px rgba(220,38,38,0.65), 0 8px 24px rgba(0,0,0,0.9)"
                    : isDanger
                      ? "0 0 24px rgba(239,68,68,0.6), 0 8px 20px rgba(0,0,0,0.9)"
                      : "0 10px 30px rgba(0,0,0,0.92), 0 0 18px rgba(230,201,137,0.16)",
                }}
              >
                {currentQuestion.targetWord}
              </div>
            )}

            {/* 正解時の斬撃ライン */}
            {phase === "attack_anim" && (
              <div
                className="pointer-events-none absolute w-[135%] h-2 bg-gradient-to-r from-transparent via-[#fff8e7] to-transparent shadow-[0_0_24px_#f5e6c2] animate-katana-slash"
                aria-hidden="true"
              />
            )}
          </div>

          {/* 撃破・被弾時の短い演出テキスト */}
          {phase === "attack_anim" && lastOutcome?.kind === "correct" && (
            <div className="pointer-events-none absolute bottom-4 right-2 sm:right-6 text-right">
              {lastOutcome.critical && (
                <div className="text-xs font-black tracking-[0.2em] text-[#e6c989]">
                  電光石火
                </div>
              )}
              <div className="text-2xl font-black text-[#f7f3ea] tabular-nums drop-shadow">
                +{lastOutcome.gain}
              </div>
            </div>
          )}

          {phase === "enemy_attack_anim" && (
            <div className="pointer-events-none absolute bottom-4 text-base sm:text-lg font-black tracking-[0.22em] text-red-400 drop-shadow">
              {lastOutcome?.kind === "timeout" ? "時間切れ" : "誤答"}
            </div>
          )}
        </div>

        {/* 極細タイマーゲージ（単語を邪魔せず緊張感だけ残す） */}
        <div className="w-full mb-2.5">
          <div className="w-full h-1.5 bg-stone-900 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-75 ${
                isDanger
                  ? "bg-red-500"
                  : ratio < 0.55
                    ? "bg-[#d4a84f]"
                    : isBoss
                      ? "bg-red-400"
                      : "bg-[#e6c989]"
              }`}
              style={{ width: `${ratio * 100}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] font-bold tabular-nums">
            <div className="flex gap-1" aria-hidden="true">
              {questions.map((q, idx) => (
                <span
                  key={q.id}
                  className={`block h-1 w-3.5 sm:w-5 ${
                    idx < index
                      ? "bg-[#e6c989]"
                      : idx === index
                        ? q.role === "boss"
                          ? "bg-red-400"
                          : "bg-stone-100"
                        : q.role === "boss"
                          ? "bg-red-950"
                          : "bg-stone-800"
                  }`}
                />
              ))}
            </div>
            <span className={isDanger ? "text-red-400" : "text-stone-400"}>
              {(remainingMs / 1000).toFixed(1)}s
            </span>
          </div>
        </div>
      </main>

      {/* 下部4択（シャープな横書き1列×4段・番号1〜4固定） */}
      <footer className="relative z-10 w-full max-w-2xl mx-auto px-4 pb-5">
        {phase === "feedback" ? (
          <button
            type="button"
            onClick={handleSkipFeedback}
            className="w-full text-left border-l-4 border-red-500 bg-[#121015]/95 px-4 py-3.5 cursor-pointer active:scale-[0.995]"
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-black tracking-widest text-red-400">
                {lastOutcome?.kind === "timeout" ? "時間切れ" : "正解"}
              </span>
              <span className="text-[11px] font-bold text-stone-500">タップ / Enter で次へ</span>
            </div>
            <div className="text-base sm:text-lg font-black text-[#f4f1ea] mb-1">
              <span className="font-display-jp">{currentQuestion.targetWord}</span>
              {currentQuestion.reading && (
                <span className="ml-1.5 text-xs font-normal text-stone-400">
                  （{currentQuestion.reading}）
                </span>
              )}
              <span className="mx-2 text-stone-600">—</span>
              <span className="text-[#e6c989]">{correctChoice?.text}</span>
              {correctChoice?.reading && (
                <span className="ml-1 text-xs font-normal text-stone-400">
                  （{correctChoice.reading}）
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
              {currentQuestion.explanation}
            </p>
          </button>
        ) : (
          <div className="flex flex-col gap-1.5">
            {currentQuestion.choices.map((choice, idx) => {
              const isSelected = selectedChoiceId === choice.id;
              const isAnswer = choice.id === currentQuestion.answerId;
              let stateClass =
                "border-stone-700/90 bg-[#121218]/92 hover:border-[#e6c989] hover:bg-[#1c1a22] text-[#f4f1ea]";

              if (phase === "attack_anim" && isAnswer) {
                stateClass = "border-[#e6c989] bg-[#302819] text-[#fff8e7]";
              } else if (phase === "enemy_attack_anim") {
                if (isAnswer) {
                  stateClass = "border-[#e6c989] bg-[#2a2316] text-[#fff8e7]";
                } else if (isSelected) {
                  stateClass = "border-red-500 bg-red-950/85 text-red-100";
                } else {
                  stateClass = "border-stone-900 bg-black/45 text-stone-600";
                }
              }

              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={phase !== "question" || paused}
                  onClick={() => handleAnswer(choice.id)}
                  className={`w-full min-h-[48px] px-3.5 py-2 flex items-center gap-3.5 text-left border-l-4 border-y border-r transition-colors cursor-pointer active:scale-[0.995] disabled:cursor-default ${stateClass}`}
                >
                  <span className="shrink-0 w-6 h-6 flex items-center justify-center border border-stone-600 bg-black/50 text-xs font-black text-[#e6c989] tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="text-[15px] sm:text-base font-bold tracking-wide leading-snug">
                    {choice.text}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </footer>

      {/* タブ復帰時の一時停止 */}
      {paused && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-4">
          <div className="w-full max-w-xs border border-[#e6c989]/60 bg-[#121116] p-6 text-center">
            <h2 className="font-display-jp text-xl font-black tracking-widest text-[#f4f1ea] mb-2">
              一時停止
            </h2>
            <p className="text-xs text-stone-400 mb-5 tabular-nums">
              残り {(remainingMs / 1000).toFixed(1)} 秒から再開
            </p>
            <button
              type="button"
              onClick={() => {
                pausedRef.current = false;
                lastTickRef.current = performance.now();
                setPaused(false);
              }}
              className="w-full py-2.5 text-sm font-black tracking-widest bg-[#e6c989] hover:bg-[#f0d8a1] text-stone-950 cursor-pointer"
            >
              再開する
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
