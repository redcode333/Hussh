import type { Hit } from './hit.ts';

const ENV_LINE = /^(?:export )?[A-Z][A-Z0-9_]{1,63}=/;
export const CODE_LINE = /(?:[;{}]|\)\s{0,4}=>|\):)\s{0,4}$|^\s{0,40}(?:import\s|from\s+\S+\s+import|export\s|const\s|let\s|var\s|function\s|def\s|class\s|public\s|private\s|return\b|if\s*\(|for\s*\(|#include|SELECT\s|INSERT\s|UPDATE\s|<\/?[a-z]+[\s>])/;

/** Consecutive matching lines, at least `min` of them. */
function runs(text: string, type: 'env-block' | 'code-block', pattern: RegExp, min: number): Hit[] {
  const hits: Hit[] = [];
  let start = 0;
  let end = 0;
  let count = 0;
  let offset = 0;
  for (const line of [...text.split('\n'), '']) {
    const content = line.replace(/\r$/, '');
    if (content && pattern.test(content)) {
      if (count === 0) start = offset;
      count++;
      end = offset + content.length;
    } else {
      if (count >= min) hits.push({ type, severity: 'low', start, end });
      count = 0;
    }
    offset += line.length + 1;
  }
  return hits;
}

export function detectBlocks(text: string): Hit[] {
  const fenced: Hit[] = [...text.matchAll(/```[^\n]*\n[\s\S]*?```/g)].map((m) => ({
    type: 'code-block', severity: 'low', start: m.index, end: m.index + m[0].length,
  }));
  const loose = runs(text, 'code-block', CODE_LINE, 3).filter(
    (hit) => !fenced.some((f) => hit.start < f.end && hit.end > f.start),
  );
  return [...runs(text, 'env-block', ENV_LINE, 2), ...fenced, ...loose];
}
