// Composes the demo video's music from nothing: synthesis in code, no samples, no third-party audio.
// 124 BPM, 4/4. One track per version, each as long as its video (the cuts are snapped to the beat grid
// first, so the riser lands on the intro→crux cut and the final hit on the last beat before the fade).
//
//   node music/compose.mjs            writes demo/music/track.mp3 (ref1), track-ref2.mp3, track.json, LICENSE.txt
//
// Needs ffmpeg on PATH. The mp3s are never committed (demo/ is ignored).
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { captionMinimums } from '../src/data/captions.ts';
import { baseTimeline, snapToBeats } from '../src/data/timeline.ts';

const BPM = 124;
const SR = 44100;
const BEAT = 60 / BPM;
const out = resolve(import.meta.dirname, '../../../demo/music');
mkdirSync(out, { recursive: true });
const work = tmpdir();

const grid = Array.from({ length: 200 }, (_, i) => i * BEAT);
const nearestBeat = (t) => Math.round(t / BEAT) * BEAT;

// Deterministic noise.
let seed = 1234567;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const saw = (ph) => 2 * (ph - Math.floor(ph + 0.5));

// Am – F – C – G, one chord a bar: root (bass) and triad (plucks) as MIDI notes.
const PROG = [
  { bass: 33, chord: [69, 72, 76] },
  { bass: 29, chord: [65, 69, 72] },
  { bass: 36, chord: [67, 72, 76] },
  { bass: 31, chord: [67, 71, 74] },
];

