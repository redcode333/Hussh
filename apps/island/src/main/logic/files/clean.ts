/**
 * Reads one file, masks what is sensitive and returns the cleaned copy. Pure: it
 * touches no disk and no network, so it runs in a worker thread.
 */
import {
  detect, fingerprint, mask, score,
  type CompanyList, type Finding, type FindingType, type MaskSession, type Severity,
} from '@hussh/engine';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import mammoth from 'mammoth';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { maskable } from '../../../shared/findings.ts';

const MB = 1024 * 1024;
export const LIMITS = {
  fileBytes: 50 * MB,
  zipFiles: 200,
  zipBytes: 100 * MB,
  /** The dropped zip and one inside it. */
  zipDepth: 2,
  /** A large entry that unpacks to more than this many times its size is a bomb. */
  ratio: 100,
  ratioFrom: MB,
};
const CHUNK = 256 * 1024;
/** Placeholders kept for filling an AI reply back in. A customer table has hundreds of thousands. */
export const FILL_BACK = 20_000;
const SENT_FINDINGS = 500;
/** Matches the engine: this many different emails or phones are rated high. */
const BULK = 5;

export type Kind = 'text' | 'json' | 'yaml' | 'csv' | 'xlsx' | 'docx' | 'pdf' | 'zip';

const TEXT = new Set((
  'txt md log env js jsx ts tsx mjs cjs py java kt go rb php cs c h cpp hpp rs swift scala sql sh bash zsh ps1 psm1 bat cmd '
  + 'r lua pl dart vue svelte html css xml toml ini cfg conf properties tf'
).split(' '));
const OTHER: Record<string, Kind> = { json: 'json', yaml: 'yaml', yml: 'yaml', csv: 'csv', tsv: 'csv', xlsx: 'xlsx', docx: 'docx', pdf: 'pdf', zip: 'zip' };
const ENV = /^\.env(\.[\w-]+)*$/i;

const extension = (name: string): string => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
export const kindOf = (name: string): Kind | null =>
  ENV.test(name) ? 'text' : OTHER[extension(name)] ?? (TEXT.has(extension(name)) ? 'text' : null);
/** The short type reported to the server: never any part of the name but this. */
export const typeOf = (name: string): string => (ENV.test(name) ? 'env' : extension(name).slice(0, 8));

const AS_TEXT: Kind[] = ['docx', 'pdf'];
export function outName(name: string): string {
  if (ENV.test(name)) return `${name.slice(1)}.hussh.env`;
  const ext = extension(name);
  const stem = name.slice(0, -(ext.length + 1));
  return `${stem}.hussh.${AS_TEXT.includes(kindOf(name) ?? 'text') ? 'md' : ext}`;
}

/** A file that could not be read. Inside a zip it is left out. */
export class Unreadable extends Error {}
/** A file that must not be opened at all. */
export class Refused extends Error {}

export interface SentFinding {
  type: FindingType;
  severity: Severity;
  fingerprint?: string;
}

export interface Cleaned {
  outName: string;
  bytes: Uint8Array;
  counts: Partial<Record<FindingType, number>>;
  /** One per type and value, for the server. No values. */
  findings: SentFinding[];
  before: number;
  after: number;
  kept: string;
  note?: string;
  /** Nothing to hide was found, so there is no need for a copy. */
  clean: boolean;
  /** Files in a zip that could not be read. */
  unchecked: number;
  /** Placeholders this copy uses. */
  placeholders: string[];
}

export interface Options {
  session: MaskSession;
  companyList?: CompanyList;
  /** For fingerprints; empty until a policy has arrived. */
  salt: string;
  progress?(fraction: number): void;
}

const isPlaceholder = (value: string): boolean => /^\[[A-Z_]+_\d+\]/.test(value);

