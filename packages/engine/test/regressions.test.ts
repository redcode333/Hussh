import { describe, expect, it } from 'vitest';
import { detect, mask } from '../src/index.ts';
import * as f from './fakes.ts';
import { only, types } from './helpers.ts';

describe('the whole password is masked', () => {
  it.each(['fake;pa,ss>9', 'fake(9)x[1]', 'fake&pass<word'])('in a .env line: %s', (value) => {
    expect(mask(`DB_PASSWORD=${value}`, detect(`DB_PASSWORD=${value}`)).text).toBe('DB_PASSWORD=[SECRET_1]');
  });

  it('inline, when the value holds punctuation', () => {
    expect(only('use password=fake;pa,ss9 today').value).toBe('fake;pa,ss9');
  });

  it('but stops at the next field of a connection string', () => {
    expect(only('Server=db;Password=fake-pass9;Timeout=30').value).toBe('fake-pass9');
  });

  it('but not the punctuation after it', () => {
    expect(only('set token=fake-tok-99, then run').value).toBe('fake-tok-99');
  });
});

describe('false alarms', () => {
  it.each([
    'GIT_SHA=9ffa748c1d2e3f405162738495a6b7c8d9e0f1a2',
    'https://example.test/o/r/commit/9ffa748c1d2e3f405162738495a6b7c8d9e0f1a2',
    'user-3f2b8c1e-9a4d-4e7b-8c21-5d6f7a8b9c0d',
    "const names = { 'private-key': 'private key', 'slack-token': 'Slack token' };",
  ])('ignores %s', (text) => {
    expect(types(text).filter((t) => t !== 'code-block')).toEqual([]);
  });
});

describe('masked output', () => {
  it('has nothing left to find', () => {
    const text = [
      `AWS ${f.awsKey}`, `DB_PASSWORD=fake;pa,ss>9`, `mail ${f.email}`, `card 4111 1111 1111 1111`,
      `url ${f.connectionString}`, `blob ${btoa(f.githubToken)}`, f.privateKey, `try ${f.randomToken}`,
    ].join('\n');
    const masked = mask(text, detect(text)).text;
    expect(types(masked).filter((t) => !t.endsWith('-block'))).toEqual([]);
  });
});