function compose({ length, boundary }) {
  const n = Math.ceil(length * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const hitBeat = Math.floor((length - 0.9) / BEAT) * BEAT;
  const kicks = [];
  const add = (t0, dur, fn, gl = 1, gr = 1) => {
    const a = Math.max(0, Math.floor(t0 * SR));
    const b = Math.min(n, Math.floor((t0 + dur) * SR));
    for (let i = a; i < b; i++) {
      const v = fn((i - a) / SR, i / SR);
      L[i] += v * gl;
      R[i] += v * gr;
    }
  };
  const duck = (t) => { // sidechain: bass and chords dip after every kick
    let g = 1;
    for (let k = kicks.length - 1; k >= 0 && k >= kicks.length - 3; k--) { const d = t - kicks[k]; if (d >= 0) g = Math.min(g, 1 - 0.75 * Math.exp(-d / 0.11)); }
    return g;
  };

  const kick = (t0, big = 1) => {
    kicks.push(t0);
    let ph = 0;
    add(t0, 0.4, (t) => {
      const f = 48 + 120 * Math.exp(-t / 0.035);
      ph += (2 * Math.PI * f) / SR;
      return big * (Math.sin(ph) * Math.exp(-t / 0.16) * 0.95 + (t < 0.004 ? rand() * 0.5 : 0));
    });
  };
  const clap = (t0) => {
    let lp = 0;
    add(t0, 0.3, (t) => {
      const burst = [0, 0.011, 0.022].reduce((e, o) => e + (t >= o ? Math.exp(-(t - o) / 0.006) * (o === 0.022 ? 0.9 : 0.6) : 0), 0);
      const tail = t >= 0.022 ? Math.exp(-(t - 0.022) / 0.07) * 0.5 : 0;
      const x = rand() * 2 - 1;
      lp += 0.35 * (x - lp);
      return (lp - 0.0) * (burst + tail) * 0.55;
    }, 0.95, 1.05);
  };
  const hat = (t0, open = false) => {
    let lp = 0;
    const decay = open ? 0.09 : 0.022;
    add(t0, decay * 6, (t) => {
      const x = rand() * 2 - 1;
      lp += 0.6 * (x - lp);
      return (x - lp) * Math.exp(-t / decay) * (open ? 0.2 : 0.16);
    }, 1.1, 0.9);
  };
  const bass = (t0, dur, f) => {
    let ph = 0, lp1 = 0, lp2 = 0;
    add(t0, dur, (t, abs) => {
      ph += f / SR;
      const cutoff = 0.05 + 0.1 * Math.exp(-t / 0.12);
      const x = saw(ph) * 0.8 + Math.sin(2 * Math.PI * ph) * 0.5;
      lp1 += cutoff * (x - lp1);
      lp2 += cutoff * (lp1 - lp2);
      const env = Math.min(1, t / 0.004) * Math.exp(-Math.max(0, t - dur * 0.6) / 0.05);
      return lp2 * env * 0.8 * duck(abs);
    });
  };
  const pluck = (t0, notes, level = 0.13, decay = 0.22) => {
    notes.forEach((note, i) => {
      const f = midi(note);
      let p1 = rand(), p2 = rand(), lp = 0;
      const pan = (i - 1) * 0.25;
      add(t0, decay * 7, (t, abs) => {
        p1 += f * 0.997 / SR; p2 += f * 1.004 / SR;
        const x = saw(p1) + saw(p2);
        const cutoff = 0.04 + 0.45 * Math.exp(-t / 0.09);
        lp += cutoff * (x - lp);
        return lp * Math.min(1, t / 0.002) * Math.exp(-t / decay) * level * duck(abs);
      }, 1 - pan, 1 + pan);
    });
  };
  const stab = (t0, notes, dur) => {
    notes.forEach((note) => {
      const f = midi(note);
      let p1 = 0, p2 = 0, lp = 0;
      add(t0, dur, (t) => {
        p1 += f * 0.996 / SR; p2 += f * 1.005 / SR;
        lp += (0.05 + 0.3 * Math.exp(-t / 0.3)) * (saw(p1) + saw(p2) - lp);
        return lp * Math.min(1, t / 0.003) * Math.exp(-t / 0.55) * 0.16;
      });
    });
  };
  const riser = (t0, t1) => { // noise rising in pitch and level up to the cut, then a boom
    let lp = 0, ph = 0;
    add(t0, t1 - t0, (t) => {
      const u = t / (t1 - t0);
      const x = rand() * 2 - 1;
      lp += (0.02 + 0.7 * u * u) * (x - lp);
      ph += (2 * Math.PI * (200 + 1800 * u * u)) / SR;
      return (lp * 0.5 + Math.sin(ph) * 0.12) * u ** 1.6 * 0.9;
    });
    let bp = 0;
    add(t1, 1.4, (t) => { // impact: sub drop and a crash
      bp += (2 * Math.PI * (70 * Math.exp(-t / 0.5) + 35)) / SR;
      const x = rand() * 2 - 1;
      return Math.sin(bp) * Math.exp(-t / 0.5) * 0.8 + x * Math.exp(-t / 0.5) * 0.18;
    });
  };

  for (let t = 0, beat = 0; t < hitBeat + 1e-6; t += BEAT, beat++) {
    const bar = Math.floor(beat / 4);
    const step = beat % 4;
    const chord = PROG[bar % 4];
    const crux = t >= boundary - 1e-6;
    const last = Math.abs(t - hitBeat) < 1e-6;
    kick(t, last ? 1.15 : 1);
    if (last) break;
    if (crux && (step === 1 || step === 3)) clap(t);
    hat(t + BEAT / 2, step === 3);
    if (crux) {
      bass(t, BEAT / 2 - 0.02, midi(chord.bass));
      bass(t + BEAT / 2, BEAT / 2 - 0.02, midi(chord.bass + (step % 2 ? 12 : 0)));
    }
    // plucks: 3 + 3 + 2 eighth-note pattern per bar
    if (step === 0) pluck(t, chord.chord);
    if (step === 1) pluck(t + BEAT / 2, chord.chord, 0.1);
    if (step === 2 && bar % 2 === 1) pluck(t + BEAT / 2, chord.chord.map((x) => x + 12), 0.07, 0.15);
    if (step === 3) pluck(t, chord.chord, 0.1);
    if (!crux && step === 2) hat(t + BEAT / 4);
  }
  // Intro lift: clap rolls in the last bar before the riser ends is covered by the riser itself.
  riser(Math.max(0, boundary - 2 * 4 * BEAT / 2), boundary);
  // The end: one big hit with a chord and crash, then the tail fades.
  stab(hitBeat, [57, 60, 64, 69, 72], length - hitBeat);
  let lp = 0;
  add(hitBeat, 1.6, (t) => { const x = rand() * 2 - 1; lp += 0.5 * (x - lp); return (x - lp) * Math.exp(-t / 0.45) * 0.3; });
  // Fade the last 0.6 s.
  const fade = Math.floor(0.6 * SR);
  for (let i = 0; i < fade; i++) { const g = i / fade; L[n - 1 - i] *= g; R[n - 1 - i] *= g; }
  return { L, R, hitBeat };
}

function wav(file, { L, R }) {
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const k = 0.89 / peak; // about −1 dBFS before loudness normalising
  const data = Buffer.alloc(L.length * 4);
  for (let i = 0; i < L.length; i++) { data.writeInt16LE(Math.round(L[i] * k * 32767), i * 4); data.writeInt16LE(Math.round(R[i] * k * 32767), i * 4 + 2); }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(SR, 24); head.writeUInt32LE(SR * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([head, data]));
}

const info = {};
for (const [version, name] of [['ref1', 'track.mp3'], ['ref2', 'track-ref2.mp3']]) {
  const timeline = snapToBeats(baseTimeline(version), grid, captionMinimums(version));
  const boundary = nearestBeat(timeline.find((s) => s.id.startsWith('c1')).start);
  const length = timeline[timeline.length - 1].end;
  const { L, R, hitBeat } = compose({ length, boundary });
  const raw = join(work, `hussh-music-${version}.wav`);
  wav(raw, { L, R });
  // Single-pass loudnorm to about −14 LUFS with a −1.5 dB true-peak ceiling, then 320 kbps mp3.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-af', 'loudnorm=I=-14.8:TP=-1.5:LRA=7', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '320k', join(out, name)]);
  info[version] = { file: name, length, boundary: Math.round(boundary * 1000) / 1000, hitBeat: Math.round(hitBeat * 1000) / 1000 };
  globalThis.console.log(`${name}: ${length.toFixed(2)} s, riser ends ${boundary.toFixed(2)} s, final hit ${hitBeat.toFixed(2)} s`);
}
writeFileSync(join(out, 'track.json'), `${JSON.stringify({ bpm: BPM, firstBeat: 0, versions: info }, null, 2)}\n`);
writeFileSync(join(out, 'LICENSE.txt'), 'Original composition generated by apps/demo-video/music/compose.mjs for Hussh. No third-party samples.\n');
