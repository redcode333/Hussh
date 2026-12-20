import { entropy } from '../checks.ts';
import { decodeBase64 } from '../normalize.ts';
import type { FindingType, Severity } from '../types.ts';
import type { Hit } from './hit.ts';

const EDGE = '(?<![A-Za-z0-9])';
const at = (source: string): RegExp => new RegExp(EDGE + source, 'g');

const PATTERNS: [FindingType, RegExp, Severity?][] = [
  ['private-key', /-----BEGIN (?:[A-Z0-9]{1,20} ){0,3}PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]*?-----END (?:[A-Z0-9]{1,20} ){0,3}PRIVATE KEY(?: BLOCK)?-----|[\s\S]*)/g],
  ['aws-access-key', at('(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])')],
  ['github-token', at('(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})')],
  ['stripe-key', at('(?:sk|rk)_live_[A-Za-z0-9]{16,247}')],
  ['stripe-key', at('(?:sk|rk)_test_[A-Za-z0-9]{16,247}'), 'medium'],
  ['slack-token', at('xox[abposr]-[A-Za-z0-9-]{10,250}')],
  ['google-api-key', at('AIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])')],
  ['anthropic-key', at('sk-ant-[A-Za-z0-9_-]{20,250}')],
  ['openai-key', at('sk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,250}')],
  ['jwt', at('eyJ[A-Za-z0-9_-]{5,4096}\\.eyJ[A-Za-z0-9_-]{5,8192}\\.[A-Za-z0-9_-]{5,1024}')],
  ['connection-string', /(?<![A-Za-z0-9+.-])[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/'"]{0,128}:[^\s@/'"]{1,256}@[^\s'"`<>]{1,512}/gi],
];

const KEYWORD = /(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)[A-Za-z0-9_.-]{0,40}["']?[ \t]{0,4}(=>|[:=])[ \t]{0,4}/gi;
const VALUE = /"([^"\n]{1,512})"|'([^'\n]{1,512})'|([^\s"']{1,512})/y;
const PLACEHOLDER = /^(?:changeme|change[_-]me|example|dummy|sample|test|password|secret|your[_-].*|x{3,}|\*{3,}|\.{3,})$/i;

/** Skip code and prose that only look like `key = value`. */
function notASecret(value: string, quoted: boolean, separator: string): boolean {
  if (value.length < 4 || /^(?:null|none|nil|undefined|true|false)$/i.test(value)) return true;
  if (/^(?:\$\{|\$[A-Z_]|\{\{|\[[A-Z_]+_\d+\]|process\.env|os\.environ|import\.meta)/.test(value)) return true;
  if (quoted) return false;
  if (/[()[\]{}]/.test(value)) return true; // a call or an index
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value)) return true; // property access
  if (/^(?:string|number|boolean|str|int|bool)\|?$/.test(value)) return true;
  return separator === ':' && /^[A-Za-z]+[.!?]?$/.test(value); // "password: please ..."
}

const ENV_PREFIX = /^[ \t]*(?:export )?[A-Z][A-Z0-9_]*=$/;

/** An unquoted value ends at the next `name=` field, a closing tag or trailing punctuation. */
const trimValue = (raw: string): string =>
  (raw.split(/[;,&](?=[A-Za-z_][\w.-]{0,30}=)|<\//)[0] ?? '').replace(/[;,]+$/, '');

/** UI text such as 'private key' or 'Slack token' names a secret; it is not one. */
const isLabel = (value: string): boolean =>
  /^[A-Za-z]+(?: [A-Za-z]+)+$/.test(value) && /\b(?:key|token|password|secret)\b/i.test(value);

function assignments(text: string): Hit[] {
  const hits: Hit[] = [];
  KEYWORD.lastIndex = 0;
  for (let m = KEYWORD.exec(text); m; m = KEYWORD.exec(text)) {
    VALUE.lastIndex = KEYWORD.lastIndex;
    const v = VALUE.exec(text);
    if (!v) continue;
    const quoted = v[3] === undefined;
    // On a .env line everything up to the first space is the value.
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const env = !quoted && ENV_PREFIX.test(text.slice(lineStart, KEYWORD.lastIndex));
    const value = v[1] ?? v[2] ?? (env ? (v[3] ?? '') : trimValue(v[3] ?? ''));
    if (notASecret(value, quoted || env, m[1] ?? '=') || isLabel(value)) continue;
    const start = v.index + (quoted ? 1 : 0);
    hits.push({
      type: 'secret-assignment',
      severity: PLACEHOLDER.test(value) ? 'medium' : 'critical',
      start,
      end: start + value.length,
    });
  }
  return hits;
}

const charClass = (c: string): number => (/[a-z]/.test(c) ? 0 : /[A-Z]/.test(c) ? 1 : /\d/.test(c) ? 2 : 3);

/** Random strings switch between lower, upper and digits far more often than names and paths. */
function looksRandom(token: string): boolean {
  if (!/\d/.test(token) || !/[A-Za-z]/.test(token) || entropy(token) < 3.5) return false;
  let switches = 0;
  for (let i = 1; i < token.length; i++) {
    if (charClass(token.charAt(i)) !== charClass(token.charAt(i - 1))) switches++;
  }
  if (switches / (token.length - 1) < 0.3) return false;
  const inWords = (token.match(/[a-z]{3,}/g) ?? []).join('').length;
  return inWords / token.length < 0.45;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Git SHAs, digests, UUIDs and lockfile integrity hashes are random but not secret. */
function allowlisted(token: string, before: string): boolean {
  if (/^(?:sha1|sha256|sha384|sha512)-/i.test(token) || /(?:sha\d+[-:]|h1:)$/i.test(before)) return true;
  const rest = token.replace(UUID, '').replace(/(?<![A-Za-z0-9])[0-9a-f]{32,}(?![A-Za-z0-9])/gi, '');
  // What is left is too short to be a secret, is hex, or is only the words of a path.
  return rest.length < 20 || /^[0-9a-f]+$/i.test(rest) || rest.split('/').every((part) => /^[A-Za-z._-]{0,19}$/.test(part));
}

function highEntropy(text: string): Hit[] {
  const hits: Hit[] = [];
  const pattern = /[A-Za-z0-9+/_-]{20,}={0,2}/g;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    let token = m[0];
    let start = m.index;
    // In a URL path, leave the leading words ("api/reset/") outside the secret.
    if (token.startsWith('/') || text.charAt(start - 1) === '/') {
      const words = /^\/?(?:(?:[a-z-]{1,19}|v\d{1,2})\/)+/.exec(token)?.[0].length ?? 0;
      token = token.slice(words);
      start += words;
      if (token.length < 20) continue;
    }
    if (token.length > 512 || allowlisted(token, text.slice(Math.max(0, start - 8), start))) continue;
    if (!looksRandom(token)) continue;
    if (/\s/.test(decodeBase64(token) ?? '')) continue; // encoded prose, scanned decoded instead
    hits.push({ type: 'high-entropy', severity: 'high', start, end: start + token.length });
  }
  return hits;
}

const KEY_WORD = /(?<![a-z])(?:api[_-]?key|api|key|secret|token|password)s?(?![a-z])/i;
const KEY_DISTANCE = 20;

/** Long hex is usually a digest. Next to a word like "key" or "token" it is treated as a secret. */
function keyedHex(text: string): Hit[] {
  const hits: Hit[] = [];
  const pattern = /(?<![A-Za-z0-9])[0-9a-f]{32,}(?![A-Za-z0-9])/gi;
  // "apiKey" reads as "api Key".
  const near = (s: string): boolean => KEY_WORD.test(s.replace(/([a-z])([A-Z])/g, '$1 $2'));
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const end = m.index + m[0].length;
    const before = text.slice(Math.max(0, m.index - KEY_DISTANCE), m.index);
    if (/(?:sha\d+[-:]|h1:)$/i.test(before)) continue; // lockfile integrity hash
    if (near(before) || near(text.slice(end, end + KEY_DISTANCE))) {
      hits.push({ type: 'high-entropy', severity: 'high', start: m.index, end });
    }
  }
  return hits;
}

export function detectSecrets(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const [type, pattern, severity] of PATTERNS) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      hits.push({ type, severity: severity ?? 'critical', start: m.index, end: m.index + m[0].length });
    }
  }
  return [...hits, ...assignments(text), ...highEntropy(text), ...keyedHex(text)];
}
