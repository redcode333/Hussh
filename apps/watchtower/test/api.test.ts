import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError } from '../src/api.ts';
import { PASSWORD, serve, story } from './server.ts';

let web: Awaited<ReturnType<typeof serve>>;
beforeAll(async () => {
  web = await serve();
  await story(web);
});
afterAll(() => web.stop());

describe('the API client against a real server', () => {
  it('needs a sign-in, and says when the password is wrong', async () => {
    let signedOut = 0;
    web.api.onSignedOut(() => signedOut++);
    await expect(web.api.stats('week')).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toBe(1);
    await expect(web.api.login('not the password')).rejects.toBeInstanceOf(ApiError);
  });

  it('keeps the session and sends the CSRF token on changes', async () => {
    await web.api.login(PASSWORD);
    const { version, ...policy } = await web.api.policy();
    expect((await web.api.savePolicy({ ...policy, holdUnknownTools: true })).version).toBe(version + 1);
    expect((await web.api.cases()).length).toBe(2);
  });

  it('picks the CSRF token up again after a reload', async () => {
    const { createApi } = await import('../src/api.ts');
    const again = createApi(web.browser);
    await again.session();
    const [found] = await again.cases();
    expect((await again.act(found!.id, 'close')).case.status).toBe('closed');
  });
});
