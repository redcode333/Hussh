import { describe, expect, it } from 'vitest';
import { detect, hashTerm } from '../src/index.ts';
import * as f from './fakes.ts';
import { only, types } from './helpers.ts';

describe('secrets', () => {
  it.each([
    ['aws-access-key', f.awsKey],
    ['github-token', f.githubToken],
    ['github-token', f.githubPat],
    ['stripe-key', f.stripeKey],
    ['slack-token', f.slackToken],
    ['google-api-key', f.googleKey],
    ['openai-key', f.openaiKey],
    ['anthropic-key', f.anthropicKey],
    ['jwt', f.jwt],
    ['private-key', f.privateKey],
    ['connection-string', f.connectionString],
  ])('finds %s', (type, value) => {
    const text = `before ${value} after`;
    const found = only(text);
    expect(found).toMatchObject({ type, severity: 'critical', value, source: 'plain' });
    expect(text.slice(found.start, found.end)).toBe(value);
  });

  it('rates a Stripe test key below critical', () => {
    expect(only(f.stripeTestKey)).toMatchObject({ type: 'stripe-key', severity: 'medium' });
  });

  it('takes a private key with no END line to the end of the text', () => {
    const cut = f.privateKey.split('\n').slice(0, 2).join('\n');
    expect(only(cut)).toMatchObject({ type: 'private-key', value: cut });
  });

  it.each([
    ['password=', 'hunter2-fake'],
    ['DB_PASSWORD = "', 'fake pass 99'],
    ['"client_secret": "', 'fake-value-123'],
    ['token: ', 'fake.tok-42'],
  ])('finds the value of an assignment %s', (prefix, value) => {
    const found = only(`${prefix}${value}${prefix.endsWith('"') ? '"' : ''}`);
    expect(found).toMatchObject({ type: 'secret-assignment', severity: 'critical', value });
  });

  it('rates a placeholder assignment below critical', () => {
    expect(only('password=changeme').severity).toBe('medium');
  });

  it.each([
    'password: string;',
    'const token = getToken();',
    'password = req.body.password',
    'token=${TOKEN}',
    'password: please reset it',
    'secret = null',
    'The secret to good tea is patience.',
    'AKIA is an AWS prefix, ghp_ a GitHub one, sk- an OpenAI one.',
    'postgres://localhost:5432/app',
    'https://example.test/path?q=1',
  ])('ignores %s', (text) => {
    expect(types(text)).toEqual([]);
  });
});

