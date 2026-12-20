import { describe, expect, it } from 'vitest';
import { detect, hashTerm, warmUp, warmUpSample } from '../src/index.ts';
import * as f from './fakes.ts';
import { only, types } from './helpers.ts';

describe('Cyrillic and Greek look-alike letters', () => {
  it.each([
    ['Cyrillic', f.awsKey.replace(/A/g, '\u0410').replace(/K/g, '\u041A')],
    ['Greek', f.awsKey.replace(/A/g, '\u0391').replace(/E/g, '\u0395')],
  ])('catches a key written with %s letters', (_script, value) => {
    const text = `key ${value} end`;
    expect(only(text)).toMatchObject({ type: 'aws-access-key', value, canonical: f.awsKey, start: 4 });
  });

  it('catches an email with a Cyrillic letter in it', () => {
    expect(only('d\u0435mo.user@example.test')).toMatchObject({ type: 'email', canonical: f.email });
  });

  it('leaves real Russian and Greek words alone', () => {
    const salt = 'fake-org-salt';
    const companyList = { salt, hashes: [hashTerm('Москва', salt), hashTerm('Αθήνα', salt)] };
    expect(detect('project Москва, then Αθήνα', { companyList }).map((x) => x.value)).toEqual(['Москва', 'Αθήνα']);
  });
});

describe('version numbers are not IP addresses', () => {
  it.each(['v1.2.3.4', 'v 1.2.3.4', 'version 1.2.3.4', 'Version: 1.2.3.4', '"version": "1.2.3.4"', 'ver. 1.2.3.4'])(
    'ignores %s',
    (text) => {
      expect(types(text)).toEqual([]);
    },
  );

  it('still finds an address near other words', () => {
    expect(types('the server 10.20.30.40')).toEqual(['ipv4']);
  });
});

describe('.local property access in code', () => {
  it.each(['if (this.local) {', 'self.local', 'return config.local;', 'user.local = true', 'x.local()', 'const a = opts.local;'])(
    'ignores %s',
    (text) => {
      expect(types(text)).toEqual([]);
    },
  );

  it.each([
    'ssh printer.local now',
    'const host = "printer.local";',
    'fetch("http://printer.local/api");',
    'DB_HOST=printer.local',
    'return db-01.prod.local;',
  ])('still finds the host in %s', (text) => {
    expect(types(text).filter((t) => !t.endsWith('-block'))).toEqual(['internal-host']);
  });
});

describe('hex secrets next to a keyword', () => {
  const hex = '0123456789abcdef'.repeat(2);

  it.each([
    `key ${hex}`, `Secret: the value ${hex}`, `token is ${hex}`, `apiKey ${hex}`, `${hex} (password)`,
  ])('finds %s', (text) => {
    expect(only(text)).toMatchObject({ type: 'high-entropy', severity: 'high', value: hex });
  });

  it.each([
    `commit ${hex}`,
    `monkey ${hex}`,
    `key is far away from this digest ${hex}`,
    `key ${hex.slice(0, 31)}`,
    `key integrity sha256-${hex}`,
  ])('ignores %s', (text) => {
    expect(types(text)).toEqual([]);
  });
});

describe('warm-up', () => {
  it('scans a sample that reaches the main detectors', () => {
    expect(types(warmUpSample)).toEqual(expect.arrayContaining(['email', 'phone', 'card', 'secret-assignment', 'ipv4']));
    expect(() => warmUp()).not.toThrow();
  });
});
