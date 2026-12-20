import { detectBlocks } from './detectors/code.ts';
import { detectCompanyTerms, type CompanyList } from './detectors/company.ts';
import type { Hit } from './detectors/hit.ts';
import { detectNumbers } from './detectors/numbers.ts';
import { detectPii } from './detectors/pii.ts';
import { detectSecrets } from './detectors/secrets.ts';
import { detectStructure } from './detectors/structure.ts';
import { normalize, spanOf, type View } from './normalize.ts';
import { resolveOverlaps } from './resolve.ts';
import { isContext, type Finding } from './types.ts';

export interface DetectOptions {
  companyList?: CompanyList;
}

/** This many distinct emails or phones in one paste are rated high. */
const BULK = 5;

function scanView(view: View, input: string, options: DetectOptions): Finding[] {
  const hits: Hit[] = [
    ...detectSecrets(view.text),
    ...detectPii(view.text),
    ...detectNumbers(view.text),
    ...(options.companyList ? detectCompanyTerms(view.text, options.companyList) : []),
    ...(view.source === 'plain' ? [...detectBlocks(view.text), ...detectStructure(view.text)] : []),
  ];
  return hits.map((hit) => {
    const [start, end] = spanOf(view, hit.start, hit.end);
    return {
      type: hit.type,
      severity: hit.severity,
      start,
      end,
      value: input.slice(start, end),
      canonical: hit.canonical ?? view.text.slice(hit.start, hit.end),
      source: view.source,
      ...(hit.category ? { category: hit.category } : {}),
    };
  });
}

/** Find sensitive data in `text`. Findings are sorted by position. */
export function detect(text: string, options: DetectOptions = {}): Finding[] {
  const all = normalize(text).views.flatMap((view) => {
    const found = scanView(view, text, options);
    // The URL view repeats the whole text: keep only what decoding revealed.
    return view.source === 'url' ? found.filter((f) => f.value.includes('%')) : found;
  });
  const items = resolveOverlaps(all, text);
  for (const type of ['email', 'phone'] as const) {
    const same = items.filter((f) => f.type === type);
    if (new Set(same.map((f) => f.canonical)).size >= BULK) {
      for (const finding of same) finding.severity = 'high';
    }
  }
  const context = all.filter((f) => isContext(f.type));
  return [...context, ...items].sort((a, b) => a.start - b.start || b.end - a.end);
}
