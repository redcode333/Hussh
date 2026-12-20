import type { Finding, Severity } from '@hussh/engine';

const CONTEXT = new Set(['code-block', 'env-block', 'table-name', 'api-path', 'graphql-type', 'auth-logic']);

/** Items that can be hidden. Code blocks and structure names stay readable. */
export const maskable = (findings: readonly Finding[]): Finding[] => findings.filter((f) => !CONTEXT.has(f.type));
export const context = (findings: readonly Finding[]): Finding[] => findings.filter((f) => CONTEXT.has(f.type));

/** What would still be readable if the items at `hidden` were masked. */
export function visible(findings: readonly Finding[], hidden: ReadonlySet<number>): Finding[] {
  return [...maskable(findings).filter((_, i) => !hidden.has(i)), ...context(findings)];
}

const RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
export const worstSeverity = (findings: readonly Finding[]): Severity =>
  findings.reduce<Severity>((worst, f) => (RANK[f.severity] > RANK[worst] ? f.severity : worst), 'low');
