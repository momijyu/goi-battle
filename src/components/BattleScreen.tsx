import { useCallback, useEffect, useRef, useState } from "react";
import { setBgmMood, setBgmPaused } from "../lib/bgm";
import {
  getQuestionTimeLimitMs,
  getQuestionWaveKey,
  pickReplacementQuestion,
  reshuffleQuestionChoices,
  type QuestionWaveKey,
} from "../lib/questions";
import {
  isSoundEnabled,
  onSoundEnabledChange,
  playAttackHit,
  playCountdownTick,
  playCutin,
  playMiss,
  playTap,
  setSoundEnabled,
  unlockAudio,
} from "../lib/sound";
import {
  loadRecentQuestionIds,
  recordMistake,
  recordRecentQuestionIds,
} from "../lib/storage";
import type { Question, StageMeta } from "../types/question";
import { AttackBurstCanvas } from "./AttackBurstCanvas";
import { EnemySprite } from "./EnemySprite";

export const MAX_LIVES = 3;
const CUTIN_AUTO_MS = 1150;
const HITSTOP_MS = 50;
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

export interface AnsweredEntry {
  question: Question;
  result: "correct" | "wrong" | "timeout";
}

export interface BattleOutcome {
  cleared: boolean;
  score: number;
  maxCombo: number;
  correctCount: number;
  defeatedCount: number;
  enemyTotal: number;
  livesLeft: number;
  mistakes: { question: Question; reason: "wrong" | "timeout" }[];
  answered: AnsweredEntry[];
  sessionIds: string[];
}

interface BattleScreenProps {
  stage: StageMeta;
  difficultyLabel: string;
  defaultTimeLimitMs: number;
  questions: Question[];
  stagePool: Question[];
  onFinish: (outcome: BattleOutcome) => void;
  onExit: () => void;
  onQuestionCorrect?: (questionId: string) => void;
  skipRecentHistory?: boolean;
}

