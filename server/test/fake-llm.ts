/**
 * Test only: a local HTTP server that answers like the four model providers.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const GOOD_KEY = 'demo-llm-key-0000-wxyz';

export type Mode = 'ok' | 'bad-json' | 'slow' | 'wrong-key' | 'quota' | 'no-model' | 'broken-once';

export interface Call {
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown>;
}

export const ACQUISITION = { labels: [{ category: 'acquisition', confidence: 0.92, reason: 'Talks about buying a company' }] };

const read = async (request: IncomingMessage): Promise<Record<string, unknown>> => {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
};

const send = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

export async function fakeLlm() {
  const calls: Call[] = [];
  const state = { mode: 'ok' as Mode, reply: JSON.stringify(ACQUISITION) };
  let broken = false;

  const server = createServer((request, response) => {
    void (async () => {
      const path = request.url ?? '';
      calls.push({ path, headers: request.headers, body: await read(request) });
      const key = String(request.headers['x-goog-api-key'] ?? request.headers['x-api-key']
        ?? String(request.headers['authorization'] ?? '').replace(/^Bearer /, ''));
      if (state.mode === 'slow') return void setTimeout(() => send(response, 200, {}), 2000);
      // Real providers can quote the key back: ours must not pass that on.
      if (state.mode === 'wrong-key') return send(response, 401, { error: { message: `Invalid API key: ${key}` } });
      if (state.mode === 'quota') return send(response, 429, { error: { message: 'You exceeded your current quota' } });
      if (state.mode === 'no-model') return send(response, 404, { error: { message: 'model is not found' } });
      if (state.mode === 'broken-once' && !broken) {
        broken = true;
        return send(response, 503, { error: { message: 'try again' } });
      }
      const text = state.mode === 'bad-json' ? 'Sure! It looks like an acquisition.' : state.reply;
      if (path.includes(':generateContent')) return send(response, 200, { candidates: [{ content: { parts: [{ text }] } }] });
      if (path.endsWith('/chat/completions')) return send(response, 200, { choices: [{ message: { content: text } }] });
      if (path.startsWith('/api/chat')) return send(response, 200, { message: { content: text } });
      if (path.startsWith('/v1/messages')) {
        return send(response, 200, {
          id: 'msg_demo', type: 'message', role: 'assistant', model: 'demo', stop_reason: 'end_turn',
          content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 },
        });
      }
      return send(response, 404, { error: { message: 'no such route' } });
    })();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    state,
    async stop() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}

export type FakeLlm = Awaited<ReturnType<typeof fakeLlm>>;
