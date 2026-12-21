// Every word that appears on screen, outside the real app footage. Each line is backed by
// README.md, CHANGELOG.md, hack.md or the app's own text: see STORYBOARD.md.
import type { Version } from './timeline.ts';

export interface Caption {
  segment: string;
  text: string;
  /** Seconds after the segment starts. */
  at: number;
  /** Seconds after the segment starts; to the segment's end if not given. */
  until?: number;
  /** Seconds until the text is fully shown. */
  reveal: (text: string) => number;
}

/** ref1 types its lines at about 32 characters a second (MOTION-NOTES.md). */
export const CPS = 32;
const typed = (text: string) => text.length / CPS;
const fade = () => 0.3;
const cut = () => 0.2;

export const TAGLINE = 'AI gets the work, not the secrets.';
export const URL_TEXT = 'github.com/redcode333/Hussh';
export const FEATURES = ['Clipboard Guard', 'Drop Zone', 'Agent Guard', 'Whispers', 'Watchtower'];

export const CRUX_CAPTIONS: { segment: string; text: string; at: number; until?: number }[] = [
  { segment: 'c1-install', text: 'One installer. No admin rights.', at: 0 },
  { segment: 'c2-setup', text: 'Connect your server. The AI key is optional.', at: 0 },
  { segment: 'c3-clipboard', text: 'The AI gets [KEY_1]. You keep the key.', at: 0 },
  { segment: 'c4-judge', text: 'No pattern? An AI judge reads the masked text.', at: 0 },
  { segment: 'c5-words', text: 'Your codenames and customers get placeholders.', at: 0 },
  { segment: 'c6-drop', text: 'Drop a file. Upload the clean copy.', at: 0 },
  { segment: 'c7-agent', text: 'A coding agent asks for .env. Hussh holds it.', at: 0 },
  { segment: 'c8-watchtower', text: 'Small pieces add up. Watchtower shows it.', at: 0, until: 3.2 },
  { segment: 'c8-watchtower', text: 'Masked, and names hidden until an investigation.', at: 3.2 },
];

const crux = CRUX_CAPTIONS.map((c) => ({ ...c, reveal: fade }));

export const CAPTIONS: Record<Version, Caption[]> = {
  ref1: [
    { segment: 'i1-line1', text: 'People paste secrets into AI tools every day.', at: 0.05, reveal: typed },
    { segment: 'i1-line2', text: "Most companies can't see what leaves.", at: 0.05, reveal: typed },
    { segment: 'i1-logo', text: TAGLINE, at: 0.2, reveal: fade },
    ...crux,
    { segment: 'o1-line', text: 'Raw secrets never leave the laptop.', at: 0.05, reveal: typed },
    { segment: 'o1-stack', text: FEATURES.join(' · '), at: 0, reveal: cut },
    { segment: 'o1-card', text: TAGLINE, at: 0, reveal: fade },
    { segment: 'o1-end', text: TAGLINE, at: 0.7, reveal: fade },
  ],
  ref2: [
    { segment: 'i2-lockup', text: 'People paste secrets into AI tools every day.', at: 0, reveal: cut },
    { segment: 'i2-ticker', text: "Most companies can't see what leaves.", at: 0, reveal: cut },
    { segment: 'i2-logo', text: TAGLINE, at: 0.2, reveal: fade },
    ...crux,
    { segment: 'o2-lockup', text: 'Raw secrets never leave the laptop.', at: 0, reveal: cut },
    { segment: 'o2-ticker', text: FEATURES.join(' · '), at: 0, reveal: cut },
    { segment: 'o2-end', text: TAGLINE, at: 0.3, reveal: fade },
  ],
};

/** The time a segment needs so that each of its captions can be read for 1.2 s. */
export function captionMinimums(version: Version): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of CAPTIONS[version]) {
    if (c.until !== undefined) continue;
    out[c.segment] = Math.max(out[c.segment] ?? 0, c.at + c.reveal(c.text) + 1.2);
  }
  return out;
}
