import { describe, expect, it } from 'vitest';
import { detect, mask, score, type FindingType } from '../src/index.ts';
import * as f from './fakes.ts';

const pieces = (text: string, type: FindingType): string[] =>
  detect(text).filter((x) => x.type === type).map((x) => x.canonical);

describe('SQL table names', () => {
  it.each([
    ['CREATE TABLE user_accounts (id int)', ['user_accounts']],
    ['create table if not exists billing.invoices (', ['billing.invoices']],
    ['SELECT * FROM orders WHERE id = 1', ['orders']],
    ['select id, email from "Customers";', ['customers']],
    ['SELECT o.id, sum(o.total) AS total\nFROM orders o\nLEFT JOIN payments p ON p.order_id = o.id', ['orders', 'payments']],
    ['INSERT INTO audit_log (id) VALUES (1)', ['audit_log']],
    ['UPDATE sessions SET expired = true', ['sessions']],
    ['DELETE FROM api_tokens WHERE id = 2', ['api_tokens']],
  ])('finds tables in %j', (text, tables) => {
    expect(pieces(text, 'table-name')).toEqual(tables);
  });

  it.each([
    'Please select a file from the menu.',
    'I got an update from the team and will join us on Friday.',
    'We will update the settings soon.',
    'Insert into the slot until it clicks.',
    'from os import path',
    "import x from 'y';",
    'SELECT your plan from our pricing page',
  ])('ignores prose: %s', (text) => {
    expect(pieces(text, 'table-name')).toEqual([]);
  });

  it('spans exactly the name', () => {
    const [found] = detect('UPDATE sessions SET a = 1');
    expect(found).toMatchObject({ type: 'table-name', severity: 'low', value: 'sessions', start: 7, end: 15 });
  });
});

describe('REST paths', () => {
  it.each([
    ['GET /api/users', '/api/users'],
    ['fetch("/v1/payments/refund")', '/v1/payments/refund'],
    ['https://example.test/api/orders?page=2', '/api/orders'],
    ['route /api/users/:id/roles.', '/api/users/:id/roles'],
    ['/api/users/4821/keys', '/api/users/:id/keys'],
    ['/v2/files/3f2b8c1e-9a4d-4e7b-8c21-5d6f7a8b9c0d', '/v2/files/:id'],
  ])('finds the endpoint in %s', (text, path) => {
    expect(pieces(text, 'api-path')).toEqual([path]);
  });

  it.each([
    "import { get } from './api/client';",
    'see src/api/users.ts',
    'open /api/users.json.ts',
    "from '@/api/users'",
    'the /api folder and /v1 alone',
    '/usr/v1/lib',
    'either/or, v1/v2',
  ])('ignores %s', (text) => {
    expect(pieces(text, 'api-path')).toEqual([]);
  });
});

describe('GraphQL type names', () => {
  it.each([
    ['type Invoice {\n  id: ID!\n  total: Float\n}', ['invoice']],
    ['input CreateUserInput {\n  email: String!\n}', ['createuserinput']],
    ['type Admin implements Node & User {\n  roles: [Role!]!\n}', ['admin']],
    ['interface Node {\n  id: ID!\n}', ['node']],
    ['fragment Card on PaymentMethod { last4 }', ['paymentmethod']],
  ])('finds the type in %j', (text, names) => {
    expect(pieces(text, 'graphql-type')).toEqual(names);
  });

  it.each([
    'interface Props {\n  name: string;\n  count: number;\n}',
    'type Props = {\n  name: String\n}',
    'interface Options {\n  when: Date;\n}',
    'type Query {\n  me: User\n}',
    'Which type of input {is} this?',
  ])('ignores %j', (text) => {
    expect(pieces(text, 'graphql-type')).toEqual([]);
  });
});

describe('structure findings', () => {
  const text = 'SELECT * FROM payroll -- via /api/payroll';

  it('are reported but left readable by mask', () => {
    expect(mask(text, detect(text)).text).toBe(text);
  });

  it('score as low', () => {
    expect(score(detect(text), undefined)).toMatchObject({ score: 20, band: 'allow' });
  });

  it('do not disturb a secret in the same place', () => {
    const found = detect(`GET /api/reset/${f.randomToken}`);
    expect(found.map((x) => x.type)).toEqual(['api-path', 'high-entropy']);
    expect(found[0]?.canonical).toBe('/api/reset/:id');
    expect(mask(`GET /api/reset/${f.randomToken}`, found).text).toBe('GET /api/reset/[SECRET_1]');
  });
});

it('still flags a whole token that merely contains slashes', () => {
  const token = 'q7Zk2Lm9Xc4/Tn8Vb1Rw6Yp3/Hd5';
  expect(detect(`use ${token}`)[0]).toMatchObject({ type: 'high-entropy', value: token });
});
