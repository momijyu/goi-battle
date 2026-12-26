import { getAudioContext, isSoundEnabled, onSoundEnabledChange } from "./sound";

export type BgmMood = "title" | "battle" | "zone" | "boss" | "victory" | "defeat" | "off";

const BGM_ENABLED_KEY = "goi-battle:bgm-enabled:v1";

// MIDIノート番号 → 周波数
function midiToFreq(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

interface Pattern {
  bpm: number;
  bass: (number | null)[];
  lead: (number | null)[];
  arp: (number | null)[];
  kick: number[];
  hat: number[];
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  filterCutoff: number;
  volume: number;
}

// 16ステップ (1小節) を2〜4小節分ループして飽きさせないレトロ・アーケード譜面
// 調性: D minor (D4=62, E4=64, F4=65, G4=67, A4=69, Bb4=70, C5=72, D5=74)
const PATTERNS: Record<Exclude<BgmMood, "off">, Pattern> = {
  title: {
    bpm: 118,
    leadWave: "triangle",
    bassWave: "triangle",
    filterCutoff: 1400,
    volume: 0.14,
    // 落ち着いた緊張感のあるイントロ（Dm -> Bb -> C -> A）
    bass: [
      38, null, 38, null, 45, null, 38, null,
      34, null, 34, null, 41, null, 34, null,
      36, null, 36, null, 43, null, 36, null,
      33, null, 33, null, 40, null, 37, null,
    ],
    lead: [
      62, null, null, 65, null, 69, null, 67,
      65, null, null, 62, null, null, 58, null,
      60, null, null, 64, null, 67, null, 69,
      64, null, null, 61, null, null, null, null,
    ],
    arp: [
      62, 65, 69, 74, 69, 65, 62, 65,
      58, 62, 65, 70, 65, 62, 58, 62,
      60, 64, 67, 72, 67, 64, 60, 64,
      57, 61, 64, 69, 64, 61, 57, 61,
    ],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
  },
  battle: {
    bpm: 142,
    leadWave: "square",
    bassWave: "sawtooth",
    filterCutoff: 1500,
    volume: 0.068,
    // 疾走感のある4択バトルビート（Dm -> Bb -> C -> A）
    bass: [
      38, 38, 50, 38, 38, 38, 50, 41,
      34, 34, 46, 34, 34, 34, 46, 41,
      36, 36, 48, 36, 36, 36, 48, 43,
      33, 33, 45, 33, 37, 37, 45, 40,
    ],
    lead: [
      69, null, 69, 67, 65, null, 62, null,
      65, null, 69, 70, 69, null, 65, null,
      67, null, 67, 65, 64, null, 60, null,
      64, 65, 67, null, 69, null, 61, null,
    ],
    arp: [
      null, 62, null, 69, null, 65, null, 69,
      null, 58, null, 65, null, 62, null, 65,
      null, 60, null, 67, null, 64, null, 67,
      null, 57, null, 64, null, 61, null, 64,
    ],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    hat: [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1],
  },
  zone: {
    bpm: 156,
    leadWave: "square",
    bassWave: "sawtooth",
    filterCutoff: 1750,
    volume: 0.065,
    // 5コンボ以上：テンポUP＋1オクターブ上の高揚メロディ
    bass: [
      40, 40, 52, 40, 40, 40, 52, 43,
      36, 36, 48, 36, 36, 36, 48, 43,
      38, 38, 50, 38, 38, 38, 50, 45,
      35, 35, 47, 35, 39, 39, 47, 42,
    ],
    lead: [
      76, null, 74, 72, 71, null, 72, 74,
      76, null, 79, null, 76, 74, 72, null,
      74, null, 76, 74, 72, null, 69, null,
      71, 72, 74, null, 76, null, 71, null,
    ],
    arp: [
      76, 79, 83, 79, 76, 79, 83, 79,
      72, 76, 79, 76, 72, 76, 79, 76,
      74, 78, 81, 78, 74, 78, 81, 78,
      71, 75, 78, 75, 71, 75, 78, 75,
    ],
    kick: [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0],
    hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  boss: {
    bpm: 162,
    leadWave: "sawtooth",
    bassWave: "sawtooth",
    filterCutoff: 1450,
    volume: 0.072,
    // ボス戦：半音（E -> F）の切迫感あるクライマックス
    bass: [
      40, 40, 40, 52, 41, 41, 40, 40,
      40, 40, 40, 52, 43, 41, 40, 39,
      40, 40, 40, 52, 41, 41, 40, 40,
      36, 36, 38, 38, 39, 39, 40, 40,
    ],
    lead: [
      76, null, 77, 76, 74, null, 72, null,
      71, null, 72, 71, 68, null, null, null,
      76, null, 79, 77, 76, null, 74, 72,
      71, 72, 74, 76, 77, null, 76, null,
    ],
    arp: [
      64, 68, 71, 76, 65, 69, 72, 77,
      64, 68, 71, 76, 67, 70, 74, 79,
      64, 68, 71, 76, 65, 69, 72, 77,
      60, 64, 67, 72, 62, 65, 69, 74,
    ],
    kick: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0],
    hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  victory: {
    bpm: 128,
    leadWave: "triangle",
    bassWave: "triangle",
    filterCutoff: 2200,
    volume: 0.12,
    // 勝利：Dメジャー転調（D -> A -> Bm -> G）の爽快な凱旋ループ
    bass: [
      38, null, 45, null, 38, null, 50, null,
      33, null, 40, null, 33, null, 45, null,
      35, null, 42, null, 35, null, 47, null,
      31, null, 38, null, 33, null, 45, null,
    ],
    lead: [
      74, null, 78, 81, 78, null, 74, null,
      73, null, 76, 81, 76, null, 73, null,
      71, null, 74, 78, 74, null, 71, 74,
      79, null, 78, 74, 73, null, 74, null,
    ],
    arp: [
      62, 66, 69, 74, 62, 66, 69, 74,
      61, 64, 69, 73, 61, 64, 69, 73,
      59, 62, 66, 71, 59, 62, 66, 71,
      55, 59, 62, 67, 57, 61, 64, 69,
    ],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0],
  },
  defeat: {
    bpm: 78,
    leadWave: "triangle",
    bassWave: "triangle",
    filterCutoff: 1350,
    volume: 0.18,
    // 敗北：静かで余韻のあるDマイナー（Dm -> Bb -> Gm -> A）
    bass: [
      38, null, null, null, 45, null, null, null,
      34, null, null, null, 41, null, null, null,
      31, null, null, null, 38, null, null, null,
      33, null, null, null, 40, null, null, null,
    ],
    lead: [
      69, null, null, 67, 65, null, null, null,
      62, null, null, 65, 62, null, 58, null,
      62, null, null, 60, 58, null, 55, null,
      57, null, null, 61, 64, null, null, null,
    ],
    arp: [
      62, null, 65, null, 69, null, 65, null,
      58, null, 62, null, 65, null, 62, null,
      55, null, 58, null, 62, null, 58, null,
      57, null, 61, null, 64, null, 61, null,
    ],
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    hat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
};

let bgmEnabled = readInitialBgmEnabled();
let currentMood: BgmMood = "off";
let paused = false;
let hidden = typeof document !== "undefined" ? document.hidden : false;
let schedulerId: number | null = null;
let stepIndex = 0;
let nextNoteTime = 0;
let masterGain: GainNode | null = null;
let masterFilter: BiquadFilterNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let boundListener = false;

function readInitialBgmEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(BGM_ENABLED_KEY);
    if (raw === null) return true;
    return raw === "true";
  } catch {
    return true;
  }
}

