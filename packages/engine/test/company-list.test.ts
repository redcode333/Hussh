import { describe, expect, it } from 'vitest';
import { buildCompanyList, detect, hashTerm } from '../src/index.ts';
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
