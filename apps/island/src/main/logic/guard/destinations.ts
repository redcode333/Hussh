/** Which window in front is an AI tool, from its address, title and process name. */
import type { AccountType, CompanyTool, Exposure } from '../../../shared/types.ts';
import type { Dest } from './machine.ts';

export interface ForegroundWindow {
  title: string;
  /** The application's display name. */
  name: string;
  path: string;
  /** Given by macOS; read from the address bar for Chrome and Edge on Windows. */
  url?: string;
  /** The address is still being read. */
  pending?: boolean;
}

/** The part of a trust registry entry the laptop uses. */
export interface TrustEntry {
  match: string;
  name: string;
  accountType: AccountType;
  exposure: Exposure;
  source?: string;
}

/** How the server marks a site it listed only because a laptop used it. */
const SEEN = 'seen on a laptop';

interface Tool {
  key: string;
  name: string;
  domains: string[];
  title: RegExp;
  processes: string[];
}

const tool = (key: string, name: string, domains: string[], title: RegExp, processes: string[] = [key]): Tool => ({
  key, name, domains, title, processes,
});

/** Used with or without a server. */
const BUILT_IN: Tool[] = [
  tool('chatgpt', 'ChatGPT', ['chatgpt.com', 'chat.openai.com'], /\bChatGPT\b/i),
  tool('claude', 'Claude', ['claude.ai'], /\bClaude\b/),
  tool('gemini', 'Gemini', ['gemini.google.com'], /\bGemini\b/),
  tool('copilot', 'Microsoft Copilot', ['copilot.microsoft.com'], /\bCopilot\b/, ['copilot', 'm365copilot']),
  tool('perplexity', 'Perplexity', ['perplexity.ai'], /\bPerplexity\b/),
  tool('deepseek', 'DeepSeek', ['chat.deepseek.com'], /\bDeepSeek\b/i),
  tool('poe', 'Poe', ['poe.com'], /\bPoe\b/),
];

const BROWSERS = /^(chrome|google chrome|msedge|microsoft edge|firefox|mozilla firefox|brave|brave browser|opera|vivaldi|arc|safari|chromium)$/;
const AI_WORDS = [/\bAI\b/, /GPT\b/, /\bchat\b/i, /\bassistant\b/i];

const word = (name: string): RegExp =>
  new RegExp(`(?<!\\w)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'i');

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};
const under = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

export function classify(window: ForegroundWindow, trust: readonly TrustEntry[], company?: CompanyTool): Dest | null {
  const names = [window.name, (window.path.split(/[\\/]/).pop() ?? '').replace(/\.(exe|app)$/i, '')].map((n) => n.toLowerCase());
  const host = window.url ? hostOf(window.url) : '';

  const listed = (key: string, name: string, domains: string[]): Dest => {
    const entry = trust.find((t) => domains.includes(t.match));
    return {
      key, name, domain: domains[0] ?? '',
      accountType: entry?.accountType ?? 'unknown', exposure: entry?.exposure ?? 1,
    };
  };
  const companyDest = (tool_: CompanyTool): Dest => {
    const domain = hostOf(tool_.url);
    const entry = trust.find((t) => t.match === domain);
    return { key: 'company', name: tool_.name, domain, accountType: entry?.accountType ?? 'company', exposure: entry?.exposure ?? 0.4 };
  };

  /** A registry entry that is not built in. One nobody has checked since a laptop found it is still unknown. */
  const fromRegistry = (entry: TrustEntry): Dest => {
    const dest = listed(entry.match, entry.name, [entry.match]);
    return entry.source === SEEN && entry.accountType === 'unknown' ? { ...dest, key: 'unknown' } : dest;
  };

  if (host) {
    if (company && under(host, hostOf(company.url))) return companyDest(company);
    const known = BUILT_IN.find((t) => t.domains.some((d) => under(host, d)));
    if (known) return listed(known.key, known.name, known.domains);
    const added = trust.find((t) => under(host, t.match));
    if (added) return fromRegistry(added);
  }

  if (!names.some((n) => BROWSERS.test(n))) {
    const app = BUILT_IN.find((t) => t.processes.some((p) => names.includes(p)));
    return app ? listed(app.key, app.name, app.domains) : null;
  }

  const { title } = window;
  if (company && word(company.name).test(title)) return companyDest(company);
  const known = BUILT_IN.find((t) => t.title.test(title));
  if (known) return listed(known.key, known.name, known.domains);
  const added = trust.find((t) => word(t.name).test(title));
  if (added) return fromRegistry(added);
  if (AI_WORDS.some((w) => w.test(title))) {
    return { key: 'unknown', name: 'Unknown AI tool', domain: host, accountType: 'unknown', exposure: 1 };
  }
  return null;
}
