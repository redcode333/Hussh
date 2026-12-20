/** A real server on a local port, and a fetch that keeps its cookie as a browser would. */
import { event, PASSWORD, start } from '../../../server/test/helpers.ts';
import { createApi } from '../src/api.ts';

export { event, PASSWORD };

export async function serve() {
  const server = await start();
  const url = await server.app.listen({ host: '127.0.0.1', port: 0 });
  let cookie = '';
  const browser: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    if (cookie) headers.set('cookie', cookie);
    const reply = await fetch(new URL(String(input), url), { ...init, headers });
    cookie = reply.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return reply;
  };
  /** Drop the server, as an outage would. The client keeps connections open, so cut those too. */
  const cut = (): void => {
    server.app.server.close();
    server.app.server.closeAllConnections();
  };
  const stop = async (): Promise<void> => {
    server.app.server.closeAllConnections();
    await server.stop();
  };
  return { server, url, browser, api: createApi(browser), cut, stop };
}

/** Four of five pieces of an asset with one person, a held key and an unknown site. */
export async function story({ server }: Awaited<ReturnType<typeof serve>>) {
  const pieces = ['one', 'two', 'three', 'four', 'five'].map((n) => ({ name: n, kind: 'table', pattern: `demo_${n}` }));
  await server.admin('PUT', '/v1/assets', { name: 'payment-engine', criticality: 3, pieces });
  const asha = await server.device('DEMO-asha-laptop', 'payments');
  for (const n of ['one', 'two', 'three', 'four']) await asha.send(event({ maskedPreview: `select from demo_${n}` }));
  const ravi = await server.device('DEMO-ravi-laptop', 'support');
  await ravi.send(event({
    action: 'held', band: 'hold', score: 95, maskedPreview: 'key is [KEY_1]', findings: [{ type: 'aws-access-key', severity: 'critical' }],
    destination: { app: 'DEMO pdf tool', domain: 'pdf.demo-tool.example.test', accountType: 'unknown' },
  }));
  return { asha, ravi };
}