export function isBgmEnabled(): boolean {
  return bgmEnabled;
}

export function setBgmEnabled(enabled: boolean): void {
  bgmEnabled = enabled;
  try {
    window.localStorage.setItem(BGM_ENABLED_KEY, String(enabled));
  } catch {
    // ストレージ不可時はメモリのみ
  }
  syncPlayback();
}

function ensureNodes(ctx: AudioContext): { gain: GainNode; filter: BiquadFilterNode; noise: AudioBuffer } | null {
  if (!masterGain || !masterFilter || !noiseBuffer) {
    masterFilter = ctx.createBiquadFilter();
    masterFilter.type = "lowpass";
    masterFilter.frequency.value = 1800;
    masterFilter.Q.value = 0.8;

    masterGain = ctx.createGain();
    masterGain.gain.value = 0.12;

    masterFilter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // 短いハイハット用ノイズバッファ
    const len = Math.floor(ctx.sampleRate * 0.05);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
  }
  return { gain: masterGain, filter: masterFilter, noise: noiseBuffer };
}

function scheduleStep(ctx: AudioContext, pattern: Pattern, step: number, time: number, stepDur: number): void {
  const nodes = ensureNodes(ctx);
  if (!nodes) return;

  nodes.filter.frequency.setTargetAtTime(pattern.filterCutoff, time, 0.04);
  nodes.gain.gain.setTargetAtTime(pattern.volume, time, 0.04);

  const bassNote = pattern.bass[step % pattern.bass.length];
  if (bassNote !== null) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = pattern.bassWave;
    osc.frequency.setValueAtTime(midiToFreq(bassNote), time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.42, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 0.92);
    osc.connect(g);
    g.connect(nodes.filter);
    osc.start(time);
    osc.stop(time + stepDur);
  }

  const leadNote = pattern.lead[step % pattern.lead.length];
  if (leadNote !== null) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = pattern.leadWave;
    osc.frequency.setValueAtTime(midiToFreq(leadNote), time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.22, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 1.45);
    osc.connect(g);
    g.connect(nodes.filter);
    osc.start(time);
    osc.stop(time + stepDur * 1.5);
  }

  const arpNote = pattern.arp[step % pattern.arp.length];
  if (arpNote !== null) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(midiToFreq(arpNote), time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.11, time + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, time + stepDur * 0.72);
    osc.connect(g);
    g.connect(nodes.filter);
    osc.start(time);
    osc.stop(time + stepDur * 0.78);
  }

  if (pattern.kick[step % pattern.kick.length]) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(125, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);
    g.gain.setValueAtTime(0.55, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
    osc.connect(g);
    g.connect(nodes.gain);
    osc.start(time);
    osc.stop(time + 0.12);
  }

  if (pattern.hat[step % pattern.hat.length]) {
    const src = ctx.createBufferSource();
    src.buffer = nodes.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(5200, time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    src.connect(hp);
    hp.connect(g);
    g.connect(nodes.gain);
    src.start(time);
    src.stop(time + 0.05);
  }
}

