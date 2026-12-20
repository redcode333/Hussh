import { describe, expect, it } from 'vitest';
import type { CaseView } from '../src/api.ts';
import { barcode, chipOf, deltaTone, describeItem, greeting, summaryLine, titleOf, why } from '../src/words.ts';

const stats = { exposure: 10, total: 50, allowed: 35, cleaned: 12, held: 2, blocked: 1, delta: -3, filesCleaned: 0 };
const one: CaseView = {
  id: '1', kind: 'whispers', pseudonymousUser: 'u-abc', destination: 'chatgpt.com', assets: ['payment-engine'], status: 'open',
  expected: false, score: 76, shared: 4, total: 5, createdAt: '', updatedAt: '', team: 'payments', trigger: 'whispers',
  eventKind: 'paste', findingTypes: [], account: 'personal',
};

describe('the barcode', () => {
  it('has one mark per paste while there are few', () => {
    const { marks, perMark } = barcode({ ...stats });
    expect(marks).toHaveLength(50);
    expect(perMark).toBe(1);
    expect(marks.filter((m) => m === 'held')).toHaveLength(3);
    expect(marks.filter((m) => m === 'cleaned')).toHaveLength(12);
  });

  it('shares 120 marks out when there are many, and never loses a small group', () => {
    const { marks, perMark } = barcode({ ...stats, total: 2418, allowed: 2097, cleaned: 312, held: 9, blocked: 0 });
    expect(marks).toHaveLength(120);
    expect(perMark).toBe(20);
    expect(marks.filter((m) => m === 'held').length).toBeGreaterThanOrEqual(1);
    expect(marks.filter((m) => m === 'cleaned').length).toBeGreaterThanOrEqual(15);
  });

  it('is empty with no pastes', () => {
    expect(barcode({ ...stats, total: 0, allowed: 0, cleaned: 0, held: 0, blocked: 0 }).marks).toEqual([]);
  });
});

describe('the words on the page', () => {
  it('greets by the time of day', () => {
    expect(greeting(new Date(2026, 11, 20, 8))).toBe('Good morning');
    expect(greeting(new Date(2026, 11, 20, 14))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 11, 20, 20))).toBe('Good evening');
  });

  it('sums up the numbers in one line', () => {
    expect(summaryLine(stats, 'week', [one])).toBe('12 pastes were cleaned this week. 1 case needs you, close to a full leak.');
    expect(summaryLine({ ...stats, cleaned: 1 }, 'month', [])).toBe('1 paste was cleaned this month. No open cases.');
    expect(summaryLine({ ...stats, total: 0, cleaned: 0 }, 'week', [])).toBe('No pastes into AI tools this week. No open cases.');
  });

  it('titles and labels a case from what opened it', () => {
    expect(titleOf(one)).toBe('payment-engine is almost fully described');
    expect(chipOf(one).text).toBe('At risk');
    const held = { ...one, kind: 'event' as const, trigger: 'held' as const, assets: [], findingTypes: ['aws-access-key'] };
    expect(titleOf(held)).toBe('AWS key held before it was sent');
    expect(titleOf({ ...held, trigger: 'blocked', eventKind: 'file', findingTypes: ['email', 'phone'] })).toBe('File with email address and phone number blocked');
    expect(titleOf({ ...held, trigger: 'held', eventKind: 'agent', findingTypes: ['secret-assignment'] })).toBe('Coding agent stopped at a password or secret');
    const agent = { ...held, trigger: 'held' as const, eventKind: 'agent' as const, findingTypes: [] };
    expect(titleOf(agent)).toBe('Coding agent stopped');
    expect(why(agent, 'Claude Code')).toBe('Hussh stopped Claude Code on the laptop before it could read or send secrets.');
    expect(describeItem({ type: 'event', data: { kind: 'agent', action: 'held', findings: [], agent: { tool: 'Bash', counts: {} } } }).text).toBe('Agent use of Bash held on the laptop');
    expect(describeItem({ type: 'event', data: { kind: 'agent', action: 'allowed', findings: [], agent: { counts: {}, calls: { Read: 12, Bash: 1 } } } }).text)
      .toBe('Agent: 13 calls allowed (Read 12, Bash 1)');
    expect(titleOf({ ...held, trigger: 'exception', findingTypes: ['email'] })).toBe('Original with email address sent with a reason');
    expect(chipOf({ ...held, status: 'closed', expected: true }).text).toBe('Expected');
  });
});

describe('the exposure change', () => {
  it('is amber or red when exposure went up, green when it went down', () => {
    expect([deltaTone(4), deltaTone(10), deltaTone(-3), deltaTone(0)]).toEqual(['amber', 'red', 'green', 'grey']);
  });

  it('names what the judge heard', () => {
    expect(describeItem({ type: 'event', data: { kind: 'paste', action: 'allowed', judge: ['acquisition'] } }).text)
      .toBe('Paste sent, looks like an acquisition');
  });
});

describe('a file cleaned on a laptop', () => {
  it('says what kind it was and what was in it', () => {
    const data = { kind: 'file', action: 'cleaned', findings: ['email'], file: { type: 'csv', size: '1-10MB', before: 100, counts: { email: 8 } } };
    expect(describeItem({ type: 'event', data }).text).toBe('File cleaned on the laptop (csv, 1-10MB), email address');
  });
});

describe('a file that had nothing to clean', () => {
  it('is not called cleaned', () => {
    const data = { kind: 'file', action: 'allowed', findings: [], file: { type: 'txt', size: '<100KB', before: 0, counts: {} } };
    expect(describeItem({ type: 'event', data }).text).toBe('File checked on the laptop (txt, <100KB), nothing to clean');
  });
});
