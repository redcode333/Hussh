/** The drop zone, as the main process and the screen both see it. */
import type { FindingType } from '@hussh/engine';

export interface TypeCount {
  type: FindingType;
  count: number;
}

export interface RecentFile {
  id: string;
  name: string;
  before: number;
  after: number;
}

export interface DoneFile extends RecentFile {
  /** Absent when there was nothing to clean, and so no copy. */
  outName?: string;
  /** Files in a zip that could not be read. */
  unchecked?: number;
  counts: TypeCount[];
  /** What stayed as it was. */
  kept: string;
  note?: string;
}

export type DropState =
  | { phase: 'empty' }
  | { phase: 'scanning'; name: string; progress: number; waiting: number }
  | { phase: 'done'; file: DoneFile }
  | { phase: 'error'; name: string; message: string };

export type DropView = DropState & { recent: RecentFile[] };

export const RECENT = 5;
export const EMPTY_DROP: DropView = { phase: 'empty', recent: [] };
