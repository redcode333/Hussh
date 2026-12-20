import { NO_AGENT } from '../src/shared/agent.ts';
import { EMPTY_DROP, type DoneFile } from '../src/shared/drop.ts';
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
  pausedUntil: null, clip: null, held: false, companyTool: null, judged: null, flash: null, surface: null, notice: null, drop: EMPTY_DROP, agent: NO_AGENT, ...over,
});

export const doneFile = (over: Partial<DoneFile> = {}): DoneFile => ({
  id: 'f1', name: 'customers.csv', outName: 'customers.hussh.csv', before: 100, after: 0,
  counts: [{ type: 'email', count: 8 }, { type: 'phone', count: 8 }],
  kept: 'Same columns and rows. Only cells with findings changed.', ...over,
});

export const summary = (over: Partial<Summary> = {}): Summary => ({
  exposure: null, pastes: 0, cleaned: 0, filesCleaned: 0, destinations: [], whispers: [], syncedAt: null, offline: false, ...over,
});
