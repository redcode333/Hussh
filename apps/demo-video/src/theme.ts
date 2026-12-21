import { loadFont as inter } from '@remotion/google-fonts/Inter';
import { loadFont as instrument } from '@remotion/google-fonts/InstrumentSans';
import { loadFont as mono } from '@remotion/google-fonts/JetBrainsMono';
import type { Version } from './data/timeline.ts';

export const C = {
  green: '#1F7A66',
  mint: '#A8E3D3',
  amber: '#D98A1F',
  red: '#C2412D',
  blue: '#3D6FD8',
  ink: '#121417',
  paper: '#E9E8E4',
  white: '#FFFFFF',
};

const INTER = inter('normal', { weights: ['400', '500', '600'], subsets: ['latin'] }).fontFamily;
const INSTRUMENT = instrument('normal', { weights: ['400', '500', '600'], subsets: ['latin'] }).fontFamily;
export const MONO = mono('normal', { weights: ['400', '500'], subsets: ['latin'] }).fontFamily;

/** Headings and captions per version (MOTION-NOTES.md). App screens are real footage in Inter. */
export const TYPE: Record<Version, { family: string; tracking: string; weight: number }> = {
  ref1: { family: INTER, tracking: '-0.02em', weight: 500 },
  ref2: { family: INSTRUMENT, tracking: '-0.045em', weight: 500 },
};
