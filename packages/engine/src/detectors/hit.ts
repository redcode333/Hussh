import type { FindingType, Severity, TermCategory } from '../types.ts';

/** A match inside one view, before offsets are mapped back to the input. */
export interface Hit {
  type: FindingType;
  severity: Severity;
  start: number;
  end: number;
  canonical?: string;
  category?: TermCategory;
}