/** Collects what one file holds, and masks its pieces. */
function scanner({ session, companyList }: Options) {
  const found = new Map<string, Finding>();
  const left = new Map<string, Finding>();
  const used = new Set<string>();
  const key = (f: Finding): string => `${f.type}\n${f.canonical}`;

  function look(text: string, header?: string): Finding[] {
    const findings = detect(text, { companyList });
    if (!header) return findings;
    // A cell has lost its "password=": put the column name back and look again.
    const lead = `${header.trim().replace(/\W+/g, '_')}=`;
    const named = detect(lead + text, { companyList })
      .filter((f) => f.type === 'secret-assignment' && f.start >= lead.length)
      .map((f) => ({ ...f, start: f.start - lead.length, end: f.end - lead.length }));
    if (named.length === 0) return findings;
    return [...findings.filter((f) => named.every((n) => f.end <= n.start || f.start >= n.end)), ...named].sort((a, b) => a.start - b.start);
  }

  return {
    used,
    /** The text with everything that can be hidden masked. */
    scrub(text: string, header?: string): string {
      let out = text;
      // Masking can uncover something that was part of a larger match, so look again.
      for (let pass = 0; pass < 3; pass++) {
        const findings = look(out, pass === 0 ? header : undefined).filter((f) => !isPlaceholder(f.value));
        for (const f of findings) if (!found.has(key(f))) found.set(key(f), f);
        const hide = maskable(findings);
        if (hide.length === 0) {
          for (const f of findings) left.set(key(f), f);
          return out;
        }
        out = mask(out, hide, session).text;
        for (const f of hide) used.add(session.placeholders.get(f.value)!);
      }
      for (const f of look(out)) if (!isPlaceholder(f.value)) left.set(key(f), f);
      return out;
    },
    report(salt: string): Pick<Cleaned, 'counts' | 'findings' | 'before' | 'after'> {
      const rate = (list: Finding[]): Finding[] => {
        const distinct = (type: FindingType) => list.filter((f) => f.type === type).length;
        const bulk = new Set((['email', 'phone'] as const).filter((t) => distinct(t) >= BULK));
        return list.map((f) => ((f.type === 'email' || f.type === 'phone') && bulk.has(f.type) ? { ...f, severity: 'high' } : f));
      };
      const all = rate([...found.values()]);
      const counts: Cleaned['counts'] = {};
      for (const f of maskable(all)) counts[f.type] = (counts[f.type] ?? 0) + 1;
      const findings = new Map<string, SentFinding>();
      for (const f of all) {
        const print = salt ? fingerprint(f, salt) : null;
        findings.set(`${f.type}\n${f.severity}\n${print ?? ''}`, { type: f.type, severity: f.severity, ...(print ? { fingerprint: print } : {}) });
      }
      return { counts, findings: [...findings.values()].slice(0, SENT_FINDINGS), before: score(all).score, after: score(rate([...left.values()])).score };
    },
  };
}
type Scan = ReturnType<typeof scanner>;

// ---- text ----

interface Decoded {
  text: string;
  encode(text: string): Uint8Array;
}

function decode(bytes: Uint8Array): Decoded {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encode: (t) => new Uint8Array(Buffer.from(`\ufeff${t}`, 'utf16le')) };
  }
  if (bytes.includes(0)) throw new Unreadable('This does not look like a text file');
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, encode: (t) => strToU8(bom ? `\ufeff${t}` : t) };
  } catch {
    // Some older code page: one byte, one character, so nothing else changes.
    return { text: Buffer.from(bytes).toString('latin1'), encode: (t) => new Uint8Array(Buffer.from(t, 'latin1')) };
  }
}

/** Pieces that end at a line break, never inside a private key. */
function chunks(text: string): string[] {
  const out: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = text.indexOf('\n', at + CHUNK);
    end = end === -1 ? text.length : end + 1;
    const open = text.lastIndexOf('-----BEGIN', end);
    if (open >= at && text.indexOf('-----END', open) >= end - 1) {
      const close = text.indexOf('\n', text.indexOf('-----END', open));
      end = close === -1 ? text.length : close + 1;
    }
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

function scrubText(text: string, scan: Scan, progress?: Options['progress']): string {
  const pieces = chunks(text);
  return pieces.map((piece, i) => {
    const clean = scan.scrub(piece);
    progress?.((i + 1) / pieces.length);
    return clean;
  }).join('');
}

/** A masked number is no longer a number: put quotes round it. */
const quoteJson = (json: string): string =>
  json.replace(/"(?:[^"\\]|\\.)*"|\[[A-Z_]+_\d+\]/g, (part) => (part.startsWith('"') ? part : `"${part}"`));

