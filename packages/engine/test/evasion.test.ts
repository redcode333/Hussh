import { describe, expect, it } from 'vitest';
import { detect, normalize } from '../src/index.ts';
import * as f from './fakes.ts';
import { only } from './helpers.ts';

const spanned = (text: string, start: number, value: string) => {
  const found = only(text);
  expect([found.start, found.end]).toEqual([start, start + value.length]);
  expect(found.value).toBe(value);
  return found;
};

const fullWidth = (s: string) =>
  s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

describe('normalize', () => {
  it('removes zero-width characters and maps back', () => {
    const n = normalize('a\u200Bb\u2060c\uFEFFd');
    expect(n.text).toBe('abcd');
    expect(n.toOriginal(1, 3)).toEqual([2, 5]);
  });

  it('applies NFKC and maps back', () => {
    const n = normalize('x ＡＢ');
    expect(n.text).toBe('x AB');
    expect(n.toOriginal(2, 4)).toEqual([2, 4]);
  });
});

describe('evasion', () => {
  it.each(['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF'])('catches a key split by %j', (zw) => {
    const value = `${f.awsKey.slice(0, 7)}${zw}${f.awsKey.slice(7)}`;
    expect(spanned(`key ${value} end`, 4, value)).toMatchObject({
      type: 'aws-access-key',
      canonical: f.awsKey,
    });
  });

  it('catches a base64-encoded key and spans the encoded text', () => {
    const value = btoa(f.githubToken);
    expect(spanned(`blob ${value} end`, 5, value)).toMatchObject({
      type: 'github-token',
      source: 'base64',
      canonical: f.githubToken,
    });
  });

  it('catches a hex-encoded key', () => {
    const value = Buffer.from(f.awsKey).toString('hex');
    expect(spanned(`blob ${value}`, 5, value)).toMatchObject({ type: 'aws-access-key', source: 'hex' });
  });

  it('catches a URL-encoded email', () => {
    const value = 'demo.user%40example.test';
    expect(spanned(`?to=${value}`, 4, value)).toMatchObject({ type: 'email', source: 'url', canonical: f.email });
  });

  it.each(['4111 1111 1111 1111', '4111-1111-1111-1111', '4111.1111.1111.1111', '4111\n1111\n1111\n1111', '4 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1'])(
    'catches a card split as %j',
    (value) => {
      expect(spanned(`pay ${value} now`, 4, value)).toMatchObject({ type: 'card', canonical: f.card });
    },
  );

  it('catches a split phone and Aadhaar', () => {
    expect(only('98765-000-00').type).toBe('phone');
    expect(only('9999.4105.7058').type).toBe('aadhaar');
  });

  it('catches full-width characters', () => {
    const value = fullWidth(f.awsKey);
    expect(spanned(`key ${value} end`, 4, value)).toMatchObject({ type: 'aws-access-key', canonical: f.awsKey });
    expect(only(fullWidth(f.card)).type).toBe('card');
  });

  it('keeps offsets right after astral characters', () => {
    const text = `🦉🦉 ${f.awsKey}`;
    const [found] = detect(text);
    expect(found && text.slice(found.start, found.end)).toBe(f.awsKey);
  });
});
