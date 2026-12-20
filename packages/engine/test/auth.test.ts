import { describe, expect, it } from 'vitest';
import { detect, mask } from '../src/index.ts';

const auth = (text: string): string[] => detect(text).filter((x) => x.type === 'auth-logic').map((x) => x.canonical);

describe('auth files and paths', () => {
  it.each([
    ['edit src/auth/index.ts', 'src/auth/index.ts'],
    ['open authMiddleware.js', 'authmiddleware.js'],
    ['see login_controller.py', 'login_controller.py'],
    ['in services/session-store.go now', 'services/session-store.go'],
    ['lib/jwt.rb', 'lib/jwt.rb'],
    ['OAuthClient.java', 'oauthclient.java'],
    ['authorization.ts', 'authorization.ts'],
  ])('finds the file in %s', (text, name) => {
    expect(auth(text)).toEqual([name]);
  });

  it.each([
    'author.ts', 'docs/authors/list.md', 'obsession.py', 'Please login to the portal.',
    'the session starts at 5', 'our authority.js review', 'blog/index.ts',
  ])('ignores %s', (text) => {
    expect(auth(text)).toEqual([]);
  });
});

describe('token-verifying code', () => {
  it.each([
    ['const user = jwt.verify(token, key);', 'jwt.verify'],
    ['app.use(passport.authenticate("local"));', 'passport'],
    ['passport.use(new LocalStrategy(check));', 'passport'],
    ['if (await bcrypt.compare(input, stored)) {', 'bcrypt.compare'],
    ['const client = new OAuth2Client(id);', 'oauth-client'],
    ['{ client_id: ID, redirect_uri: URL }', 'oauth-client'],
  ])('finds %s', (text, piece) => {
    expect(auth(text)).toEqual([piece]);
  });

  it.each(['the passport office', 'compare the bcrypt docs', 'we verify the jwt later', 'client_id: 42'])(
    'ignores %s',
    (text) => {
      expect(auth(text)).toEqual([]);
    },
  );

  it('is low and left readable', () => {
    const text = 'jwt.verify(t, k)';
    expect(detect(text)[0]).toMatchObject({ type: 'auth-logic', severity: 'low' });
    expect(mask(text, detect(text)).text).toBe(text);
  });
});
