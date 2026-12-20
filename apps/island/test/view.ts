import type { ClipView, Status, Summary } from '../src/shared/types.ts';

export const clip = (over: Partial<ClipView> = {}): ClipView => ({
  id: 'c1',
  items: [{ type: 'secret-assignment', severity: 'critical', shown: 'not-a-real-pass', placeholder: '[SECRET_1]', hidden: true }],
  preview: 'password=[SECRET_1]',
  score: 0,
  asCopied: 95,
  band: 'allow',
  tool: null,
  ...over,
});

export const status = (over: Partial<Status> = {}): Status => ({
  pausedUntil: null, clip: null, held: false, companyTool: null, judged: null, flash: null, surface: null, notice: null, ...over,
});

export const summary = (over: Partial<Summary> = {}): Summary => ({
  exposure: null, pastes: 0, cleaned: 0, destinations: [], whispers: [], syncedAt: null, offline: false, ...over,
});
