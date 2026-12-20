import type { Store } from '../db/open.ts';
import type { Context } from './context.ts';
import type { TrustEntry } from './schemas.ts';

const TOOLS: [string, string][] = [
  ['chatgpt.com', 'ChatGPT'], ['chat.openai.com', 'ChatGPT (old address)'], ['claude.ai', 'Claude'],
  ['gemini.google.com', 'Gemini'], ['copilot.microsoft.com', 'Microsoft Copilot'], ['GitHub Copilot', 'GitHub Copilot'],
  ['perplexity.ai', 'Perplexity'], ['chat.deepseek.com', 'DeepSeek'], ['chat.mistral.ai', 'Le Chat'],
  ['grok.com', 'Grok'], ['poe.com', 'Poe'], ['meta.ai', 'Meta AI'],
];

export const trustEntries = async ({ store: { db, t } }: Context): Promise<TrustEntry[]> =>
  (await db.select().from(t.trust).orderBy(t.trust.match)).map((r) => JSON.parse(r.entry) as TrustEntry);

/**
 * Terms depend on the plan and change over time, and none were checked. So every
 * such field is "unknown" and exposure is the worst case until an admin sets it.
 */
export async function seedTrust({ db, t }: Store): Promise<void> {
  for (const [match, name] of TOOLS) {
    const entry: TrustEntry = {
      match, name, trainsOnInputs: 'unknown', retention: 'unknown', enterpriseTier: 'unknown',
      accountType: 'unknown', exposure: 1, source: 'unverified seed', checkedAt: 'unknown',
    };
    await db.insert(t.trust).values({ match, entry: JSON.stringify(entry) }).onConflictDoNothing();
  }
}
