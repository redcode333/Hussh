import { describe, expect, it } from 'vitest';
import { buildCompanyList, createMaskSession, detect, hashTerm, mask } from '../src/index.ts';
import { LruCache } from '../src/lru.ts';

const salt = 'fake-org-salt';

describe('buildCompanyList', () => {
  const list = buildCompanyList(['Bluebird', 'Project Nimbus', 'नीला पक्षी'], salt);

  it('ships salted SHA-256 hashes and a Bloom filter, never the words', () => {
    expect(list.hashes).toContain(hashTerm('bluebird', salt));
    expect(list.bloom.bits).toMatch(/^[0-9a-f]+$/);
    expect(JSON.stringify(list)).not.toMatch(/bluebird|nimbus/i);
  });

  it('survives being sent as JSON', () => {
    const received = JSON.parse(JSON.stringify(list)) as typeof list;
    const found = detect('BLUEBIRD and project-nimbus, नीला पक्षी', { companyList: received });
    expect(found.map((x) => x.value)).toEqual(['BLUEBIRD', 'project-nimbus', 'नीला पक्षी']);
  });

  it('confirms Bloom hits with SHA-256, so a filter that matches everything finds nothing extra', () => {
    const saturated = { ...list, bloom: { ...list.bloom, bits: 'f'.repeat(list.bloom.bits.length) } };
    expect(detect('an ordinary sentence about bluebird', { companyList: saturated }).map((x) => x.value)).toEqual(['bluebird']);
  });

  it('finds every term of a large list', () => {
    const terms = Array.from({ length: 500 }, (_, i) => `codename${i}`);
    const found = detect(terms.join(', '), { companyList: buildCompanyList(terms, salt) });
    expect(found).toHaveLength(500);
  });
});

describe('LruCache', () => {
  it('drops the entry used longest ago', () => {
    const cache = new LruCache<boolean>(2);
    cache.set('a', true);
    cache.set('b', false);
    expect(cache.get('a')).toBe(true);
    cache.set('c', true);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([true, undefined, true]);
  });
});

describe('terms with a category', () => {
  const list = buildCompanyList([
    { term: 'Northwind Labs', category: 'customer' },
    { term: 'Project Falcon', category: 'project' },
    { term: 'Bluebird', category: 'codename' },
    { term: 'Asha Verma Demo', category: 'person' },
    'Nimbus',
  ], salt);
  const masked = (text: string) => mask(text, detect(text, { companyList: list }), createMaskSession()).text;

  it('masks each under its own kind of placeholder', () => {
    expect(masked('Northwind Labs joins Project Falcon (Bluebird) with Asha Verma Demo on Nimbus'))
      .toBe('[CUSTOMER_1] joins [PROJECT_1] ([CODENAME_1]) with [PERSON_1] on [NAME_1]');
  });

  it.each([
    'northwind labs', 'NORTHWIND-LABS', 'Northwind_Labs', 'northwind   labs', 'Northwind\nLabs', 'NorthwindLabs', 'northwindlabs',
  ])('matches one to three words however they are spaced: %j', (text) => {
    expect(masked(`for ${text} today`)).toBe('for [CUSTOMER_1] today');
  });

  it('matches a name inside a file name', () => {
    expect(masked('projectfalcon_plan')).toBe('[PROJECT_1]_plan');
  });

  it('does not match part of a name, or two words far apart', () => {
    expect(masked('Northwind and Labs, the falcon, a northwinds lab')).toBe('Northwind and Labs, the falcon, a northwinds lab');
  });

  it('leaves placeholders alone, whatever the words are', () => {
    const own = buildCompanyList(['customer', 'name'], salt);
    const text = 'for [CUSTOMER_1] and [NAME_2]';
    expect(detect(text, { companyList: own })).toEqual([]);
  });

  it('still ships no words', () => {
    expect(JSON.stringify(list)).not.toMatch(/northwind|falcon|bluebird|asha|nimbus/i);
  });
});

describe('the compact form', () => {
  const list = buildCompanyList([
    { term: 'Northwind Labs', category: 'customer' },
    { term: 'Project Falcon', category: 'project' },
    'Bluebird',
  ], salt);
  const masked = (text: string) => mask(text, detect(text, { companyList: list }), createMaskSession()).text;

  it.each([
    ['NorthwindLabsInc signed', '[CUSTOMER_1]Inc signed'],
    ['ask northwind-labs', 'ask [CUSTOMER_1]'],
    ['open Project.Falcon', 'open [PROJECT_1]'],
    ['acmeProjectFalconService', 'acme[PROJECT_1]Service'],
    ['the BlueBird build', 'the [NAME_1] build'],
    ['NORTHWIND.LABS', '[CUSTOMER_1]'],
    ['north wind labs', '[CUSTOMER_1]'],
  ])('matches %j', (text, expected) => {
    expect(masked(text)).toBe(expected);
  });

  it('does not join across the end of a sentence', () => {
    expect(masked('We finished the project. Falcon sightings rose.')).toBe('We finished the project. Falcon sightings rose.');
  });
});