export function BattleScreen({
  stage,
  difficultyLabel,
  defaultTimeLimitMs,
  questions,
  stagePool,
  onFinish,
  onExit,
  onQuestionCorrect,
  skipRecentHistory = false,
}: BattleScreenProps) {
  const [queue, setQueue] = useState<Question[]>(() => questions);
  const [attemptSeq, setAttemptSeq] = useState(0);
  const [isRetryTurn, setIsRetryTurn] = useState(false);
  const [phase, setPhase] = useState<BattlePhase>("cutin");
  const [lives, setLives] = useState(MAX_LIVES);
  const [score, setScore] = useState(0);
  const [displayScore, setDisplayScore] = useState(0);
  const [scoreBumpKey, setScoreBumpKey] = useState(0);
  const [combo, setCombo] = useState(0);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [lastOutcome, setLastOutcome] = useState<{
    kind: "correct" | "wrong" | "timeout";
    gain?: number;
    critical?: boolean;
    speedTier?: "normal" | "fast" | "godspeed";
    comboAtHit?: number;
    bossDefeated?: boolean;
  } | null>(null);
  const [remainingMs, setRemainingMs] = useState(() =>
    questions[0] ? getQuestionTimeLimitMs(questions[0], defaultTimeLimitMs) : defaultTimeLimitMs,
  );
  const [paused, setPaused] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const [flashKind, setFlashKind] = useState<"hit" | "damage" | null>(null);
  const [hitstop, setHitstop] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  const currentQuestion = queue[0];
  const timeLimitMs = currentQuestion
    ? getQuestionTimeLimitMs(currentQuestion, defaultTimeLimitMs)
    : defaultTimeLimitMs;

  // 二重発火・クロージャ古さ・誤爆防止用の ref
  const phaseRef = useRef<BattlePhase>("cutin");
  const pausedRef = useRef(false);
  const pausedFromPhaseRef = useRef<BattlePhase | null>(null);
  const phaseEnteredAtRef = useRef<number>(performance.now());
  const remainingRef = useRef<number>(timeLimitMs);
  const lastTickRef = useRef<number>(performance.now());
  const timersRef = useRef<number[]>([]);
  const livesRef = useRef(MAX_LIVES);
  const scoreRef = useRef(0);
  const displayScoreRef = useRef(0);
  const comboRef = useRef(0);
  const maxComboRef = useRef(0);
  const correctRef = useRef(0);
  const defeatedNormalRef = useRef(0);
  const usedIdsRef = useRef<Set<string>>(new Set(questions.map((q) => q.id)));
  const queueRef = useRef<Question[]>(questions);
  const lastWarnSecRef = useRef<number | null>(null);
  const mistakesRef = useRef<{ question: Question; reason: "wrong" | "timeout" }[]>([]);
  const answeredRef = useRef<AnsweredEntry[]>([]);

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

  // スコアのカウントアップ表示（増えた手応えを出す）
  useEffect(() => {
    const startVal = displayScoreRef.current;
    const diff = score - startVal;
    if (diff === 0) return;
    const duration = 260;
    const startTime = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(startVal + diff * eased);
      displayScoreRef.current = val;
      setDisplayScore(val);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [score]);

  // 開始時の最初のカットイン
  useEffect(() => {
    if (questions.length === 0) return;
    playCutin(questions[0].role === "boss");
    schedule(() => {
      if (phaseRef.current === "cutin") {
        lastTickRef.current = performance.now();
        setPhaseSafe("question");
      }
    }, CUTIN_AUTO_MS);
  }, [questions, schedule, setPhaseSafe]);

  // バトル状態に応じて BGM を切り替え（通常 / ZONE / ボス）＆一時停止連動
  useEffect(() => {
    const q = queue[0];
    if (!q) return;
    const mood = q.role === "boss" ? "boss" : combo >= 5 ? "zone" : "battle";
    setBgmMood(mood);
  }, [combo, queue]);

  useEffect(() => {
    setBgmPaused(paused || confirmExit);
    return () => setBgmPaused(false);
  }, [confirmExit, paused]);

  // 他の画面で切り替えた音設定をリアルタイムに反映
  useEffect(() => onSoundEnabledChange(setSoundOn), []);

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
      const normalTotalCount = questions.filter((q) => q.role !== "boss").length;
      const hasBossInStage = questions.some((q) => q.role === "boss");
      const totalEnemies = normalTotalCount + (hasBossInStage ? 1 : 0);
      const defeated = cleared ? totalEnemies : defeatedNormalRef.current;
      onFinish({
        cleared,
        score: scoreRef.current,
        maxCombo: maxComboRef.current,
        correctCount: correctRef.current,
        defeatedCount: defeated,
        enemyTotal: totalEnemies,
        livesLeft: livesRef.current,
        mistakes: mistakesRef.current,
        answered: answeredRef.current,
        sessionIds: questions.map((q) => q.id),
      });
    },
    [clearScheduledTimers, onFinish, questions],
  );

  const advanceNext = useCallback(
    (wasCorrect: boolean) => {
      clearScheduledTimers();
      if (livesRef.current <= 0) {
        finishBattle(false);
        return;
      }

      const prevQueue = queueRef.current;
      const current = prevQueue[0];
      if (!current) {
        finishBattle(true);
        return;
      }

      const prevWave = getQuestionWaveKey(current);
      let nextQueue: Question[];

      if (wasCorrect) {
        // 正解して倒したときだけ次へ進む
        nextQueue = prevQueue.slice(1);
        if (nextQueue.length === 0) {
          finishBattle(true);
          return;
        }
      } else {
        // 誤答・時間切れ時は同じ敵（進行位置）に留まり、別問題へ差し替える
        const recentIds = loadRecentQuestionIds(stage.stageId);
        const replacement = pickReplacementQuestion(
          stagePool,
          current,
          usedIdsRef.current,
          recentIds,
        );
        if (replacement) {
          usedIdsRef.current.add(replacement.id);
          if (!skipRecentHistory) {
            recordRecentQuestionIds(stage.stageId, [replacement.id]);
          }
          nextQueue = [replacement, ...prevQueue.slice(1)];
        } else {
          // 予備問題がない小規模プールでは、同じ陣の最後尾へ回して別問題から再挑戦
          const rest = prevQueue.slice(1);
          const sameWaveEnd = rest.findIndex((q) => getQuestionWaveKey(q) !== prevWave);
          const insertAt = sameWaveEnd === -1 ? rest.length : sameWaveEnd;
          const retryCopy = reshuffleQuestionChoices(current);
          nextQueue = [...rest.slice(0, insertAt), retryCopy, ...rest.slice(insertAt)];
        }
      }

      queueRef.current = nextQueue;
      const nextQuestion = nextQueue[0];
      const nextWave = getQuestionWaveKey(nextQuestion);
      const nextLimit = getQuestionTimeLimitMs(nextQuestion, defaultTimeLimitMs);
      remainingRef.current = nextLimit;
      lastTickRef.current = performance.now();
      lastWarnSecRef.current = null;
      setQueue(nextQueue);
      setAttemptSeq((s) => s + 1);
      setIsRetryTurn(!wasCorrect);
      setSelectedChoiceId(null);
      setLastOutcome(null);
      setFlashKind(null);
      setHitstop(false);
      setRemainingMs(nextLimit);

      if (wasCorrect && prevWave !== nextWave) {
        playCutin(nextQuestion.role === "boss");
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
    },
    [clearScheduledTimers, defaultTimeLimitMs, finishBattle, schedule, setPhaseSafe, stagePool],
  );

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
      answeredRef.current = [...answeredRef.current, { question: currentQuestion, result: reason }];
      setLastOutcome({ kind: reason });
      playMiss(reason === "timeout");

      schedule(() => {
        setFlashKind(null);
        setPhaseSafe("feedback");
      }, ENEMY_ANIM_MS);
    },
    [clearScheduledTimers, currentQuestion, schedule, setPhaseSafe],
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
      setHitstop(true);

      const ratio = Math.max(0, Math.min(1, remainingRef.current / timeLimitMs));
      const nextCombo = comboRef.current + 1;
      const nextMaxCombo = Math.max(maxComboRef.current, nextCombo);
      const speedTier: "normal" | "fast" | "godspeed" =
        ratio >= 0.78 ? "godspeed" : ratio >= 0.6 ? "fast" : "normal";
      const critical = speedTier !== "normal";
      const speedBonus = Math.round(ratio * 150);
      const comboBonus = Math.min(nextCombo - 1, 10) * 25;
      const bossBonus = currentQuestion.role === "boss" ? 250 : 0;
      const tierMult = speedTier === "godspeed" ? 2.5 : speedTier === "fast" ? 2 : 1;
      const gain = Math.round((100 + speedBonus + comboBonus + bossBonus) * tierMult);

      comboRef.current = nextCombo;
      maxComboRef.current = nextMaxCombo;
      correctRef.current += 1;
      answeredRef.current = [...answeredRef.current, { question: currentQuestion, result: "correct" }];
      onQuestionCorrect?.(currentQuestion.id);
      if (currentQuestion.role !== "boss") {
        defeatedNormalRef.current += 1;
      }
      scoreRef.current += gain;

      const nextBossRemaining = queueRef.current.filter((q) => q.role === "boss").length;
      const bossDefeated = currentQuestion.role === "boss" && nextBossRemaining <= 1;

      setCombo(nextCombo);
      setScore(scoreRef.current);
      setScoreBumpKey((k) => k + 1);
      setLastOutcome({
        kind: "correct",
        gain,
        critical,
        speedTier,
        comboAtHit: nextCombo,
        bossDefeated,
      });

      // 極短ヒットストップ（50ms）後にフラッシュ＋花火バースト＋斬撃SEを解放
      schedule(() => {
        setHitstop(false);
        setFlashKind("hit");
        setBurstKey((k) => k + 1);
        playAttackHit(nextCombo, speedTier, currentQuestion.role === "boss", bossDefeated);
      }, HITSTOP_MS);

      schedule(() => {
        setFlashKind(null);
        advanceNext(true);
      }, (bossDefeated ? ATTACK_ANIM_MS + 140 : ATTACK_ANIM_MS) + HITSTOP_MS);
    },
    [
      advanceNext,
      clearScheduledTimers,
      currentQuestion,
      handleWrongOrTimeout,
      onQuestionCorrect,
      schedule,
      setPhaseSafe,
      timeLimitMs,
    ],
  );

  const handleSkipFeedback = useCallback(() => {
    if (phaseRef.current !== "feedback") return;
    if (performance.now() - phaseEnteredAtRef.current < INPUT_GUARD_MS) return;
    advanceNext(false);
  }, [advanceNext]);

  const openExitConfirm = useCallback(() => {
    const cur = phaseRef.current;
    pausedFromPhaseRef.current = cur;
    pausedRef.current = true;
    setPaused(true);
    setConfirmExit(true);
    if (cur === "cutin" || cur === "feedback" || cur === "attack_anim" || cur === "enemy_attack_anim") {
      clearScheduledTimers();
    }
  }, [clearScheduledTimers]);

  const closeExitConfirm = useCallback(() => {
    const prev = pausedFromPhaseRef.current;
    pausedFromPhaseRef.current = null;
    pausedRef.current = false;
    setConfirmExit(false);
    setPaused(false);
    lastTickRef.current = performance.now();

    if (prev === "cutin") {
      schedule(() => {
        if (phaseRef.current === "cutin" && !pausedRef.current) {
          lastTickRef.current = performance.now();
          setPhaseSafe("question");
        }
      }, CUTIN_AUTO_MS);
    } else if (prev === "feedback") {
      // 誤答解説は手動送りのためタイマー再起動は不要
    } else if (prev === "attack_anim") {
      setHitstop(false);
      setFlashKind(null);
      advanceNext(true);
    } else if (prev === "enemy_attack_anim") {
      setFlashKind(null);
      setPhaseSafe("feedback");
    }
  }, [advanceNext, schedule, setPhaseSafe]);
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
      // 描画遅延時でも実経過時間で正確に減算する（タブ非表示時は paused で停止）
      const dt = Math.max(0, now - lastTickRef.current);
      lastTickRef.current = now;
      const next = Math.max(0, remainingRef.current - dt);
      remainingRef.current = next;
      setRemainingMs(next);

      if (next > 0 && next <= TIMER_WARNING_MS) {
        const sec = Math.ceil(next / 1000);
        if (lastWarnSecRef.current !== sec) {
          lastWarnSecRef.current = sec;
          playCountdownTick(sec);
        }
      }

      if (next <= 0) {
        handleWrongOrTimeout("timeout", null);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [currentQuestion, handleWrongOrTimeout, paused, phase]);

  // キーボード操作（1〜4キー / テンキー / Enter・Spaceで解説スキップ）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (confirmExit) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeExitConfirm();
        }
        return;
      }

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
  }, [closeExitConfirm, confirmExit, currentQuestion, handleAnswer, handleSkipCutin, handleSkipFeedback]);

  if (!currentQuestion) return null;

  const ratio = Math.max(0, Math.min(1, remainingMs / timeLimitMs));
  const elapsed = 1 - ratio;
  const showWarningTimer = remainingMs <= TIMER_WARNING_MS && phase === "question";
  const warningRatio = Math.max(0, Math.min(1, remainingMs / TIMER_WARNING_MS));
  const isDanger = showWarningTimer;
  const isBoss = currentQuestion.role === "boss";
  const normalTotal = questions.filter((q) => q.role !== "boss").length;
  const bossHpMax = questions.filter((q) => q.role === "boss").length;
  const enemyTotal = normalTotal + (bossHpMax > 0 ? 1 : 0);
  const bossRemainingBeforeHit = queue.filter((q) => q.role === "boss").length;
  const bossHpDisplay =
    isBoss && phase === "attack_anim" && !hitstop
      ? Math.max(0, bossRemainingBeforeHit - 1)
      : bossRemainingBeforeHit;

  // 正解して倒した数だけ進める（handleAnswer で既に +1 済みのため二重加算しない）
  const baseDefeated = isBoss ? normalTotal : Math.min(normalTotal, defeatedNormalRef.current);
  const defeatedCount =
    phase === "attack_anim" && !hitstop
      ? isBoss
        ? bossHpDisplay === 0
          ? enemyTotal
          : normalTotal
        : baseDefeated
      : phase === "attack_anim" && hitstop && !isBoss
        ? Math.max(0, baseDefeated - 1)
        : baseDefeated;
  const currentEnemyNum = Math.min(
    enemyTotal,
    defeatedCount +
      (phase === "attack_anim" && !hitstop && (!isBoss || bossHpDisplay === 0) ? 0 : 1),
  );
  const remainingEnemies = Math.max(0, enemyTotal - defeatedCount);
  // 撃破アニメーション中は直前に倒した敵をそのまま表示し続ける
  const enemySlotIndex = isBoss
    ? normalTotal
    : Math.max(0, defeatedNormalRef.current - (phase === "attack_anim" ? 1 : 0));
  const inZone = combo >= 5;
  const waveKey = getQuestionWaveKey(currentQuestion);
  const waveMeta = WAVE_META[waveKey];
  const correctChoice = currentQuestion.choices.find((c) => c.id === currentQuestion.answerId);

  const enemyAnimState =
    phase === "attack_anim"
      ? isBoss && bossRemainingBeforeHit > 1
        ? "damaged"
        : "hit"
      : phase === "enemy_attack_anim"
        ? "lunge"
        : "idle";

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
    ? bossHpMax >= 2
      ? `${bossHpMax}撃で撃破 / ${waveMeta.sub}`
      : `${typeBadge} / ${waveMeta.sub}`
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
      data-zone={inZone ? "true" : "false"}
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

      {/* 上部HUD（スマホ360pxでも絶対に折り返さない2段整理） */}
      <header className="relative z-10 w-full max-w-2xl mx-auto px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openExitConfirm}
              className="game-btn-ghost px-2.5 py-1 text-xs font-black whitespace-nowrap cursor-pointer"
            >
              やめる
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !soundOn;
                setSoundEnabled(next);
                setSoundOn(next);
                if (next) {
                  unlockAudio();
                  playTap();
                }
              }}
              aria-label={soundOn ? "効果音をオフにする" : "効果音をオンにする"}
              className="game-btn-ghost px-2 py-1 text-[11px] font-black whitespace-nowrap cursor-pointer"
            >
              {soundOn ? "音ON" : "消音"}
            </button>
          </div>

          {/* ライフ3 & スコア・コンボ */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-0.5" aria-label={`ライフ ${lives} / ${MAX_LIVES}`}>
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
            <div className="text-right tabular-nums leading-tight whitespace-nowrap min-w-[54px]">
              <div
                key={scoreBumpKey}
                className={`text-sm font-black text-amber-300 ${scoreBumpKey > 0 ? "animate-hud-bump" : ""}`}
              >
                {displayScore.toLocaleString()}
              </div>
              <div
                className={`text-[10px] font-black tracking-wider ${
                  inZone
                    ? "text-yellow-300 animate-pulse"
                    : combo >= 3
                      ? "text-sky-300"
                      : "text-slate-300"
                }`}
              >
                {inZone ? `ZONE ×${combo}` : combo > 0 ? `${combo} COMBO` : "0 COMBO"}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-bold text-sky-300">
            {difficultyLabel} / {stage.title}
          </span>
          <span className="shrink-0 whitespace-nowrap font-black tabular-nums text-white">
            {remainingEnemies === 0 ? (
              <span className="text-yellow-300">{enemyTotal}体 撃破!</span>
            ) : isBoss ? (
              <span className="text-rose-300">最終 {currentEnemyNum} / {enemyTotal} 体目</span>
            ) : (
              <>
                {defeatedCount} <span className="text-slate-400 font-semibold">/ {enemyTotal} 体</span>
                <span className="ml-1 text-[10px] font-bold text-slate-400">
                  (あと{remainingEnemies})
                </span>
              </>
            )}
          </span>
        </div>

        {/* 進行ゲージ（敵10体分：通常9体＋ボス1体＝計10マス、ボス枠はHP2で半分→全点灯） */}
        <div className="w-full flex gap-1 mt-2" aria-hidden="true">
          {questions
            .filter((q) => q.role !== "boss")
            .map((q, idx) => {
              const qWave = WAVE_META[getQuestionWaveKey(q)];
              return (
                <div
                  key={q.id}
                  className={`h-1.5 flex-1 rounded-sm ${
                    idx < defeatedCount
                      ? qWave.pipDoneClass
                      : idx === defeatedCount && !isBoss
                        ? `${qWave.pipActiveClass} ring-1 ring-white/80`
                        : "bg-slate-800/90"
                  }`}
                />
              );
            })}
          {bossHpMax > 0 && (
            <div
              className={`h-1.5 flex-[1.5] rounded-sm overflow-hidden bg-rose-950 ${
                isBoss ? "ring-1 ring-rose-300/90" : ""
              }`}
            >
              <div
                className="h-full bg-rose-400 transition-all duration-200"
                style={{
                  width: `${
                    bossHpMax > 0 ? ((bossHpMax - bossHpDisplay) / bossHpMax) * 100 : 0
                  }%`,
                }}
              />
            </div>
          )}
        </div>
      </header>

      {/* 敵＋お題（重ね表示）と4択を画面中央寄りにまとめる */}
      <main className="relative z-10 flex-1 w-full max-w-2xl mx-auto px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center justify-center select-none">
        {/* ボスHPバー（通常フローに置いて頭上バッジと重ならないようにする） */}
        {isBoss && bossHpMax >= 2 && (
          <div className="mb-1.5 flex items-center gap-2 pointer-events-none">
            <span className="text-[11px] font-black tracking-widest text-rose-300 drop-shadow">
              BOSS HP
            </span>
            <div className="flex gap-1.5">
              {Array.from({ length: bossHpMax }).map((_, i) => (
                <span
                  key={i}
                  className={`block w-12 h-2.5 border rounded-[2px] transition-all duration-200 ${
                    i < bossHpDisplay
                      ? "bg-gradient-to-r from-rose-500 to-amber-300 border-rose-200 shadow-[0_0_8px_rgba(244,63,94,0.75)]"
                      : "bg-slate-950/80 border-slate-700"
                  }`}
                />
              ))}
            </div>
          </div>
        )}

        {/* 敵にお題を重ねたバトルステージ */}
        <div className="relative w-full h-[210px] sm:h-[250px] flex items-center justify-center">
          {/* 敵スプライト（倒すまで同じ敵が留まり、ボスはHP2を削り切るまで踏みとどまる） */}
          <div
            key={isBoss ? "boss-enemy" : `enemy-slot-${enemySlotIndex}`}
            className={`scale-110 sm:scale-125 opacity-90 flex items-center justify-center ${
              phase === "question" &&
              !isRetryTurn &&
              !(isBoss && bossRemainingBeforeHit < bossHpMax)
                ? "animate-enemy-enter"
                : ""
            } ${hitstop ? "hitstop-freeze" : ""}`}
          >
            <EnemySprite
              index={enemySlotIndex}
              isBoss={isBoss}
              bossEnemyId={stage.bossEnemyId}
              animState={hitstop ? "idle" : enemyAnimState}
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

          {/* お題（敵に重ねて迫ってくる表示・真後ろに薄い暗幕を敷いて明るい敵の上でも読めるようにする） */}
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pt-5 pointer-events-none">
            <div
              className="relative flex items-center justify-center px-6 py-2"
              style={{
                background:
                  phase === "attack_anim"
                    ? undefined
                    : "radial-gradient(ellipse at center, rgba(2, 6, 23, 0.72) 0%, rgba(2, 6, 23, 0.34) 55%, rgba(2, 6, 23, 0) 78%)",
              }}
            >
              <div className={isDanger && phase === "question" ? "animate-word-tremble" : ""}>
              {currentQuestion.type === "fill_blank" ? (
                <p
                  key={`word-${attemptSeq}`}
                  className={`max-w-[90vw] sm:max-w-[32rem] text-lg sm:text-2xl font-black text-center leading-relaxed tracking-wide px-4 py-2 rounded-[4px] will-change-transform ${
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
                        ? `scale(${0.94 + Math.pow(elapsed, 1.3) * 0.08})`
                        : phase === "feedback"
                          ? "scale(1.0)"
                          : undefined,
                    opacity:
                      phase === "question"
                        ? wordOpacity
                        : phase === "feedback"
                          ? 0.35
                          : undefined,
                    background: "rgba(2, 6, 23, 0.62)",
                    textShadow: "0 2px 10px rgba(0,0,0,0.95), 0 0 18px rgba(0,0,0,0.85)",
                  }}
                >
                  {currentQuestion.prompt.split("{{blank}}").map((part, i, arr) => (
                    <span key={i}>
                      {part}
                      {i < arr.length - 1 && (
                        <span
                          aria-label="空欄"
                          className={`inline-block w-[3.4rem] h-[1.15em] mx-1 border-b-[3px] rounded-t-[2px] align-middle -translate-y-[0.08em] ${
                            isBoss
                              ? "border-rose-300 bg-rose-950/55"
                              : "border-emerald-300 bg-emerald-950/55"
                          }`}
                        />
                      )}
                    </span>
                  ))}
                </p>
              ) : (
                <div
                  key={`word-${attemptSeq}`}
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
          </div>

          {/* ドット火花パーティクル（Canvas 2D） */}
          <AttackBurstCanvas
            burstKey={burstKey}
            wave={waveKey}
            critical={Boolean(lastOutcome?.critical)}
            isBoss={isBoss}
          />

          {/* 衝撃波・閃光・クロス斬撃エフェクト（ヒットストップ解除と同時に解放） */}
          {phase === "attack_anim" && !hitstop && (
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

          {/* 連撃コールアウト（2コンボ以上は敵の左にデカく跳ねさせる） */}
          {phase === "attack_anim" && !hitstop && (lastOutcome?.comboAtHit ?? 0) >= 2 && (
            <div className="pointer-events-none absolute top-4 left-2 sm:left-10 text-left animate-combo-pop z-30">
              <div
                className={`text-3xl sm:text-4xl font-black italic tabular-nums leading-none ${
                  (lastOutcome?.comboAtHit ?? 0) >= 5 ? "text-yellow-300" : "text-sky-300"
                }`}
                style={{
                  textShadow:
                    (lastOutcome?.comboAtHit ?? 0) >= 5
                      ? "0 0 18px rgba(250,204,21,0.85), 0 3px 0 #713f12"
                      : "0 0 14px rgba(56,189,248,0.8), 0 3px 0 #0c4a6e",
                }}
              >
                {lastOutcome?.comboAtHit}
              </div>
              <div className="text-[10px] font-black tracking-[0.22em] text-white drop-shadow">
                {(lastOutcome?.comboAtHit ?? 0) >= 5 ? "ZONE!" : "COMBO!"}
              </div>
            </div>
          )}

          {/* ダメージ / スコアポップ（速度別に 快撃 / 電光石火 / 神速） */}
          {phase === "attack_anim" && !hitstop && lastOutcome?.kind === "correct" && (
            <div className="pointer-events-none absolute top-0 right-2 sm:right-10 text-right animate-score-pop z-30">
              <div
                className={`text-xs font-black tracking-[0.2em] drop-shadow ${
                  isBoss
                    ? "text-rose-300"
                    : lastOutcome.speedTier === "godspeed"
                      ? "text-yellow-200"
                      : lastOutcome.speedTier === "fast"
                        ? "text-amber-300"
                        : "text-cyan-200"
                }`}
              >
                {isBoss
                  ? lastOutcome.bossDefeated
                    ? "BOSS 撃破!"
                    : `あと ${Math.max(1, bossRemainingBeforeHit - 1)} 撃!`
                  : lastOutcome.speedTier === "godspeed"
                    ? "神速!!"
                    : lastOutcome.speedTier === "fast"
                      ? "電光石火!"
                      : "快撃!"}
              </div>
              <div
                className="text-3xl sm:text-4xl font-black text-white tabular-nums"
                style={{
                  textShadow:
                    lastOutcome.speedTier === "godspeed" || lastOutcome.critical
                      ? "0 0 20px rgba(253,224,71,0.95), 0 3px 0 #713f12"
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
                <span className="text-[11px] font-bold text-slate-400">
                  タップ<span className="hidden sm:inline"> / Enter </span>で次へ
                </span>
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
                    key={`${attemptSeq}-${choice.id}`}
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
                タップ<span className="hidden sm:inline"> / Enter </span>でスキップ
              </div>
            </div>
          </div>
        </button>
      )}

      {/* 終了確認モーダル（誤タップでの途中終了を防止） */}
      {confirmExit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
          <div className="w-full max-w-xs border-2 border-slate-500 bg-slate-900 p-5 rounded-[3px] shadow-[0_6px_0_#020617] text-center">
            <h2 className="text-lg font-black text-white mb-2">バトルをやめますか？</h2>
            <p className="text-xs text-slate-300 mb-4 leading-relaxed">
              ここまでの進行とスコアは破棄されます。
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={closeExitConfirm}
                className="game-btn-primary flex-1 py-2.5 text-sm font-black cursor-pointer"
              >
                続ける
              </button>
              <button
                type="button"
                onClick={onExit}
                className="game-btn-danger flex-1 py-2.5 text-sm font-black cursor-pointer"
              >
                やめる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* タブ復帰時の一時停止オーバーレイ */}
      {paused && !confirmExit && (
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
