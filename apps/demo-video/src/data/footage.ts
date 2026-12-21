// What real footage each crux scene shows: recordings in demo/recordings/ (scripts/record-demo.ps1
// or by hand, hack.md "Recording guide"), else a real screenshot from docs/screens/.
// Times are seconds in the source recording. Pure data and functions.

export type Mood = 'calm' | 'alert' | 'shush' | 'happy' | 'worried';

export interface Clip {
  file: string;
  /** Seconds into the recording; a hand recording is used whole when these are left out. */
  from?: number;
  to?: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneFootage {
  /** Tried in order: the first whose files all exist is used. */
  options: Clip[][];
  /** Real screenshot (docs/screens) if no recording exists. */
  screenshot?: string;
  /** Owl mood at the scene start, then changes at moments of the source recording. */
  mood: Mood;
  moodAt?: { file: string; t: number; mood: Mood }[];
  /** What to record by hand if neither a recording nor a screenshot exists. */
  pending?: string;
}

/** Personal things in the recorded screen, covered in every frame (source pixels). */
export const REDACT: Record<string, Box[]> = {
  // Windows 11 Notepad shows the titles of the user's own tabs.
  'clipboard.mp4': [{ x: 180, y: 192, w: 540, h: 48 }],
  'company-words.mp4': [{ x: 180, y: 192, w: 540, h: 48 }],
  // Explorer's navigation pane shows the OneDrive account name.
  'drop-zone.mp4': [{ x: 126, y: 356, w: 196, h: 350 }],
  // The saved key field: its placeholder shows the last four characters of the key. Its place was written to
  // demo/recordings/setup-judge.redact.json by the recorder (the same in every take); it is covered in every frame.
  'setup-judge.mp4': [{ x: 500, y: 738, w: 296, h: 76 }],
};

/** The part of the recorded screen to show (source pixels): the windows, without empty desktop. */
export const CROP_DEFAULT: Box = { x: 90, y: 0, w: 1740, h: 925 };
export const CROP: Record<string, Box> = { 'watchtower.mp4': { x: 90, y: 84, w: 1740, h: 925 } };

export const FOOTAGE: Record<string, SceneFootage> = {
  'c1-install': {
    // The installer window filling up, then the pill "Protected" (it appears about 24 s into the recording).
    options: [[{ file: 'install.mp4', from: 6.0, to: 8.0 }, { file: 'install.mp4', from: 15.5, to: 17.0 }, { file: 'install.mp4', from: 23.8, to: 27.0 }]],
    screenshot: 'island-pill.png',
    mood: 'calm',
  },
  'c2-setup': {
    options: [
      [{ file: 'setup-island.mp4', from: 4.0, to: 7.6 }, { file: 'setup-judge.mp4', from: 5.8, to: 11.3 }],
      [{ file: 'setup-island.mp4', from: 0.6, to: 8.4 }],
    ],
    mood: 'calm',
  },
  'c3-clipboard': {
    options: [[{ file: 'clipboard.mp4', from: 1.5, to: 3.6 }, { file: 'clipboard.mp4', from: 4.4, to: 8.9 }, { file: 'clipboard.mp4', from: 14.2, to: 15.6 }]],
    mood: 'calm',
    moodAt: [{ file: 'clipboard.mp4', t: 2.8, mood: 'alert' }, { file: 'clipboard.mp4', t: 8.5, mood: 'happy' }],
  },
  'c4-judge': {
    // Copy the invented text, paste it into the AI page, the island says "Looks like an acquisition" (10 s in).
    options: [[{ file: 'judge.mp4', from: 1.0, to: 3.5 }, { file: 'judge.mp4', from: 7.6, to: 13.2 }]],
    mood: 'alert',
    pending: 'the LLM judge labelling the acquisition text (needs a real model key)' },
  'c5-words': {
    options: [[{ file: 'company-words.mp4', from: 5.4, to: 7.2 }, { file: 'company-words.mp4', from: 8.0, to: 10.1 }]],
    mood: 'alert',
    moodAt: [{ file: 'company-words.mp4', t: 8.5, mood: 'happy' }],
  },
  'c6-drop': {
    options: [[{ file: 'drop-zone.mp4', from: 3.0, to: 8.6 }, { file: 'drop-zone.mp4', from: 13.6, to: 15.6 }]],
    mood: 'calm',
    moodAt: [{ file: 'drop-zone.mp4', t: 6.7, mood: 'alert' }, { file: 'drop-zone.mp4', t: 8.25, mood: 'happy' }],
  },
  'c7-agent': {
    // The command, the island saying "Agent held" (5 s in), Claude's answer in the terminal (about 10 s in).
    options: [[{ file: 'agent.mp4', from: 4.0, to: 6.5 }, { file: 'agent.mp4', from: 8.8, to: 12.4 }]],
    screenshot: 'agent-guard.png',
    mood: 'shush',
  },
  'c8-watchtower': { options: [[{ file: 'watchtower.mp4', from: 0.5, to: 5.0 }, { file: 'watchtower.mp4', from: 7.6, to: 11.5 }]], mood: 'worried' },
};

export interface PlannedClip {
  file: string;
  from: number;
  to: number;
  /** Seconds after the footage starts. */
  start: number;
  length: number;
  rate: number;
}

export type Plan =
  | { kind: 'video'; clips: PlannedClip[]; rate: number; moods: { at: number; mood: Mood }[] }
  | { kind: 'screenshot'; file: string; moods: { at: number; mood: Mood }[] }
  | { kind: 'pending'; note: string; moods: { at: number; mood: Mood }[] };

/** Highest speed-up we accept for real footage before it stops reading as real. */
export const MAX_RATE = 3;

/**
 * Picks the footage for a scene and fits it into `seconds` of screen time with one playback
 * rate. `durations` are the recordings that exist, with their lengths.
 */
export function plan(scene: string, seconds: number, durations: Record<string, number>): Plan {
  const f = FOOTAGE[scene];
  if (!f) throw new Error(`No footage for ${scene}`);
  const option = f.options.find((o) => o.every((c) => durations[c.file] !== undefined));
  if (!option) {
    const moods = [{ at: 0, mood: f.mood }];
    if (f.screenshot) return { kind: 'screenshot', file: f.screenshot, moods };
    return { kind: 'pending', note: f.pending ?? scene, moods };
  }
  const sources = option.map((c) => ({ file: c.file, from: c.from ?? 0, to: Math.min(c.to ?? durations[c.file], durations[c.file]) }));
  const total = sources.reduce((sum, c) => sum + (c.to - c.from), 0);
  const rate = Math.max(1, total / seconds);
  if (rate > MAX_RATE) throw new Error(`${scene}: ${total.toFixed(1)} s of footage would need ${rate.toFixed(1)}× to fit ${seconds} s; trim the recording`);
  let start = 0;
  const clips = sources.map((c) => {
    const length = (c.to - c.from) / rate;
    const planned = { ...c, start, length, rate };
    start += length;
    return planned;
  });
  const moods = [{ at: 0, mood: f.mood }];
  for (const m of f.moodAt ?? []) {
    const clip = clips.find((c) => c.file === m.file && m.t >= c.from && m.t <= c.to);
    if (clip) moods.push({ at: clip.start + (m.t - clip.from) / rate, mood: m.mood });
  }
  return { kind: 'video', clips, rate, moods: moods.sort((a, b) => a.at - b.at) };
}
