// Checks the renders in demo/out/: 40–60 s, 1920×1080, 30 fps, an audio track, at most 100 MB.
// Then reads one frame a second: with tesseract on PATH it OCRs them and runs the Hussh engine
// over the text, failing on any critical secret except the fixture's fake key; without
// tesseract it saves the frames to demo/out/frames/check/ to look over by hand.
//
//   node scripts/check.mjs [--preview]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { detect } from '../../../packages/engine/src/index.ts';

const out = resolve(import.meta.dirname, '../../../demo/out');
const preview = process.argv.includes('--preview');
const prefix = preview ? 'preview-' : 'hussh-demo-';
const files = existsSync(out) ? readdirSync(out).filter((f) => f.startsWith(prefix) && f.endsWith('.mp4')) : [];
if (files.length === 0) {
  console.error(`No ${prefix}*.mp4 in ${out}`);
  process.exit(1);
}
const hasTesseract = spawnSync('tesseract', ['--version']).status === 0;
const FAKE = /FAKE(FAKE)+/;
let failed = false;
const check = (name, ok, detail = '') => {
  if (!ok) failed = true;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

for (const file of files) {
  const path = join(out, file);
  console.log(`\n${file}`);
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate', '-of', 'json', path]).toString());
  const video = probe.streams.find((s) => s.codec_type === 'video');
  const audio = probe.streams.find((s) => s.codec_type === 'audio');
  const seconds = Number(probe.format.duration);
  check('duration 40–60 s', seconds >= 40 && seconds <= 60, `${seconds.toFixed(2)} s`);
  check('1920×1080', video.width === 1920 && video.height === 1080, `${video.width}×${video.height}`);
  check('30 fps', video.r_frame_rate === '30/1', video.r_frame_rate);
  check('H.264', video.codec_name === 'h264', video.codec_name);
  if (!preview) check('AAC audio present', audio?.codec_name === 'aac', audio?.codec_name ?? 'none');
  check('100 MB or less', statSync(path).size <= 100e6, `${(statSync(path).size / 1e6).toFixed(1)} MB`);

  const dir = join(out, 'frames/check', file.replace('.mp4', ''));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'fps=1', join(dir, '%03d.png')]);
  const frames = readdirSync(dir).filter((f) => f.endsWith('.png'));
  if (!hasTesseract) {
    console.log(`note: tesseract is not installed; ${frames.length} frames saved in ${dir} to look over`);
    continue;
  }
  const leaks = [];
  for (const f of frames) {
    const text = execFileSync('tesseract', [join(dir, f), '-', '--psm', '11'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    for (const finding of detect(text)) {
      if (finding.severity === 'critical' && !FAKE.test(finding.value)) leaks.push(`${f}: ${finding.type}`);
    }
  }
  check('no critical secret on screen except the fake fixture key', leaks.length === 0, leaks.join(', '));
}
process.exitCode = failed ? 1 : 0;
