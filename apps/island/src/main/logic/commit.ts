import { fingerprint, mask, score, type Finding } from '@hussh/engine';
import { destinationFor } from './commit-destination.ts';
import { maskable, visible } from '../../shared/findings.ts';
import type { AccountType } from '../../shared/types.ts';

const PREVIEW = 500;

export interface Commit {
  /** What goes on the clipboard: the chosen items replaced by placeholders. */
  text: string;
  hidden: number;
  score: number;
  band: 'allow' | 'warn' | 'clean' | 'hold';
  action: 'allowed' | 'cleaned';
  /** For the server: every item masked, even ones the user left visible. */
  preview: string;
}

export function buildCommit(text: string, findings: readonly Finding[], hidden: ReadonlySet<number>, accountType: AccountType): Commit {
  const chosen = maskable(findings).filter((_, i) => hidden.has(i));
  const risk = score(visible(findings, hidden), destinationFor(accountType));
  return {
    text: mask(text, chosen).text,
    hidden: chosen.length,
    score: risk.score,
    band: risk.band,
    action: chosen.length > 0 ? 'cleaned' : 'allowed',
    preview: mask(text, findings).text.slice(0, PREVIEW),
  };
}

/** The event sent to the server. It carries no raw value: only types, hashes and masked text. */
export function buildEvent(commit: Commit, findings: readonly Finding[], accountType: AccountType, salt: string, ts: string) {
  return {
    kind: 'paste' as const,
    destination: { app: 'Try-it box', domain: `${accountType}.try-it`, accountType },
    findings: findings.slice(0, 500).map((f) => {
      const print = fingerprint(f, salt);
      return { type: f.type, severity: f.severity, ...(print ? { fingerprint: print } : {}) };
    }),
    score: commit.score,
    band: commit.band,
    action: commit.action,
    maskedPreview: commit.preview,
    ts,
  };
}
