import { isContext, type Finding, type FindingType, type Severity } from './types.ts';

const RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };

/** Higher wins when two findings of the same severity overlap. */
function specificity(type: FindingType): number {
  if (type === 'high-entropy') return 0;
  if (type === 'secret-assignment') return 1;
  return type === 'private-key' || type === 'connection-string' ? 3 : 2;
}

const compare = (a: Finding, b: Finding): number =>
  RANK[b.severity] - RANK[a.severity] ||
  specificity(b.type) - specificity(a.type) ||
  b.end - b.start - (a.end - a.start);

/**
 * One finding per overlapping stretch: the strongest one, widened to cover all of
 * them so that masking never leaves part of a match behind.
 */
export function resolveOverlaps(findings: readonly Finding[], text: string): Finding[] {
  const sorted = findings.filter((f) => !isContext(f.type)).sort((a, b) => a.start - b.start);
  const groups: { start: number; end: number; best: Finding }[] = [];
  for (const finding of sorted) {
    const group = groups.at(-1);
    if (group && finding.start < group.end) {
      group.end = Math.max(group.end, finding.end);
      if (compare(finding, group.best) < 0) group.best = finding;
    } else {
      groups.push({ start: finding.start, end: finding.end, best: finding });
    }
  }
  return groups.map(({ start, end, best }) =>
    start === best.start && end === best.end ? best : { ...best, start, end, value: text.slice(start, end) },
  );
}