/** A value starting with "[" would be read as a list. */
const quoteYaml = (yaml: string): string =>
  yaml.replace(
    /^([ \t]*(?:-[ \t]+)*(?:[^#\n"'[{]*?:[ \t]+)?)(\[[A-Z_]+_\d+\][^\n#]*?)([ \t]*\r?(?:#.*)?)$/gm,
    (_line, lead: string, value: string, rest: string) => (lead.trim() ? `${lead}'${value.replaceAll("'", "''")}'${rest}` : `${lead}${value}${rest}`),
  );

// ---- tables ----

function scrubCsv(text: string, tab: boolean, scan: Scan, progress?: Options['progress']): string {
  const parsed = Papa.parse<string[]>(text, { delimiter: tab ? '\t' : '', skipEmptyLines: false });
  // Unbalanced quotes: rows cannot be told apart, so treat it as plain text.
  if (parsed.errors.some((e) => e.type === 'Quotes')) return scrubText(text, scan, progress);
  const [header = []] = parsed.data;
  const rows = parsed.data.map((row, r) => {
    if (r % 500 === 0) progress?.(r / parsed.data.length);
    return row.map((cell, c) => (cell ? scan.scrub(cell, r > 0 ? header[c] : undefined) : cell));
  });
  return Papa.unparse(rows, { delimiter: parsed.meta.delimiter, newline: parsed.meta.linebreak });
}

/** Parts of an Office file that the cleaned copy drops, but that go out with the original. */
const HIDDEN = /^(?:docProps\/.*|xl\/(?:comments|threadedComments\/|persons\/).*|word\/(?:comments|header|footer|footnotes|endnotes)[^/]*)\.xml$/;
const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

/** What is in those parts counts as found: the original must not be called safe. */
function scanHidden(bytes: Uint8Array, scan: Scan): void {
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, { filter: (file) => HIDDEN.test(file.name) });
  } catch {
    throw new Unreadable('Could not open this file (is it damaged or password protected?)');
  }
  for (const part of Object.values(parts)) {
    const text = strFromU8(part)
      // Runs of one word go back together; every other tag ends a line.
      .replace(/<\/(?:\w+:)?[rt]>|<(?:\w+:)?[rt](?:\s[^>]*)?>/g, '')
      .replace(/<[^>]*>/g, '\n')
      .replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ENTITIES[name]!);
    scan.scrub(text);
  }
}

/** A new workbook holding only the values: no comments, links, names, properties or cached results. */
function cleanWorkbook(bytes: Uint8Array, scan: Scan, progress?: Options['progress']): Uint8Array {
  inspect(bytes);
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true });
  } catch {
    throw new Unreadable('Could not open this workbook (is it password protected?)');
  }
  const out = XLSX.utils.book_new();
  book.SheetNames.forEach((name, index) => {
    const sheet = book.Sheets[name]!;
    const copy: XLSX.WorkSheet = {};
    for (const keep of ['!ref', '!merges', '!cols'] as const) if (sheet[keep]) copy[keep] = sheet[keep] as never;
    const top = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).s.r : 0;
    for (const address of Object.keys(sheet)) {
      if (address.startsWith('!')) continue;
      const cell = sheet[address] as XLSX.CellObject;
      const at = XLSX.utils.decode_cell(address);
      const headerCell = sheet[XLSX.utils.encode_cell({ r: top, c: at.c })] as XLSX.CellObject | undefined;
      const header = at.r > top && typeof headerCell?.v === 'string' ? headerCell.v : undefined;
      if (cell.f) {
        // Not evaluated: the formula itself is what the file says.
        copy[address] = { t: 's', v: scan.scrub(`=${cell.f}`) };
      } else if (cell.v !== undefined && cell.t !== 'b' && cell.t !== 'e') {
        const value = String(cell.v);
        const clean = scan.scrub(value, header);
        copy[address] = clean === value ? { t: cell.t, v: cell.v, z: cell.z } : { t: 's', v: clean };
      } else if (cell.v !== undefined) {
        copy[address] = { t: cell.t, v: cell.v };
      }
    }
    const safe = scan.scrub(name) === name;
    XLSX.utils.book_append_sheet(out, copy, safe ? name : `Sheet ${index + 1} (renamed)`);
    progress?.((index + 1) / book.SheetNames.length);
  });
  // After the cells, so that their placeholders are numbered first.
  scanHidden(bytes, scan);
  return new Uint8Array(XLSX.write(out, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer);
}