function stopScheduler(): void {
  if (schedulerId !== null) {
    window.clearInterval(schedulerId);
    schedulerId = null;
  }
}

function tick(): void {
  if (!isSoundEnabled() || !bgmEnabled || paused || hidden || currentMood === "off") {
    stopScheduler();
    return;
  }
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;

  const pattern = PATTERNS[currentMood];
  const stepDur = 60 / pattern.bpm / 4; // 16分音符
  const lookAhead = 0.14;

  if (nextNoteTime < ctx.currentTime - 0.05) {
    nextNoteTime = ctx.currentTime + 0.02;
  }

  while (nextNoteTime < ctx.currentTime + lookAhead) {
    scheduleStep(ctx, pattern, stepIndex, nextNoteTime, stepDur);
    nextNoteTime += stepDur;
    stepIndex = (stepIndex + 1) % pattern.bass.length;
  }
}

function syncPlayback(): void {
  if (!boundListener) {
    boundListener = true;
    onSoundEnabledChange(() => syncPlayback());
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        hidden = document.hidden;
        syncPlayback();
      });
    }
  }

  if (!isSoundEnabled() || !bgmEnabled || paused || hidden || currentMood === "off") {
    stopScheduler();
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;
  if (schedulerId === null) {
    nextNoteTime = ctx.currentTime + 0.03;
    schedulerId = window.setInterval(tick, 40);
  }
}

/** 画面や陣の状態に合わせてBGMを滑らかに切り替える */
export function setBgmMood(mood: BgmMood): void {
  if (currentMood === mood) {
    syncPlayback();
    return;
  }
  currentMood = mood;
  stepIndex = 0;
  nextNoteTime = 0;
  syncPlayback();
}

export function setBgmPaused(nextPaused: boolean): void {
  paused = nextPaused;
  syncPlayback();
}

/** ユーザー操作後に呼ぶことで iOS Safari 等でも確実に再生開始する */
export function resumeBgmAfterGesture(): void {
  syncPlayback();
}
