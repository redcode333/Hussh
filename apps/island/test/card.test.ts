import { createMaskSession, mask } from '@hussh/engine';
import { describe, expect, it } from 'vitest';
import { cleaned, fillBack, restoreSession, severityOf } from '../src/main/logic/guard/card.ts';
import { detect } from '@hussh/engine';

const DB = 'DATABASE_URL=postgres://demo:not-a-real-password@db.example.internal:5432/demo_db';
const everything = (text: string) => new Set(detect(text).filter((f) => !['env-block', 'code-block'].includes(f.type)).map((_, i) => i));

describe('one numbering for the list and the preview', () => {
  it('shows the same placeholder in both', () => {
    const result = cleaned(DB, detect(DB), everything(DB), createMaskSession());
    expect(result.placeholders).toContain('[CONNECTION_1]');
    for (const p of result.placeholders) expect(result.text).toContain(p);
  });

  it('keeps each item’s number when an earlier one is left visible', () => {
    const text = 'a demo.one@example.test b demo.two@example.test';
    const result = cleaned(text, detect(text), new Set([1]), createMaskSession());
    expect(result.placeholders).toEqual(['[EMAIL_1]', '[EMAIL_2]']);
    expect(result.text).toBe('a demo.one@example.test b [EMAIL_2]');
  });
});

describe('severity', () => {
  it('is the worst item that can be hidden, or low', () => {
    expect(severityOf(detect(DB))).toBe('critical');
    expect(severityOf(detect('mail demo.user@example.test'))).toBe('medium');
    expect(severityOf(detect('SELECT * FROM demo_table'))).toBe('low');
  });
});

describe('fill back', () => {
  const session = createMaskSession();
  const original = 'password=not-a-real-pass for demo.user@example.test';
  const sent = mask(original, detect(original), session).text;

  it('puts the real values into an AI reply', () => {
    const reply = `Set ${sent} and write to [EMAIL_1]. [EMAIL_9] is not ours.`;
    const result = fillBack(reply, session.vault);
    expect(result.count).toBe(2);
    expect(result.text).toContain('password=not-a-real-pass for demo.user@example.test');
    expect(result.text).toContain('[EMAIL_9]');
  });

  it('does not treat its own placeholders as new secrets', () => {
    const again = cleaned(sent, detect(sent), everything(sent), createMaskSession());
    expect(again.text).toBe(sent);
  });

  it('carries the numbering over from a saved vault', () => {
    const restored = restoreSession(session.vault);
    const text = 'demo.other@example.test and demo.user@example.test';
    expect(mask(text, detect(text), restored).text).toBe('[EMAIL_2] and [EMAIL_1]');
  });
});
