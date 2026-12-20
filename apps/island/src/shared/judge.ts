/** What the server's context judge can find: the leaks that have no pattern. */
export type JudgeCategory = 'acquisition' | 'pricing' | 'roadmap' | 'legal' | 'architecture' | 'other';

export interface JudgeLabel {
  category: JudgeCategory;
  confidence: number;
}

/** A label counts from this confidence, and lifts the risk to at least this. */
export const SURE = 0.7;
export const JUDGED_RISK = 60;
/** Shorter texts are not worth asking about. */
export const JUDGE_FROM_CHARS = 200;

const LOOKS_LIKE: Record<JudgeCategory, string> = {
  acquisition: 'an acquisition',
  pricing: 'a pricing plan',
  roadmap: 'an unreleased roadmap',
  legal: 'a legal matter',
  architecture: 'internal architecture',
  other: 'confidential business information',
};
export const looksLike = (category: JudgeCategory): string => `Looks like ${LOOKS_LIKE[category]}`;