// ---- documents ----

async function documentText(kind: 'docx' | 'pdf', bytes: Uint8Array): Promise<string> {
  let text: string;
  if (kind === 'docx') {
    inspect(bytes);
    try {
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    } catch {
      throw new Unreadable('Could not open this Word file');
    }
  } else {
    // Loaded only when there is a PDF: it brings a native module with it.
    const { PDFParse } = await import('pdf-parse');
    // The parser takes ownership of what it is given, so it gets a copy.
    const parser = new PDFParse({ data: new Uint8Array(bytes) });
    try {
      text = (await parser.getText()).pages.map((p) => p.text).join('\n\n');
    } catch {
      throw new Unreadable('Could not open this PDF (is it password protected?)');
    } finally {
      await parser.destroy();
    }
  }
  if (!text.trim()) {
    throw new Unreadable(kind === 'pdf' ? 'No text found. Scanned pages are pictures, which Hussh cannot read' : 'No text found in this file');
  }
  return text;
}

// ---- zip ----

interface Entry {
  name: string;
  size: number;
  unpacked: number;
}

/** What a zip says it holds, without unpacking it. Refuses bombs. */
function inspect(bytes: Uint8Array): Entry[] {
  const entries: Entry[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        if (!file.name.endsWith('/')) entries.push({ name: file.name, size: file.size, unpacked: file.originalSize });
        return false;
      },
    });
  } catch {
    throw new Unreadable('Could not open this zip (is it damaged or password protected?)');
  }
  const unpacked = entries.reduce((sum, e) => sum + e.unpacked, 0);
  if (entries.some((e) => e.unpacked > LIMITS.ratioFrom && e.unpacked > e.size * LIMITS.ratio)) {
    throw new Refused('This looks like a zip bomb: it unpacks to far more than it holds');
  }
  if (unpacked > LIMITS.zipBytes) throw new Refused('This unpacks to more than 100 MB');
  return entries;
}

interface Total {
  files: number;
  bytes: number;
  skipped: number;
}

/** The ending is set aside first: ".txt" after an address would be read as part of it. */
const safeName = (name: string, scan: Scan): string =>
  name.replaceAll('\\', '/').split('/').filter((part) => part && part !== '.' && part !== '..').map((part) => {
    const [, stem = part, ending = ''] = /^(.+?)(\.[A-Za-z0-9]{1,8})?$/.exec(part) ?? [];
    return `${scan.scrub(stem)}${ending}`;
  }).join('/');

async function cleanZip(bytes: Uint8Array, scan: Scan, depth: number, total: Total, progress?: Options['progress']): Promise<Uint8Array> {
  if (depth > LIMITS.zipDepth) throw new Refused('Zips inside zips go at most two deep');
  const entries = inspect(bytes);
  total.files += entries.length;
  total.bytes += entries.reduce((sum, e) => sum + e.unpacked, 0);
  if (total.files > LIMITS.zipFiles) throw new Refused(`A zip can hold at most ${LIMITS.zipFiles} files`);
  if (total.bytes > LIMITS.zipBytes) throw new Refused('This unpacks to more than 100 MB');
  if (entries.some((e) => e.unpacked > LIMITS.fileBytes)) throw new Refused('A file in this zip is larger than 50 MB');

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Unreadable('Could not open this zip (is it damaged or password protected?)');
  }
  const out: Zippable = {};
  let done = 0;
  for (const { name } of entries) {
    const base = name.slice(name.lastIndexOf('/') + 1);
    const kind = kindOf(base);
    try {
      if (!kind) throw new Unreadable('unsupported');
      const clean = await cleanOne(kind, files[name]!, scan, depth + 1, total);
      let target = safeName(AS_TEXT.includes(kind) ? name.replace(/\.[^./]+$/, '.md') : name, scan);
      for (let n = 2; target in out; n++) target = target.replace(/(-\d+)?(\.[^./]+)?$/, `-${n}$2`);
      out[target] = clean;
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      total.skipped++;
    }
    progress?.(++done / entries.length);
  }
  if (Object.keys(out).length === 0) throw new Unreadable('Nothing in this zip can be read');
  return zipSync(out);
}

