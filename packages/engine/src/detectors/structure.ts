import type { FindingType } from '../types.ts';
import type { Hit } from './hit.ts';

const NAME = '["`\\[]?([A-Za-z_][\\w$]{0,63}(?:\\.[A-Za-z_][\\w$]{0,63}){0,2})["`\\]]?';
const STOPWORDS = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'your', 'our', 'my', 'their', 'its', 'his', 'her', 'one', 'all', 'any', 'each']);

const piece = (type: FindingType, start: number, value: string, canonical = value.toLowerCase()): Hit => ({
  type, severity: 'low', start, end: start + value.length, canonical,
});

/** Run a pattern with the `d` flag and return the first group and its position. */
function* captures(text: string, pattern: RegExp): Generator<{ name: string; at: number; match: RegExpExecArray }> {
  pattern.lastIndex = 0;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const at = m.indices?.[1]?.[0];
    if (m[1] !== undefined && at !== undefined) yield { name: m[1], at, match: m };
  }
}

// Statements that are recognisable on their own.
const STATEMENTS = [
  new RegExp(`\\bcreate\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}(?=\\s*(?:\\(|as\\b))`, 'gid'),
  new RegExp(`\\binsert\\s+into\\s+${NAME}(?=\\s*\\(|\\s+(?:values|select)\\b)`, 'gid'),
  new RegExp(`\\bupdate\\s+${NAME}(?=\\s+set\\s+[\\w."]{1,64}\\s*=)`, 'gid'),
  new RegExp(`\\bdelete\\s+from\\s+${NAME}(?=\\s+where\\b|\\s*;)`, 'gid'),
];
const SELECT = new RegExp(`\\b(select)\\s+(?:distinct\\s+)?([^;]{1,400}?)\\s+(from)\\s+${NAME}`, 'gid');
const COLUMN = /^\s*(?:\*|[\w."]+(?:\.\*)?|\w+\([^()]*\))(?:\s+as\s+\w+)?\s*$/i;
const NEXT_TABLE = new RegExp(`^\\s*,\\s*${NAME}`, 'd');
const JOIN = new RegExp(`\\bjoin\\s+${NAME}(?=(?:\\s+(?:as\\s+)?\\w{1,30})?\\s+(?:on|using)\\b)`, 'gid');

function tables(text: string): Hit[] {
  const found = new Map<number, Hit>();
  const add = (name: string, at: number): void => {
    if (!STOPWORDS.has(name.toLowerCase())) found.set(at, piece('table-name', at, name));
  };
  for (const pattern of STATEMENTS) {
    for (const { name, at } of captures(text, pattern)) add(name, at);
  }

  SELECT.lastIndex = 0;
  for (let m = SELECT.exec(text); m; m = SELECT.exec(text)) {
    const [whole, select = '', columns = '', from = '', name = ''] = m;
    const at = m.indices?.[4]?.[0];
    if (at === undefined) continue;
    // "SELECT ... FROM" in capitals is SQL. In lower case the columns must look like columns.
    const shouted = select === 'SELECT' && from === 'FROM';
    if (!shouted && !columns.split(',').every((c) => COLUMN.test(c))) continue;
    add(name, at);

    // The rest of this statement: comma-separated tables and joins.
    const tailStart = m.index + whole.length;
    const tail = text.slice(tailStart, tailStart + 2000).split(/;|\n\s*\n/)[0] ?? '';
    const next = NEXT_TABLE.exec(tail);
    const nextAt = next?.indices?.[1]?.[0];
    if (next?.[1] && nextAt !== undefined) add(next[1], tailStart + nextAt);
    for (const join of captures(tail, JOIN)) add(join.name, tailStart + join.at);
  }
  return [...found.values()];
}

const FILE_EXTENSION = /\.(?:tsx?|jsx?|mjs|py|go|rb|java|php|vue|json|md|css|html)$/i;
const ID_SEGMENT = /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27}|(?=[a-f]*\d)[0-9a-f]{8,}|(?=.*\d)(?=.*[a-z])[\w-]{16,}|.*%40.*)$/i;

