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

let music = null;
const track = join(demo, 'music/track.mp3');
if (existsSync(track)) {
  const sampleRate = 22050;
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', track, '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
  const map = detectBeats(samples, sampleRate);
  music = { file: 'music/track.mp3', duration: seconds(track), ...map, licence: existsSync(join(demo, 'music/LICENSE.txt')) };
  console.log(`music: ${map.bpm} BPM, ${map.beats.length} beats, first at ${map.beats[0]} s`);
} else console.log('music: none (demo/music/track.mp3 is missing)');

const handleFile = join(demo, 'handle.txt');
const handle = existsSync(handleFile) ? readFileSync(handleFile, 'utf8').trim().replace(/^@?/, '@') || null : null;

writeFileSync(join(outDir, 'media.json'), `${JSON.stringify({ recordings, music, handle }, null, 2)}\n`);
console.log(`recordings: ${Object.keys(recordings).join(', ') || 'none'}`);