// ---- one file ----

async function cleanOne(
  kind: Kind, bytes: Uint8Array, scan: Scan, depth: number, total: Total, progress?: Options['progress'],
): Promise<Uint8Array> {
  switch (kind) {
    case 'zip': return cleanZip(bytes, scan, depth, total, progress);
    case 'xlsx': return cleanWorkbook(bytes, scan, progress);
    case 'docx': {
      const body = strToU8(scrubText(await documentText(kind, bytes), scan, progress));
      scanHidden(bytes, scan);
      return body;
    }
    case 'pdf': return strToU8(scrubText(await documentText(kind, bytes), scan, progress));
    case 'csv': {
      const { text, encode } = decode(bytes);
      // A tab-separated file says so in its first line.
      const tab = (text.split('\n', 1)[0] ?? '').includes('\t');
      return encode(scrubCsv(text, tab, scan, progress));
    }
    case 'json':
    case 'yaml':
    case 'text': {
      const { text, encode } = decode(bytes);
      const clean = scrubText(text, scan, progress);
      return encode(kind === 'json' ? quoteJson(clean) : kind === 'yaml' ? quoteYaml(clean) : clean);
    }
  }
}

const KEPT: Record<Kind, string> = {
  text: 'Same format. Only the values found were masked.',
  json: 'Same format. Only the values found were masked.',
  yaml: 'Same format. Only the values found were masked.',
  csv: 'Same columns and rows. Only cells with findings changed.',
  xlsx: 'Values only, comments and styling not kept. Same sheets, rows and columns; formulas as text.',
  docx: 'The body text. Pictures, headers, comments and layout are left out.',
  pdf: 'The text of each page. Pictures and layout are left out.',
  zip: 'The same files, each cleaned the same way.',
};

/** The first ones, and the last of each kind so that later numbering starts after it. */
function toKeep(placeholders: string[]): string[] {
  if (placeholders.length <= FILL_BACK) return placeholders;
  const last = new Map<string, string>();
  for (const p of placeholders.slice(FILL_BACK)) {
    const [, label = '', n = ''] = /^\[([A-Z_]+)_(\d+)\]$/.exec(p) ?? [];
    if (Number(n) > Number(/(\d+)\]$/.exec(last.get(label) ?? '')?.[1] ?? 0)) last.set(label, p);
  }
  return [...placeholders.slice(0, FILL_BACK), ...last.values()];
}

export async function cleanFile(name: string, bytes: Uint8Array, options: Options): Promise<Cleaned> {
  const kind = kindOf(name);
  if (!kind) throw new Refused('Hussh cannot read this type of file');
  if (bytes.length > LIMITS.fileBytes) throw new Refused('This file is larger than 50 MB');
  const scan = scanner(options);
  const total: Total = { files: 0, bytes: 0, skipped: 0 };
  const out = await cleanOne(kind, bytes, scan, 1, total, options.progress);
  // A name can give away as much as what is in the file.
  const target = ENV.test(name) ? outName(name) : outName(safeName(name, scan));
  const placeholders = [...scan.used];
  const notes = [
    ...(AS_TEXT.includes(kind) ? ['Cleaned as text — layout not kept'] : []),
    ...(total.skipped ? [`${total.skipped} ${total.skipped === 1 ? 'file' : 'files'} left out: Hussh cannot read ${total.skipped === 1 ? 'it' : 'them'}`] : []),
    ...(placeholders.length > FILL_BACK ? [`Very many values: only the first ${FILL_BACK.toLocaleString('en-US')} can be filled back into a reply`] : []),
  ];
  const report = scan.report(options.salt);
  return {
    outName: target,
    bytes: out,
    ...report,
    clean: Object.keys(report.counts).length === 0,
    unchecked: total.skipped,
    kept: KEPT[kind],
    ...(notes.length ? { note: notes.join('. ') } : {}),
    placeholders: toKeep(placeholders),
  };
}
