// Beat tracking for the soundtrack: spectral-flux onsets, tempo by autocorrelation,
// then the beat phase that lines up best with the onsets. Assumes a steady tempo,
// which is what stock music tracks have. Pure: no file or audio APIs.

export interface BeatMap {
  bpm: number;
  /** Seconds of every beat from the first one to the end of the audio. */
  beats: number[];
  /** Every fourth beat, counted from the strongest downbeat phase. */
  bars: number[];
}

const FRAME = 1024;
const HOP = 512;

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ar = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const ai = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
      }
    }
  }
}

/** Onset strength per hop: positive change of log magnitude, summed over bins. */
export function onsetEnvelope(samples: Float32Array): Float64Array {
  const frames = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1);
  const env = new Float64Array(frames);
  const window = new Float64Array(FRAME).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));
  let previous = new Float64Array(FRAME / 2);
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(FRAME);
    const im = new Float64Array(FRAME);
    for (let i = 0; i < FRAME; i++) re[i] = samples[f * HOP + i] * window[i];
    fft(re, im);
    const mag = new Float64Array(FRAME / 2);
    let flux = 0;
    for (let k = 0; k < FRAME / 2; k++) {
      mag[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      if (f > 0) flux += Math.max(0, mag[k] - previous[k]);
    }
    env[f] = flux;
    previous = mag;
  }
  // Remove the slow trend so loud passages don't dominate.
  const out = new Float64Array(frames);
  const half = 8;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    let count = 0;
    for (let g = Math.max(0, f - half); g <= Math.min(frames - 1, f + half); g++) {
      sum += env[g];
      count++;
    }
    out[f] = Math.max(0, env[f] - sum / count);
  }
  return out;
}

export function detectBeats(samples: Float32Array, sampleRate: number): BeatMap {
  const env = onsetEnvelope(samples);
  const fps = sampleRate / HOP;
  const duration = samples.length / sampleRate;
  if (env.length < fps * 4) throw new Error('The track is too short to find a beat (needs 4 s or more)');

  // Tempo: autocorrelation over 70–180 BPM, gently favouring about 120.
  let bestLag = 0;
  let bestScore = -Infinity;
  for (let bpm = 70; bpm <= 180; bpm += 0.25) {
    const lag = (60 / bpm) * fps;
    let score = 0;
    for (let f = 0; f + lag * 2 < env.length; f++) {
      score += env[f] * (interp(env, f + lag) + 0.5 * interp(env, f + lag * 2));
    }
    score *= Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Phase, and a finer tempo: the grid that collects the most onset strength over the
  // whole track. A small tempo error adds up over many beats, so this is sharper than
  // the autocorrelation peak.
  const coarse = (60 * fps) / bestLag;
  let bestPhase = 0;
  let bestSum = -Infinity;
  for (let bpm = coarse - 2; bpm <= coarse + 2; bpm += 0.05) {
    const lag = (60 * fps) / bpm;
    for (let phase = 0; phase < lag; phase += 0.5) {
      let sum = 0;
      let count = 0;
      for (let t = phase; t < env.length; t += lag) {
        sum += Math.max(interp(env, t - 0.5), interp(env, t), interp(env, t + 0.5));
        count++;
      }
      sum /= count;
      if (sum > bestSum) {
        bestSum = sum;
        bestPhase = phase;
        bestLag = lag;
      }
    }
  }

  const beats: number[] = [];
  // The flux of frame f compares it with frame f−1: its onset sits half a frame after the frame start.
  const shift = FRAME / 2 / sampleRate;
  for (let t = bestPhase; t < env.length; t += bestLag) {
    const s = t / fps + shift;
    if (s <= duration) beats.push(round(s));
  }

  // Downbeat: the beat (of four) whose positions carry the most strength.
  let bestBar = 0;
  let barScore = -Infinity;
  for (let start = 0; start < 4; start++) {
    let sum = 0;
    for (let i = start; i < beats.length; i += 4) sum += interp(env, (beats[i] - shift) * fps);
    if (sum > barScore) {
      barScore = sum;
      bestBar = start;
    }
  }
  return { bpm: round((60 * fps) / bestLag, 2), beats, bars: beats.filter((_, i) => i % 4 === bestBar) };
}

function interp(env: Float64Array, t: number): number {
  const i = Math.floor(t);
  if (i < 0 || i + 1 >= env.length) return 0;
  return env[i] + (env[i + 1] - env[i]) * (t - i);
}

const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;
