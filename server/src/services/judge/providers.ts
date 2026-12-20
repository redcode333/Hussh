/**
 * The four kinds of model server behind one call: system and user text in, the
 * model's text out. Every failure becomes a ProviderError with a readable reason
 * that never holds the API key.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { JudgeProvider } from '../schemas.ts';

/** `model` and `baseUrl` used when the setting is left empty. Model names are settings: nothing depends on these staying around. */
export const DEFAULTS: Record<JudgeProvider, { model: string; baseUrl: string }> = {
  // An alias that Google moves to each new release.
  gemini: { model: 'gemini-flash-latest', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
  openai: { model: 'openai/gpt-oss-20b', baseUrl: 'https://api.groq.com/openai/v1' },
  anthropic: { model: 'claude-opus-5-5', baseUrl: 'https://api.anthropic.com' },
  ollama: { model: 'llama3.2', baseUrl: 'http://127.0.0.1:11434' },
};

export interface Request {
  provider: JudgeProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  system: string;
  user: string;
  timeoutMs: number;
}

export class ProviderError extends Error {
  /** Worth one more try: a timeout, a dropped connection or a server fault. */
  readonly transient: boolean;
  constructor(message: string, transient = false) {
    super(message);
    this.transient = transient;
  }
}

export const isLoopback = (url: string): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

function refused(status: number, message: string, apiKey: string): ProviderError {
  const said = (apiKey ? message.split(apiKey).join('[key]') : message).slice(0, 200);
  const reason = status === 401 || status === 403 || (status === 400 && /api.?key/i.test(said)) ? 'Bad API key'
    : status === 429 ? 'Quota or rate limit reached'
    : status === 402 ? 'No credit left with the provider'
    : status === 404 ? 'Model not found (or wrong base URL)'
    : `The provider answered ${status}`;
  return new ProviderError(said ? `${reason}: ${said}` : reason, status >= 500);
}

const timedOut = (ms: number): ProviderError => new ProviderError(`Timed out after ${ms / 1000} s`, true);
const unreachable = (baseUrl: string): ProviderError => new ProviderError(`Could not reach ${new URL(baseUrl).host}`, true);

async function post(request: Request, path: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${request.baseUrl}${path}`, {
      method: 'POST',
      // A redirect could carry the key to another host.
      redirect: 'error',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(request.timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    throw (error as Error).name === 'TimeoutError' ? timedOut(request.timeoutMs) : unreachable(request.baseUrl);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (!response.ok) {
    const error = (json as { error?: { message?: unknown } | string } | undefined)?.error;
    const message = typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : '';
    throw refused(response.status, message, request.apiKey);
  }
  return json;
}

const messages = (request: Request) => [
  { role: 'system', content: request.system },
  { role: 'user', content: request.user },
];

type Gemini = { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] } | undefined;
type OpenAi = { choices?: { message?: { content?: string | null } }[] } | undefined;
type Ollama = { message?: { content?: string } } | undefined;

async function anthropic(request: Request): Promise<string> {
  const client = new Anthropic({
    apiKey: request.apiKey, authToken: null, baseURL: request.baseUrl, timeout: request.timeoutMs,
    // Retries are counted in one place, for every provider.
    maxRetries: 0,
    fetchOptions: { redirect: 'error' },
  });
  const base = {
    model: request.model, max_tokens: 2000, system: request.system,
    messages: [{ role: 'user' as const, content: request.user }],
  };
  try {
    // Effort and fallbacks are only sent with the model known to take them: the model is free text.
    const reply = request.model === DEFAULTS.anthropic.model
      ? await client.beta.messages.create({
          ...base, output_config: { effort: 'low' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        })
      : await client.messages.create(base);
    if (reply.stop_reason === 'refusal') throw new ProviderError('The model declined to answer');
    return reply.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error instanceof Anthropic.APIConnectionTimeoutError) throw timedOut(request.timeoutMs);
    if (error instanceof Anthropic.APIConnectionError) throw unreachable(request.baseUrl);
    if (error instanceof Anthropic.APIError) {
      const body = error.error as { error?: { message?: string } } | undefined;
      throw refused(error.status ?? 0, body?.error?.message ?? '', request.apiKey);
    }
    throw new ProviderError('The provider’s answer could not be read');
  }
}

export async function complete(request: Request): Promise<string> {
  switch (request.provider) {
    case 'gemini': {
      const path = `/models/${encodeURIComponent(request.model.replace(/^models\//, ''))}:generateContent`;
      const reply = (await post(request, path, { 'x-goog-api-key': request.apiKey }, {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.user }] }],
        generationConfig: { responseMimeType: 'application/json' },
      })) as Gemini;
      return (reply?.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
    }
    case 'openai': {
      const headers: Record<string, string> = request.apiKey ? { authorization: `Bearer ${request.apiKey}` } : {};
      const reply = (await post(request, '/chat/completions', headers, {
        model: request.model, messages: messages(request),
        // Local servers such as LM Studio refuse this field.
        ...(isLoopback(request.baseUrl) ? {} : { response_format: { type: 'json_object' } }),
      })) as OpenAi;
      return reply?.choices?.[0]?.message?.content ?? '';
    }
    case 'ollama': {
      const reply = (await post(request, '/api/chat', {}, {
        model: request.model, messages: messages(request), stream: false, format: 'json',
      })) as Ollama;
      return reply?.message?.content ?? '';
    }
    case 'anthropic':
      return anthropic(request);
  }
}
