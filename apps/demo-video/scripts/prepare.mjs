// Reads what is in demo/ (recordings, music, handle) and writes src/generated/media.json,
// which the video reads. Finds the music's beats with src/data/beats.ts.
// Needs ffmpeg and ffprobe on PATH.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { detectBeats } from '../src/data/beats.ts';

const here = resolve(import.meta.dirname, '..');
const demo = resolve(here, '../../demo');
const outDir = join(here, 'src/generated');
mkdirSync(outDir, { recursive: true });

const seconds = (file) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

const recordings = {};
const recDir = join(demo, 'recordings');
if (existsSync(recDir)) for (const name of readdirSync(recDir).filter((n) => n.endsWith('.mp4'))) recordings[name] = seconds(join(recDir, name));

// One track per version (track.mp3 for ref1, track-ref2.mp3 for ref2, else track.mp3). The beat grid comes from
// track.json (written by music/compose.mjs, which knows its BPM); a track without it gets its beats detected.
const musicDir = join(demo, 'music');
const licence = existsSync(join(musicDir, 'LICENSE.txt'));
const known = existsSync(join(musicDir, 'track.json')) ? JSON.parse(readFileSync(join(musicDir, 'track.json'), 'utf8')) : null;
function analyse(name) {
  const file = join(musicDir, name);
  const length = seconds(file);
  const sampleRate = 22050;
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const detected = detectBeats(new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4)), sampleRate);
  console.log(`music ${name}: detected ${detected.bpm} BPM${known ? `, composed at ${known.bpm}` : ''}, ${length.toFixed(2)} s`);
  if (!known) return { file: `music/${name}`, duration: length, ...detected, licence };
  const step = 60 / known.bpm;
  const beats = Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => Math.round((known.firstBeat + i * step) * 1000) / 1000);
  return { file: `music/${name}`, duration: length, bpm: known.bpm, beats, bars: beats.filter((_, i) => i % 4 === 0), licence };
}
let music = null;
if (existsSync(join(musicDir, 'track.mp3'))) {
  const one = analyse('track.mp3');
  music = { ref1: one, ref2: existsSync(join(musicDir, 'track-ref2.mp3')) ? analyse('track-ref2.mp3') : one };
} else console.log('music: none (demo/music/track.mp3 is missing)');

const handleFile = join(demo, 'handle.txt');
const handle = existsSync(handleFile) ? readFileSync(handleFile, 'utf8').trim().replace(/^@?/, '@') || null : null;

writeFileSync(join(outDir, 'media.json'), `${JSON.stringify({ recordings, music, handle }, null, 2)}\n`);
console.log(`recordings: ${Object.keys(recordings).join(', ') || 'none'}`);