describe('high entropy', () => {
  it('finds an unlabelled random token', () => {
    expect(only(`use ${f.randomToken} now`)).toMatchObject({
      type: 'high-entropy',
      severity: 'high',
      value: f.randomToken,
    });
  });

  it.each([
    ['a git SHA', 'commit 9ffa748c1d2e3f405162738495a6b7c8d9e0f1a2'],
    ['a UUID', 'id 3f2b8c1e-9a4d-4e7b-8c21-5d6f7a8b9c0d'],
    ['a sha256 digest', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['a lockfile hash', 'integrity sha512-q7Zk2Lm9Xc4Tn8Vb1Rw6Yp3Hd5q7Zk2Lm9Xc4Tn8Vb1Rw6Yp3Hd5=='],
    ['a long identifier', 'getUserAccountByIdentifier2FromRemoteCache()'],
    ['a versioned identifier', 'const handleOAuth2CallbackResponseV2 = 1'],
    ['a file path', 'apps/island/src/components/ClipboardPanel2/index.tsx'],
    ['a repeated character', 'a1'.repeat(30)],
  ])('ignores %s', (_name, text) => {
    expect(types(text)).toEqual([]);
  });
});

describe('PII', () => {
  it('finds an email', () => {
    expect(only(`mail ${f.email}.`)).toMatchObject({ type: 'email', severity: 'medium', value: f.email });
  });

  it.each(['@mention in chat', 'user@localhost', 'a @ b.com'])('ignores %s as an email', (text) => {
    expect(types(text)).toEqual([]);
  });

  it.each([f.phone, '+91 98765 00000', '+91-9876500000', '09876500000', '+1 415 555 0100'])(
    'finds the phone %s',
    (value) => {
      expect(only(`call ${value} today`)).toMatchObject({ type: 'phone', value });
    },
  );

  it.each(['1234567890', '1760000000', 'order 98765', 'ref AB9876500000CD', '3.14159265358979'])(
    'ignores %s as a phone',
    (text) => {
      expect(types(text)).not.toContain('phone');
    },
  );

  it('raises five or more distinct emails to high', () => {
    const text = [1, 2, 3, 4, 5].map((n) => `user${n}@example.test`).join(', ');
    expect(detect(text).map((x) => x.severity)).toEqual(Array(5).fill('high'));
  });

  it('raises five or more distinct phones to high', () => {
    const text = [1, 2, 3, 4, 5].map((n) => `987650000${n}`).join('\n');
    expect(detect(text).map((x) => [x.type, x.severity])).toEqual(Array(5).fill(['phone', 'high']));
  });

  it('finds a card that passes Luhn', () => {
    expect(only(`card ${f.card} ok`)).toMatchObject({ type: 'card', severity: 'high', value: f.card });
  });

  it.each(['4111111111111112', '4111 1111 1111 1112', '1234567812345670'])(
    'ignores %s, which is not a card',
    (text) => {
      expect(types(text)).not.toContain('card');
    },
  );

  it('finds an Aadhaar number with a valid Verhoeff digit', () => {
    expect(only('id 9999 4105 7058')).toMatchObject({ type: 'aadhaar', severity: 'high' });
  });

  it('ignores a 12-digit number with a wrong Verhoeff digit', () => {
    expect(types('id 9999 4105 7059')).toEqual([]);
  });

  it('finds PAN and IFSC', () => {
    expect(only(`PAN ${f.pan}`)).toMatchObject({ type: 'pan', severity: 'high' });
    expect(only(`IFSC ${f.ifsc}`)).toMatchObject({ type: 'ifsc', severity: 'medium' });
  });

  it.each(['ABCD1234F', 'ABCDE12345', 'abcde1234f', 'FAKE1123456'])('ignores %s', (text) => {
    expect(types(text)).toEqual([]);
  });

  it('finds an IPv4 address', () => {
    expect(only('host 10.20.30.40 up')).toMatchObject({ type: 'ipv4', value: '10.20.30.40' });
  });

  it.each(['999.1.1.1', '1.2.3', '127.0.0.1', '0.0.0.0', 'v1.2.3.4.5'])('ignores %s as an IP', (text) => {
    expect(types(text)).not.toContain('ipv4');
  });

  it.each(['billing.int', 'db-01.prod.internal', 'wiki.corp', 'printer.local'])('finds host %s', (host) => {
    expect(only(`ssh ${host} now`)).toMatchObject({ type: 'internal-host', severity: 'medium', value: host });
  });

  it.each(['example.com', 'the .env.local file', 'settings.local.json', 'an internal memo'])(
    'ignores %s as a host',
    (text) => {
      expect(types(text)).toEqual([]);
    },
  );
});

describe('company word list', () => {
  const salt = 'fake-org-salt';
  const companyList = {
    salt,
    hashes: ['Bluebird', 'Acme Fake Corp', 'project nimbus'].map((t) => hashTerm(t, salt)),
  };

  it('matches single words and 2-3 word phrases, ignoring case and separators', () => {
    const text = 'BLUEBIRD ships to acme  fake corp under Project-Nimbus.';
    expect(detect(text, { companyList }).map((x) => [x.type, x.severity, x.value])).toEqual([
      ['codename', 'medium', 'BLUEBIRD'],
      ['codename', 'medium', 'acme  fake corp'],
      ['codename', 'medium', 'Project-Nimbus'],
    ]);
  });

  it('does not match parts of words or the wrong salt', () => {
    expect(types('bluebirds and a fake corp', { companyList })).toEqual([]);
    expect(types('Bluebird', { companyList: { ...companyList, salt: 'other' } })).toEqual([]);
  });

  it('matches words outside ASCII, including ones with vowel marks', () => {
    const list = { salt, hashes: ['Zürich Falke', 'नीला पक्षी'].map((t) => hashTerm(t, salt)) };
    expect(detect('the ZÜRICH falke and नीला पक्षी plan', { companyList: list }).map((x) => x.value)).toEqual([
      'ZÜRICH falke',
      'नीला पक्षी',
    ]);
  });

  it('stores hashes, not words', () => {
    expect(companyList.hashes.join()).not.toMatch(/bluebird|nimbus/i);
  });
});

describe('code and .env content', () => {
  it('finds a source code block', () => {
    const text = 'see:\nimport x from "y";\nfunction add(a, b) {\n  return a + b;\n}\nthanks';
    const found = only(text);
    expect(found).toMatchObject({ type: 'code-block', severity: 'low' });
    expect(found.value.startsWith('import x')).toBe(true);
    expect(found.value.endsWith('}')).toBe(true);
  });

  it('finds a fenced block', () => {
    expect(types('```\nSELECT 1\n```')).toEqual(['code-block']);
  });

  it('finds .env content and the secret inside it', () => {
    const text = 'PORT=3000\nAPI_TOKEN=fake-value-123\nDEBUG=true';
    expect(types(text)).toEqual(['env-block', 'secret-assignment']);
  });

  it('ignores ordinary prose', () => {
    expect(types('Hello team,\nThe launch moved to Friday.\nSee you then.')).toEqual([]);
  });
});