/** A path is an endpoint if it starts a word or follows a host, not if it is part of a file path. */
function startsEndpoint(before: string): boolean {
  const lead = /[^\s"'`(=<>[{,]*$/.exec(before)?.[0] ?? '';
  return lead === '' || /:\/\/[^/]+$/.test(lead) || /^(?:localhost|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,})?(?::\d+)?$/i.test(lead) && /[.:]|^localhost/.test(lead);
}

function paths(text: string): Hit[] {
  const hits: Hit[] = [];
  const pattern = /\/(?:api|v\d{1,2})(?:\/[A-Za-z0-9_.:{}~%-]{1,128}){1,16}/g;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const path = m[0].replace(/[.:]+$/, '');
    if (!startsEndpoint(text.slice(Math.max(0, m.index - 200), m.index)) || FILE_EXTENSION.test(path)) continue;
    // Ids are replaced so that one endpoint always reads the same.
    const canonical = path.split('/').map((s) => (ID_SEGMENT.test(s) ? ':id' : s.toLowerCase())).join('/');
    hits.push(piece('api-path', m.index, path, canonical));
  }
  return hits;
}

const BLOCK = /\b(?:type|input|interface)\s+([A-Z]\w{0,63})(?:\s+implements\s+[\w&, ]{1,200}?)?\s*\{([^{}]{0,2000})\}/gd;
const FIELD = /^\s*\w+(?:\([^()]*\))?\s*:\s*\[*[A-Z]\w*[!\]]*(?:\s*=\s*[^;,]+)?(?:\s+@\w+[^;,]*)?\s*$/;
const FRAGMENT = /\bfragment\s+\w+\s+on\s+([A-Z]\w{0,63})\s*\{/gd;
const ROOT_TYPES = new Set(['Query', 'Mutation', 'Subscription']);

function graphqlTypes(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const { name, at, match } of captures(text, BLOCK)) {
    const fields = (match[2] ?? '').split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'));
    // TypeScript ends fields with ; or , and uses lower-case string and number.
    if (fields.length > 0 && fields.every((line) => FIELD.test(line)) && !ROOT_TYPES.has(name)) {
      hits.push(piece('graphql-type', at, name));
    }
  }
  for (const { name, at } of captures(text, FRAGMENT)) hits.push(piece('graphql-type', at, name));
  return hits;
}

const SOURCE_FILE = /(?<![\w@.-])(?:[\w.-]{1,64}\/){0,8}[\w.-]{1,64}\.(?:[cm]?[jt]sx?|py|go|rb|java|kt|php|cs|rs|swift)(?![\w/])/g;
const AUTH_WORD = /^(?:auth|authn|authz|authenticat\w*|authori[sz]\w*|oauth2?|login|signin|sessions?|jwt)$/;
const AUTH_CODE: [string, RegExp][] = [
  ['jwt.verify', /\bjwt\.verify(?=\s*\()/g],
  ['passport', /\bpassport\.(?:use|authenticate|initialize|session)(?=\s*\()/g],
  ['bcrypt.compare', /\bbcrypt\.compare(?:Sync)?(?=\s*\()/g],
  ['oauth-client', /\bnew\s+(?:OAuth2Client|OAuth2Strategy|OAuth2)(?=\s*\()|\bclient_?id\b(?=[\s\S]{0,200}?\bredirect_?ur[il])/gi],
];

/** Split "userAuth/OAuthClient.ts" into lower-case words. */
const words = (path: string): string[] =>
  path.replace(/OAuth/g, 'Oauth').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/);

/** Sign-in code: files and folders named for it, and calls that check tokens or passwords. */
function authLogic(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const m of text.matchAll(SOURCE_FILE)) {
    if (words(m[0]).some((w) => AUTH_WORD.test(w))) hits.push(piece('auth-logic', m.index, m[0]));
  }
  for (const [name, pattern] of AUTH_CODE) {
    for (const m of text.matchAll(pattern)) hits.push(piece('auth-logic', m.index, m[0], name));
  }
  return hits;
}

/** Names that describe how a system is built. Low on their own; Whispers adds them up. */
export const detectStructure = (text: string): Hit[] => [...tables(text), ...paths(text), ...graphqlTypes(text), ...authLogic(text)];
