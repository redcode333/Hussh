/**
 * The drop zone: one file at a time through the worker, then the cleaned copy next
 * to the original and a masked record for security. The file itself goes nowhere.
 */
import { randomUUID } from 'node:crypto';
import { stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { Band, Bands, CompanyList, FindingType, Vault } from '@hussh/engine';
import { RECENT, type DoneFile, type DropState, type DropView, type RecentFile } from '../../../shared/drop.ts';
import { kindOf, LIMITS, typeOf, type SentFinding } from './clean.ts';
import { Cancelled, type Scan, type ScanJob, type ScanResult } from './scanner.ts';

export interface FileEvent {
  kind: 'file';
  destination: { app: 'Drop zone'; domain: ''; accountType: 'unknown' };
  findings: SentFinding[];
  score: number;
  band: Band;
  action: 'cleaned' | 'allowed';
  ts: string;
  file: { type: string; size: string; before: number; counts: Partial<Record<FindingType, number>> };
}

export interface DropDeps {
  scan: Scan;
  placeholders(): Vault;
  /** Takes the file's placeholders into the vault. False if one was taken meanwhile. */
  reserve(map: Vault): Promise<boolean>;
  rules(): { bands: Bands; fingerprintSalt: string; companyList?: CompanyList };
  report(event: FileEvent): void;
  /** A cleaned copy was written: counted apart from pastes. */
  cleanedOne(ts: number): void;
  now(): number;
  changed(): void;
}

const KB = 1024;
const sizeBucket = (bytes: number): string =>
  bytes < 100 * KB ? '<100KB' : bytes < KB * KB ? '100KB-1MB' : bytes < 10 * KB * KB ? '1-10MB' : '10-50MB';
const bandOf = (score: number, bands: Bands): Band =>
  score >= bands.hold ? 'hold' : score >= bands.clean ? 'clean' : score >= bands.warn ? 'warn' : 'allow';

/** Writes beside the original, adding -2, -3 and so on rather than replacing anything. */
async function writeCopy(folder: string, name: string, bytes: Uint8Array): Promise<string> {
  const [, stem = name, ending = ''] = /^(.*\.hussh)(\.[^.]*)?$/.exec(name) ?? [];
  for (let n = 1; ; n++) {
    const path = join(folder, n === 1 ? name : `${stem}-${n}${ending}`);
    try {
      await writeFile(path, bytes, { flag: 'wx' });
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || n >= 1000) {
        throw new Error('Could not write the cleaned copy next to the file', { cause: error });
      }
    }
  }
}

export function createDropZone(deps: DropDeps) {
  let state: DropState = { phase: 'empty' };
  let recent: RecentFile[] = [];
  let queue: string[] = [];
  let job: ScanJob | null = null;
  let running: Promise<void> | null = null;
  /** Bumped by Cancel: whatever belongs to an earlier turn is dropped. */
  let turn = 0;
  const outputs = new Map<string, string>();

  const show = (next: DropState): void => {
    state = next;
    deps.changed();
  };

  async function scanned(path: string, name: string, mine: number): Promise<ScanResult> {
    // The clipboard may take a number while the file is being read: then read it again.
    for (let attempt = 0; attempt < 3; attempt++) {
      const { fingerprintSalt: salt, companyList } = deps.rules();
      job = deps.scan({ path, vault: deps.placeholders(), salt, companyList }, (progress) => {
        if (mine === turn) show({ phase: 'scanning', name, progress, waiting: queue.length });
      });
      const result = await job.result;
      if (mine !== turn) throw new Cancelled();
      if (await deps.reserve(result.map)) return result;
    }
    throw new Error('Too much was copied while reading. Try the file again');
  }

  async function clean(path: string, mine: number): Promise<void> {
    const name = basename(path);
    try {
      show({ phase: 'scanning', name, progress: 0, waiting: queue.length });
      if (!kindOf(name)) {
        const ending = /\.[^.]+$/.exec(name)?.[0];
        throw new Error(ending ? `Hussh cannot read ${ending} files` : 'Hussh cannot read a file without an extension');
      }
      const info = await stat(path).catch(() => null);
      if (!info?.isFile()) throw new Error('Hussh can only read files, not folders');
      if (info.size > LIMITS.fileBytes) throw new Error('This file is larger than 50 MB');
      const result = await scanned(path, name, mine);
      const out = result.clean ? null : await writeCopy(dirname(path), result.outName, result.bytes);
      const id = randomUUID();
      if (out) outputs.set(id, out);
      // A copy not made has no layout to speak of; what was not looked at still matters.
      const note = out ? result.note : ['pdf', 'docx', 'xlsx'].includes(typeOf(name)) ? 'Text in pictures is not read' : undefined;
      const file: DoneFile = {
        id, name, before: result.before, after: result.after,
        ...(out ? { outName: basename(out) } : {}),
        ...(result.unchecked ? { unchecked: result.unchecked } : {}),
        counts: Object.entries(result.counts).map(([type, count]) => ({ type: type as FindingType, count })).sort((a, b) => b.count - a.count),
        kept: result.kept,
        ...(note ? { note } : {}),
      };
      recent = [{ id, name, before: file.before, after: file.after }, ...recent].slice(0, RECENT);
      deps.report({
        kind: 'file',
        destination: { app: 'Drop zone', domain: '', accountType: 'unknown' },
        findings: result.findings.slice(0, 500),
        score: result.after,
        band: bandOf(result.after, deps.rules().bands),
        action: out ? 'cleaned' : 'allowed',
        ts: new Date(deps.now()).toISOString(),
        file: { type: typeOf(name), size: sizeBucket(result.size), before: result.before, counts: result.counts },
      });
      if (out) deps.cleanedOne(deps.now());
      show({ phase: 'done', file });
    } catch (error) {
      if (mine !== turn || error instanceof Cancelled) return;
      show({ phase: 'error', name, message: error instanceof Error ? error.message : 'Hussh could not read this file' });
    }
  }

  async function drain(): Promise<void> {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) await clean(path, turn);
    job = null;
  }

  return {
    view: (): DropView => ({ ...state, recent }),
    /** Files to clean, in turn. Resolves when there are none left. */
    add(paths: string[]): Promise<void> {
      // A cleaned copy dragged out can land back on the island.
      const own = new Set([...outputs.values()].map((p) => resolve(p).toLowerCase()));
      queue.push(...paths.filter((p) => p && !own.has(resolve(p).toLowerCase())));
      running ??= drain().finally(() => {
        running = null;
      });
      return running;
    },
    cancel(): void {
      turn++;
      queue = [];
      job?.cancel();
      show({ phase: 'empty' });
    },
    /** "Drop another". */
    reset(): void {
      if (state.phase !== 'scanning') show({ phase: 'empty' });
    },
    /** Where a cleaned copy is, for dragging it out or showing it. */
    output: (id: string): string | undefined => outputs.get(id),
  };
}
