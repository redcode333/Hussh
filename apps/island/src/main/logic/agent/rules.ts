/**
 * What a coding agent may do. Decided here with the engine; the hook only asks.
 * Nothing a file holds ever leaves this module: only counts and a short reason.
 */
import { open, readdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { detect, mask, type CompanyList, type Finding, type FindingType, type Severity } from '@hussh/engine';
import { maskable } from '../../../shared/findings.ts';
import { parse, type Command } from './shell.ts';

export interface ToolCall {
  tool_name: string;
  tool_input: Record<string, unknown>;
  cwd?: string;
}

export interface Verdict {
  decision: 'allow' | 'deny';
  /** For Claude, when held. */
  reason?: string;
  /** "read .env": for the Agents tab, masked. */
  summary: string;
  /** Short words for the held card. */
  detail?: string;
  /** How many of each kind, never the values: this is all that leaves the module. */
  counts: Partial<Record<FindingType, number>>;
  /** The highest severity found, for the score sent with the event. */
  severity?: Severity;
}

const SECRET_NAME = /^(\.env.*|.*\.(pem|key|p12|pfx)|id_rsa.*|.*credentials.*|secrets\..*)$/i;
/** .hussh holds the token the hook speaks to the island with. */
const SECRET_FOLDER = /(^|\/)\.(aws|ssh|gnupg|hussh)(\/|$)/i;
/** Committed on purpose, to show which values are needed: held only if a real one was left in. */
const TEMPLATE = /^\.env\.(example|sample|template)$/i;
/** "<your-key>" and the like: the engine already rates "changeme" and "your-key" as medium. */
const FILL_IN = /^<[^<>]*>$/;
const SECRET_WORDS = /pass(word|wd)?|secret|token|api_?key/i;
const SECRET_VAR = /(SECRET|TOKEN|PASSWORD|PASSWD|_KEY|APIKEY|CREDENTIAL)/i;
const ENV_REF = /\$(?:env:|\{)?([A-Za-z_]\w*)|%([A-Za-z_]\w*)%/g;

const READERS = new Set('cat type more less head tail get-content gc bat nl tac strings xxd od base64 sed awk grep egrep fgrep rg findstr select-string sls'.split(' '));
const SEARCHERS = new Set('grep egrep fgrep rg findstr select-string sls'.split(' '));
const SENDERS = new Set('curl wget invoke-webrequest iwr invoke-restmethod irm scp sftp rsync'.split(' '));
const PRINTERS = new Set('echo printf write-output write-host'.split(' '));
const INTERPRETERS = /^(python3?|node|ruby|perl|php)$/;

/** A file read for scanning: enough for any source file, at both ends of a larger one. */
const SCAN_BYTES = 1024 * 1024;
const SEARCH_DEPTH = 3;
const SEARCH_FILES = 2000;

const slashes = (path: string): string => path.replaceAll('\\', '/');
export const isSecretPath = (path: string): boolean => {
  const clean = slashes(path).replace(/\/+$/, '');
  const name = clean.split('/').pop() ?? '';
  return SECRET_FOLDER.test(clean) || (SECRET_NAME.test(name) && !TEMPLATE.test(name));
};
const isTemplate = (path: string): boolean => TEMPLATE.test(slashes(path).split('/').pop() ?? '') && !isSecretPath(path);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

interface Held {
  what: string;
  /** Found in the file, if there is one to count. */
  findings?: Finding[];
}

async function contents(path: string): Promise<string | null> {
  try {
    const info = await stat(path);
    if (!info.isFile()) return null;
    const file = await open(path, 'r');
    try {
      const head = Buffer.alloc(Math.min(info.size, SCAN_BYTES));
      await file.read(head, 0, head.length, 0);
      if (info.size <= SCAN_BYTES) return head.toString('utf8');
      const tail = Buffer.alloc(Math.min(info.size - SCAN_BYTES, SCAN_BYTES));
      await file.read(tail, 0, tail.length, info.size - tail.length);
      return `${head.toString('utf8')}\n${tail.toString('utf8')}`;
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

/** Secret files under a folder, as far as a quick look goes. */
async function secretFiles(folder: string): Promise<string[]> {
  const found: string[] = [];
  let seen = 0;
  async function walk(dir: string, depth: number): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (++seen > SEARCH_FILES) return;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < SEARCH_DEPTH && entry.name !== 'node_modules' && entry.name !== '.git') await walk(path, depth + 1);
      } else if (isSecretPath(slashes(path).slice(slashes(folder).length + 1)) || isTemplate(path)) found.push(path);
    }
  }
  if (isSecretPath(folder) || isTemplate(folder)) return [folder];
  await walk(folder, 0);
  return found;
}

function matcher(pattern: string): (text: string) => boolean {
  try {
    const expression = new RegExp(pattern.replaceAll('\\|', '|'), 'i');
    return (text) => expression.test(text);
  } catch {
    return (text) => text.toLowerCase().includes(pattern.toLowerCase());
  }
}

export async function decide(call: ToolCall, options: { companyList?: CompanyList } = {}): Promise<Verdict> {
  const cwd = call.cwd || process.cwd();
  const input = call.tool_input;
  const at = (path: string): string => (isAbsolute(path) ? path : resolve(cwd, path));
  const find = (text: string): Finding[] => detect(text, { companyList: options.companyList });
  const masked = (text: string): string => {
    const short = text.replace(/\s+/g, ' ').slice(0, 200);
    return mask(short, find(short)).text.slice(0, 80);
  };

  /** A secret file, counted if it can be read. */
  async function secretFile(path: string): Promise<Held> {
    const text = await contents(at(path));
    return { what: basename(slashes(path)), findings: text === null ? [] : maskable(find(text)).filter((f) => f.severity !== 'low') };
  }

  /** Any other file is held for what is critical in it. */
  async function critical(path: string): Promise<Held | null> {
    const text = await contents(at(path));
    const found = text === null ? [] : find(text).filter((f) => f.severity === 'critical');
    return found.length ? { what: basename(slashes(path)), findings: found } : null;
  }

  /** An example file is held for what does not look like a placeholder. */
  async function leftIn(path: string): Promise<Held | null> {
    const text = await contents(at(path));
    const found = text === null ? [] : maskable(find(text)).filter((f) => (f.severity === 'critical' || f.severity === 'high') && !FILL_IN.test(f.value ?? ''));
    return found.length ? { what: basename(slashes(path)), findings: found } : null;
  }

  /** A search that shows lines: held if any of them would come from a secret file. */
  async function search(pattern: string, folder: string): Promise<Held | null> {
    const matches = matcher(pattern);
    for (const path of await secretFiles(at(folder || '.'))) {
      const text = await contents(path);
      if (!text?.split('\n').some(matches)) continue;
      const held = isTemplate(path) ? await leftIn(path) : await secretFile(path);
      if (held) return held;
    }
    return null;
  }

  async function file(path: string): Promise<Held | null> {
    if (isSecretPath(path)) return secretFile(path);
    return isTemplate(path) ? leftIn(path) : critical(path);
  }

  /** `cat .en*` names files too. */
  async function expand(word: string): Promise<string[]> {
    if (!/[*?]/.test(word)) return [word];
    const cut = Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\'));
    const folder = word.slice(0, cut + 1);
    const pattern = new RegExp(`^${word.slice(cut + 1).replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 'i');
    const names = await readdir(at(folder || '.')).catch(() => []);
    const found = names.filter((n) => pattern.test(n)).map((n) => folder + n);
    return found.length ? found : [word];
  }

  /** git prints what a file held, even one that is not in the folder any more. */
  async function git(args: string[]): Promise<Held | null> {
    // Options before the subcommand; some take the next word.
    let i = 0;
    while (args[i]?.startsWith('-')) i += /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(args[i]!) ? 2 : 1;
    const [subcommand = '', ...rest] = args.slice(i);
    const patch = rest.some((a) => /^(-p|-u|--patch)$/.test(a));
    if (!(/^(show|diff|cat-file)$/.test(subcommand) || (subcommand === 'log' && patch))) return null;
    for (const arg of rest.filter((a) => !a.startsWith('-'))) {
      // "HEAD:.env" and ":0:.env" name the file after the last colon.
      const path = arg.slice(arg.lastIndexOf(':') + 1);
      if (isSecretPath(path)) return { what: basename(slashes(path)) };
      if (isTemplate(path)) {
        const held = await leftIn(path);
        if (held) return held;
      }
    }
    return null;
  }

  async function command({ name, args, inputs }: Command): Promise<Held | null> {
    const line = [name, ...args].join(' ');
    const flags = args.filter((a) => a.startsWith('-') || (name === 'findstr' && a.startsWith('/')));
    const words = args.filter((a) => !flags.includes(a));

    if ((name === 'env' && words.every((a) => a.includes('='))) || (name === 'set' && args.length === 0) || (name === 'export' && args[0] === '-p')) {
      return { what: 'the environment variables' };
    }
    if (name === 'printenv' && (words.length === 0 || words.some((w) => SECRET_VAR.test(w)))) return { what: 'the environment variables' };
    if (/^(get-childitem|gci|dir|ls|get-item)$/.test(name) && words.some((w) => /^env:/i.test(w))) return { what: 'the environment variables' };
    if (PRINTERS.has(name) && [...line.matchAll(ENV_REF)].some((m) => SECRET_VAR.test(m[1] ?? m[2] ?? ''))) {
      return { what: 'a secret environment variable' };
    }

    if (name === 'git') {
      const held = await git(args);
      if (held) return held;
    }

    if (SEARCHERS.has(name)) {
      const recursive = name === 'rg' || flags.some((f) => /^-[a-z]*r|^--recursive|^\/s$/i.test(f)) || flags.includes('-Recurse');
      const pattern = words[0] ?? '';
      if (recursive) {
        if (SECRET_WORDS.test(pattern)) return { what: 'a search for passwords and keys' };
        const held = await search(pattern, words[1] ?? '.');
        if (held) return held;
      }
    }

    if (READERS.has(name) || inputs.length > 0) {
      // The first word of a search is what to look for, not a file.
      const named = SEARCHERS.has(name) && !/^(select-string|sls)$/.test(name) ? words.slice(1) : words;
      for (const word of [...(READERS.has(name) ? named : []), ...inputs]) {
        for (const path of await expand(word)) {
          const held = await file(path);
          if (held) return held;
        }
      }
    }

    if (INTERPRETERS.test(name) && flags.some((f) => /^-(c|e|p|r)$/.test(f))) {
      const named = args.join(' ').match(/[\w./\\~-]*[\w.-]+/g)?.find((word) => isSecretPath(word) && /[./\\]|^id_rsa/.test(word));
      if (named) return secretFile(named);
    }

    if (SENDERS.has(name)) {
      const copies = name === 'scp' || name === 'sftp' || name === 'rsync';
      for (let i = 0; i < args.length; i++) {
        const [, flag = args[i]!, attached] = /^(--?[\w-]+)=(.*)$/.exec(args[i]!) ?? [];
        const value = (attached ?? args[i]!).replace(/^[\w-]*=?@/, '').replace(/^@/, '');
        const sent = !/^https?:/i.test(value) && (copies || !/^-(i|-identity)$/.test(args[i - 1] ?? ''));
        if (sent && isSecretPath(value)) return secretFile(value);
        if (sent && isTemplate(value)) {
          const held = await leftIn(value);
          if (held) return held;
        }
        // What is uploaded or posted: the option itself, or the word after it.
        const isData = /^(-d|--data[\w-]*|--form[\w-]*|-F|-T|--upload-file|--post-data|--post-file|--body-data|--body-file|-body|-infile|-form|--json)$/i;
        const data = isData.test(flag) ? (attached ?? args[i + 1] ?? '') : /^https?:/i.test(args[i]!) ? args[i]! : '';
        if (isData.test(flag) && data.includes('$') && [...data.matchAll(ENV_REF)].length > 0) return { what: 'an environment variable being sent' };
        if ([...data.matchAll(ENV_REF)].some((m) => SECRET_VAR.test(m[1] ?? m[2] ?? ''))) return { what: 'a secret environment variable being sent' };
        if (/^https?:/i.test(args[i]!) && secretInUrl(args[i]!)) return { what: 'a secret in a web address' };
      }
    }
    return null;
  }

  function secretInUrl(address: string): boolean {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return false;
    }
    if (url.password) return true;
    const parts = [...url.searchParams, ...new URLSearchParams(url.hash.slice(1))];
    return parts.some(([name, value]) => find(`${name}=${value}`).some((f) => f.severity === 'critical' || f.severity === 'high'));
  }

  let held: Held | null = null;
  let summary = masked(call.tool_name);
  const path = str(input['file_path']) || str(input['notebook_path']);

  if (/^(Read|NotebookRead)$/.test(call.tool_name)) {
    summary = `read ${masked(shown(path, cwd))}`;
    held = await file(path);
  } else if (/^(Edit|MultiEdit|NotebookEdit)$/.test(call.tool_name)) {
    summary = `edit ${masked(shown(path, cwd))}`;
    if (isSecretPath(path)) held = await secretFile(path);
  } else if (call.tool_name === 'Grep' || call.tool_name === 'Glob') {
    const where = str(input['path']);
    const glob = call.tool_name === 'Glob' ? str(input['pattern']) : str(input['glob']);
    summary = `${call.tool_name.toLowerCase()} ${masked(str(input['pattern']))}`;
    if (where && isSecretPath(where)) held = await secretFile(where);
    else if (glob && isSecretPath(glob.replaceAll('*', ''))) held = { what: 'a search for secret files' };
    else if (call.tool_name === 'Grep' && input['output_mode'] === 'content') held = await search(str(input['pattern']), where);
  } else if (call.tool_name === 'Bash' || call.tool_name === 'PowerShell') {
    const text = str(input['command']);
    summary = masked(text);
    for (const one of parse(text)) {
      held = await command(one);
      if (held) break;
    }
  } else if (call.tool_name === 'WebFetch') {
    const url = str(input['url']);
    summary = `fetch ${masked(url.split(/[?#]/)[0] ?? '')}`;
    if (secretInUrl(url)) held = { what: 'a secret in a web address' };
  } else if (path) summary = `${masked(call.tool_name)} ${masked(shown(path, cwd))}`;

  if (!held) return { decision: 'allow', summary, counts: {} };
  const findings = held.findings ?? [];
  const counts: Verdict['counts'] = {};
  for (const f of findings) counts[f.type] = (counts[f.type] ?? 0) + 1;
  const what = masked(held.what);
  const allCritical = findings.length > 0 && findings.every((f) => f.severity === 'critical') && !isSecretPath(held.what);
  const detail = findings.length
    ? `${what} contains ${findings.length} ${allCritical ? 'critical ' : ''}${findings.length === 1 ? 'secret' : 'secrets'}`
    : isSecretPath(held.what) ? `${what} is a file that holds secrets` : `that is ${what}`;
  return {
    decision: 'deny',
    reason: `Hussh held this: ${detail}. Ask the user to share only what’s needed.`,
    summary,
    detail,
    counts,
    severity: (['critical', 'high', 'medium', 'low'] as const).find((level) => findings.some((f) => f.severity === level)) ?? 'high',
  };
}

/** A path as the Agents tab shows it: inside the project, without the rest. */
function shown(path: string, cwd: string): string {
  const all = slashes(path);
  const root = `${slashes(cwd).replace(/\/+$/, '')}/`;
  return all.toLowerCase().startsWith(root.toLowerCase()) ? all.slice(root.length) : all.split('/').slice(-2).join('/');
}
