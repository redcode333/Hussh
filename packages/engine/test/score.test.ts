import { describe, expect, it } from 'vitest';
import { fingerprint, score, type Destination, type Finding, type FindingType, type Severity } from '../src/index.ts';

const item = (severity: Severity, type: FindingType = 'email', canonical = 'fake'): Finding => ({
  type, severity, start: 0, end: 4, value: canonical, canonical, source: 'plain',
});

const company: Destination = { accountType: 'company', trainsOnInputs: false, retention: '30 days', exposure: 0.4 };
const optedOut: Destination = { accountType: 'consumer', trainsOnInputs: false, retention: '30 days', exposure: 0.7 };
const personal: Destination = { accountType: 'personal', trainsOnInputs: true, retention: 'unknown', exposure: 1 };

describe('score', () => {
  it.each([
    ['allow', [item('low')], 20],
    ['warn', [item('medium')], 50],
    ['clean', [item('high')], 75],
    ['hold', [item('critical')], 95],
  ] as const)('reaches the %s band', (band, findings, expected) => {
    expect(score([...findings], personal)).toMatchObject({ band, score: expected });
  });

  it('adds 5 for each other high or critical item, not for medium, capped at 100', () => {
    expect(score([item('high'), item('high'), item('medium')], personal).score).toBe(80);
    expect(score(Array.from({ length: 9 }, () => item('critical')), personal).score).toBe(100);
  });

  it.each([
    [company, 30],
    [optedOut, 53],
    [personal, 75],
    [undefined, 75],
    [{ ...personal, exposure: 0.4 as const }, 30], // the stored field decides, not the other fields
  ])('applies exposure for %o', (destination, expected) => {
    expect(score([item('high')], destination).score).toBe(expected);
  });

  it('never scores a live credential below 80', () => {
    expect(score([item('critical', 'aws-access-key')], company)).toMatchObject({ score: 80, band: 'hold' });
  });

  it('does not apply the floor to a non-live key or to critical non-credentials', () => {
    expect(score([item('medium', 'stripe-key')], company).score).toBe(20);
    expect(score([item('critical', 'email')], company).score).toBe(38);
  });

  it('takes the higher of paste risk and whispers', () => {
    expect(score([item('low')], company, { whispers: 60 })).toMatchObject({ score: 60, band: 'clean' });
  });

  it('scores nothing as 0', () => {
    expect(score([], personal)).toMatchObject({ score: 0, band: 'allow' });
  });

  it('gives reasons in plain words without the raw value', () => {
    const { reasons } = score([item('critical', 'aws-access-key', 'RAWVALUE')], company);
    expect(reasons.join(' ')).toMatch(/AWS access key/);
    expect(reasons.join(' ')).toMatch(/company/i);
    expect(reasons.join(' ')).not.toContain('RAWVALUE');
  });
});

describe('fingerprint', () => {
  it('is stable, salted and hides the value', () => {
    const found = item('medium', 'internal-host', 'demo-db.int.test');
    const a = fingerprint(found, 'salt-a');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprint({ ...found }, 'salt-a')).toBe(a);
    expect(fingerprint(found, 'salt-b')).not.toBe(a);
    expect(a).not.toContain('demo');
    expect(fingerprint({ ...found, canonical: 'DEMO-DB.int.test' }, 'salt-a')).toBe(a);
  });

  it.each(['email', 'phone', 'card', 'pan', 'aadhaar', 'ifsc', 'ipv4', 'codename'] as const)(
    'refuses to fingerprint a %s',
    (type) => {
      expect(fingerprint(item('high', type), 'salt-a')).toBeNull();
    },
  );
});

describe('a very large file', () => {
  it('can be scored with hundreds of thousands of findings', () => {
    const many = Array.from({ length: 500_000 }, () => item('medium'));
    expect(score(many).score).toBe(50);
  });
});
