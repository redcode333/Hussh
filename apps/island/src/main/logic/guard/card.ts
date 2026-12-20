/** What can be done with one copied text: clean it, or fill placeholders back in. */
import { createMaskSession, mask, type Finding, type MaskSession, type Severity, type Vault } from '@hussh/engine';
import { maskable, worstSeverity } from '../../../shared/findings.ts';

const PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;
const isPlaceholder = (value: string): boolean => /^\[[A-Z_]+_\d+\]$/.test(value);

export const severityOf = (findings: readonly Finding[]): Severity => worstSeverity(maskable(findings));

/**
 * The text with the items at `hidden` replaced, and every item's placeholder.
 * All items are numbered first, so a list and a preview can never disagree.
 */
export function cleaned(text: string, findings: readonly Finding[], hidden: ReadonlySet<number>, session: MaskSession) {
  const items = maskable(findings);
  // Our own placeholders are not secrets, whatever stands in front of them.
  const fresh = items.filter((f) => !isPlaceholder(f.value));
  mask(text, fresh, session);
  const placeholders = items.map((f) => (isPlaceholder(f.value) ? f.value : (session.placeholders.get(f.value) ?? '')));
  return { text: mask(text, fresh.filter((f) => hidden.has(items.indexOf(f))), session).text, placeholders };
}

export function fillBack(text: string, vault: Vault): { text: string; count: number } {
  const used = new Set<string>();
  const filled = text.replace(PLACEHOLDER, (placeholder) => {
    if (!Object.hasOwn(vault, placeholder)) return placeholder;
    used.add(placeholder);
    return vault[placeholder]!;
  });
  return { text: filled, count: used.size };
}

/** A mask session that carries on from saved placeholders. */
export function restoreSession(vault: Vault): MaskSession {
  const session = createMaskSession();
  for (const [placeholder, value] of Object.entries(vault)) {
    const [, label = '', n = '0'] = /^\[([A-Z_]+)_(\d+)\]$/.exec(placeholder) ?? [];
    session.vault[placeholder] = value;
    session.placeholders.set(value, placeholder);
    session.counts.set(label, Math.max(session.counts.get(label) ?? 0, Number(n)));
  }
  return session;
}
