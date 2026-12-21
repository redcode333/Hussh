// Renders both versions into demo/out/: hussh-demo-<version>.mp4, a poster PNG for each, and
// six check frames per version (one per section) in demo/out/frames/.
//
//   node scripts/render.mjs              final: needs demo/music/track.mp3 + LICENSE.txt and every scene recorded
//   node scripts/render.mjs --preview    silent preview-<version>.mp4 that may show "RECORDING PENDING"
//   node scripts/render.mjs --stills     only the check frames
//   add ref1 or ref2 to render one version
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { captionMinimums } from '../src/data/captions.ts';
import { plan } from '../src/data/footage.ts';
import { baseTimeline, duration, FPS, snapToBeats } from '../src/data/timeline.ts';

const here = resolve(import.meta.dirname, '..');
const demo = resolve(here, '../../demo');
const out = join(demo, 'out');
const args = process.argv.slice(2);
const preview = args.includes('--preview');
const stillsOnly = args.includes('--stills');
const versions = ['ref1', 'ref2'].filter((v) => !args.some((a) => a.startsWith('ref')) || args.includes(v));

execFileSync(process.execPath, [join(here, 'scripts/prepare.mjs')], { stdio: 'inherit' });
const media = JSON.parse(readFileSync(join(here, 'src/generated/media.json'), 'utf8'));

const problems = [];
if (!media.music) problems.push('demo/music/track.mp3 is missing');
else if (!media.music.ref1.licence) problems.push('demo/music/LICENSE.txt is missing');
const timelines = Object.fromEntries(versions.map((v) => [v, snapToBeats(baseTimeline(v), media.music?.[v].beats ?? [], captionMinimums(v))]));
for (const s of timelines[versions[0]].filter((x) => x.id.startsWith('c'))) {
  const p = plan(s.id, s.end - s.start - 0.6, media.recordings);
  if (p.kind === 'pending') problems.push(`${s.id}: recording pending (${p.note})`);
  if (p.kind === 'screenshot') console.log(`note: ${s.id} uses the real screenshot docs/screens/${p.file} (no hand recording yet)`);
}
if (problems.length && !preview && !stillsOnly) {
  console.error(`Not rendering the final videos:\n- ${problems.join('\n- ')}\nUse --preview for a silent preview.`);
  process.exit(1);
}

mkdirSync(join(out, 'frames'), { recursive: true });
console.log('bundling…');
const serveUrl = await bundle({ entryPoint: join(here, 'src/index.ts'), publicDir: demo });

/** One check frame per section: intro, clipboard, company words, drop zone, Watchtower, outro. */
const SECTIONS = [
  ['1-intro', (t) => t.find((s) => s.id.endsWith('-logo')), 0.85],
  ['2-clipboard', (t) => t.find((s) => s.id === 'c3-clipboard'), 0.85],
  ['3-company-words', (t) => t.find((s) => s.id === 'c5-words'), 0.8],
  ['4-drop-zone', (t) => t.find((s) => s.id === 'c6-drop'), 0.7],
  ['5-watchtower', (t) => t.find((s) => s.id === 'c8-watchtower'), 0.8],
  ['6-outro', (t) => t[t.length - 1], 0.9],
];

for (const version of versions) {
  const id = `hussh-demo-${version}`;
  const composition = await selectComposition({ serveUrl, id });
  const timeline = timelines[version];
  console.log(`${id}: ${duration(timeline)} s, ${composition.durationInFrames} frames`);
  for (const [name, pick, at] of SECTIONS) {
    const s = pick(timeline);
    const frame = Math.round((s.start + (s.end - s.start) * at) * FPS);
    await renderStill({ serveUrl, composition, frame, output: join(out, 'frames', `${version}-${name}.png`) });
  }
  const posterSeg = timeline[timeline.length - 1];
  await renderStill({ serveUrl, composition, frame: Math.round((posterSeg.end - 0.3) * FPS), output: join(out, `${preview ? 'preview' : 'hussh-demo'}-${version}-poster.png`) });
  if (stillsOnly) continue;

  const file = join(out, `${preview ? 'preview' : 'hussh-demo'}-${version}.mp4`);
  let last = -1;
  await renderMedia({
    serveUrl, composition, codec: 'h264', crf: 20, pixelFormat: 'yuv420p', audioCodec: 'aac', audioBitrate: '192k',
    outputLocation: file, muted: !media.music, enforceAudioTrack: !preview, concurrency: 2,
    onProgress: ({ progress }) => {
      const p = Math.floor(progress * 10);
      if (p !== last) console.log(`  ${version} ${p * 10}%`);
      last = p;
    },
  });
  console.log(`saved ${file} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
}
if (problems.length) console.log(`\nPreview only:\n- ${problems.join('\n- ')}`);
if (existsSync(join(here, 'scripts/check.mjs')) && !stillsOnly && !preview) execFileSync(process.execPath, [join(here, 'scripts/check.mjs')], { stdio: 'inherit' });
