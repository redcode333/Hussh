import { describe, expect, it } from 'vitest';
import { createMaskSession, detect, mask, rehydrate } from '../src/index.ts';
import * as f from './fakes.ts';

const run = (text: string, session = createMaskSession()) => mask(text, detect(text), session);

describe('mask and rehydrate', () => {
  it('round-trips', () => {
    const text = `key ${f.awsKey}, mail ${f.email}, card 4111 1111 1111 1111, blob ${btoa(f.githubToken)}`;
    const result = run(text);
    expect(result.text).toBe('key [KEY_1], mail [EMAIL_1], card [CARD_1], blob [KEY_2]');
    expect(rehydrate(result.text, result.vault)).toBe(text);
  });

  it('gives the same value the same placeholder, within and across pastes', () => {
    const session = createMaskSession();
    expect(run(`${f.email} and ${f.email}`, session).text).toBe('[EMAIL_1] and [EMAIL_1]');
    expect(run(`other@example.test, ${f.email}`, session).text).toBe('[EMAIL_2], [EMAIL_1]');
  });

  it('does not reuse a placeholder already typed in the text', () => {
    const text = `[EMAIL_1] is literal, ${f.email} is not`;
    const result = run(text);
    expect(result.text).toBe('[EMAIL_1] is literal, [EMAIL_2] is not');
    expect(rehydrate(result.text, result.vault)).toBe(text);
  });

  it('leaves code blocks readable and masks only the secrets in them', () => {
    const text = `const a = 1;\nconst key = "${f.awsKey}";\nexport default a;`;
    expect(run(text).text).toBe('const a = 1;\nconst key = "[KEY_1]";\nexport default a;');
  });

  it('leaves unknown placeholders in a reply alone', () => {
    expect(rehydrate('see [KEY_9]', {})).toBe('see [KEY_9]');
  });

  it('covers both findings when two overlap', () => {
    const text = 'abcdefghij';
    const base = { severity: 'high' as const, source: 'plain' as const };
    const result = mask(text, [
      { ...base, type: 'pan', start: 0, end: 6, value: 'abcdef', canonical: 'abcdef' },
      { ...base, type: 'email', start: 4, end: 10, value: 'efghij', canonical: 'efghij' },
    ]);
    expect(result.text).toBe('[PAN_1]');
    expect(rehydrate(result.text, result.vault)).toBe(text);
  });
});
