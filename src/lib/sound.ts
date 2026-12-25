const SOUND_ENABLED_KEY = "goi-battle:sound-enabled:v1";

let audioCtx: AudioContext | null = null;
let soundEnabled = readInitialSoundEnabled();
const soundListeners = new Set<(enabled: boolean) => void>();

function readInitialSoundEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SOUND_ENABLED_KEY);
    if (raw === null) return true;
    return raw === "true";
  } catch {
    return true;
  }
}

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
  try {
    window.localStorage.setItem(SOUND_ENABLED_KEY, String(enabled));
  } catch {
    // ストレージ不可時はメモリ上だけ反映
  }
  soundListeners.forEach((fn) => fn(enabled));
}

export function onSoundEnabledChange(listener: (enabled: boolean) => void): () => void {
  soundListeners.add(listener);
  return () => soundListeners.delete(listener);
}

export function getAudioContext(): AudioContext | null {
  return getContext();
}

function getContext(): AudioContext | null {
  if (!soundEnabled || typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

/** 最初のタップ／キー入力で iOS Safari の AudioContext ロックを解除する */
export function unlockAudio(): void {
  void getContext();
}

function playTone(
  ctx: AudioContext,
  freq: number,
  endFreq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0,
): void {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(gainPeak, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function playNoise(ctx: AudioContext, duration: number, filterFreq: number, gainPeak: number, delay = 0): void {
  const start = ctx.currentTime + delay;
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(filterFreq, start);
  filter.Q.setValueAtTime(1.2, start);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(start);
  src.stop(start + duration + 0.02);
}

export function playTap(): void {
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, 560, 420, 0.05, "triangle", 0.09);
}

export function playCutin(isBoss: boolean): void {
  const ctx = getContext();
  if (!ctx) return;
  playNoise(ctx, 0.18, isBoss ? 520 : 1200, isBoss ? 0.14 : 0.09);
  if (isBoss) {
    playTone(ctx, 110, 68, 0.28, "sawtooth", 0.11);
    playTone(ctx, 165, 98, 0.28, "triangle", 0.09, 0.03);
  } else {
    playTone(ctx, 320, 620, 0.14, "triangle", 0.07);
  }
}

export function playCountdownTick(secondsLeft: number): void {
  const ctx = getContext();
  if (!ctx) return;
  const freq = secondsLeft <= 1 ? 980 : secondsLeft <= 2 ? 840 : 680;
  playTone(ctx, freq, freq * 0.92, 0.07, "square", 0.05);
}

/**
 * 正解の斬撃＋コンボ上昇音（コンボが伸びるほど音程が上がって気持ちよくなる）
 */
export function playAttackHit(
  combo: number,
  speedTier: "normal" | "fast" | "godspeed",
  isBoss: boolean,
  bossDefeated: boolean,
): void {
  const ctx = getContext();
  if (!ctx) return;

  // シャッと斬る音
  playNoise(ctx, 0.14, speedTier === "godspeed" ? 2600 : 1900, 0.16);
  // 重みのあるヒット音
  playTone(ctx, isBoss ? 180 : 240, 75, 0.12, "triangle", 0.16);

  // コンボに応じてペンタトニック気味に上昇
  const semitones = Math.min(combo - 1, 10);
  const baseFreq = 440 * Math.pow(2, semitones / 12);
  playTone(ctx, baseFreq, baseFreq * 1.02, 0.16, "triangle", 0.12, 0.03);

  if (speedTier === "fast" || speedTier === "godspeed") {
    playTone(ctx, baseFreq * 1.5, baseFreq * 1.5, 0.2, "sine", 0.11, 0.06);
  }
  if (speedTier === "godspeed") {
    playTone(ctx, baseFreq * 2, baseFreq * 2.02, 0.24, "sine", 0.1, 0.09);
  }
  if (bossDefeated) {
    playNoise(ctx, 0.36, 680, 0.2, 0.04);
    playTone(ctx, 523.25, 523.25, 0.28, "triangle", 0.12, 0.08);
    playTone(ctx, 659.25, 659.25, 0.32, "triangle", 0.12, 0.15);
    playTone(ctx, 783.99, 783.99, 0.42, "triangle", 0.14, 0.22);
  }
}

export function playMiss(isTimeout: boolean): void {
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, isTimeout ? 190 : 220, 92, 0.26, "sawtooth", 0.11);
  playTone(ctx, 130, 70, 0.28, "triangle", 0.12, 0.04);
  playNoise(ctx, 0.15, 420, 0.12);
}

export function playStampLand(): void {
  const ctx = getContext();
  if (!ctx) return;
  // ドンッとハンコを押す音
  playTone(ctx, 150, 52, 0.18, "triangle", 0.22);
  playNoise(ctx, 0.08, 900, 0.1);
}

export function playResultFanfare(rank: "S" | "A" | "B" | "C"): void {
  const ctx = getContext();
  if (!ctx) return;
  if (rank === "C") {
    // Dマイナーの静かな下降ファンファーレ（敗北BGMへ自然に接続）
    playTone(ctx, 349.23, 329.63, 0.24, "triangle", 0.14, 0.14);
    playTone(ctx, 293.66, 220, 0.42, "triangle", 0.14, 0.36);
    return;
  }
  // Dメジャーの凱旋ファンファーレ（勝利BGMへ自然に接続）
  const notes =
    rank === "S"
      ? [587.33, 739.99, 880, 1174.66]
      : rank === "A"
        ? [587.33, 739.99, 880]
        : [440, 554.37, 587.33];
  notes.forEach((n, idx) => {
    playTone(ctx, n, n, 0.26 + idx * 0.04, "triangle", 0.11, 0.18 + idx * 0.085);
  });
}
