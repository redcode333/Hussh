import type { Finding } from '@hussh/engine';

const CONTEXT = new Set(['code-block', 'env-block', 'table-name', 'api-path', 'graphql-type', 'auth-logic']);

/** Items that can be hidden. Code blocks and structure names stay readable. */
export const maskable = (findings: readonly Finding[]): Finding[] => findings.filter((f) => !CONTEXT.has(f.type));
export const context = (findings: readonly Finding[]): Finding[] => findings.filter((f) => CONTEXT.has(f.type));

/** What would still be readable if the items at `hidden` were masked. */
export function visible(findings: readonly Finding[], hidden: ReadonlySet<number>): Finding[] {
  return [...maskable(findings).filter((_, i) => !hidden.has(i)), ...context(findings)];
}
