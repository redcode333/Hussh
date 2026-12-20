import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import serveStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { Sessions } from './auth.ts';
import type { Config } from './config.ts';
import { openStore } from './db/open.ts';
import { HttpError } from './http.ts';
import { adminRoutes } from './routes/admin.ts';
import { deviceRoutes } from './routes/device.ts';
import { judgeRoutes } from './routes/judge.ts';
import { createCompanyWords, type CompanyWords } from './services/company.ts';
import { createContext, type Context } from './services/context.ts';

export interface Limits {
  global: number;
  login: number;
  register: number;
  events: number;
  /** Questions to the model, for the whole organisation. */
  judge: number;
}

/** Requests per minute, per address. */
export const DEFAULT_LIMITS: Limits = { global: 300, login: 5, register: 10, events: 120, judge: 60 };

export interface Deps {
  ctx: Context;
  config: Config;
  sessions: Sessions;
  limits: Limits;
  judge: { timeoutMs?: number };
  words: CompanyWords;
}

/** The dashboard runs only its own scripts and talks only to this server. */
const CONTENT_POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export async function buildApp(
  config: Config,
  options: { limits?: Partial<Limits>; schema?: string; judge?: Deps['judge'] } = {},
): Promise<{ app: FastifyInstance; ctx: Context }> {
  const store = await openStore({ databaseUrl: config.DATABASE_URL, sqlitePath: config.SQLITE_PATH, schema: options.schema });
  let ctx: Context;
  try {
    ctx = await createContext(store, config.SERVER_MASTER_KEY, config.ANCHOR_PATH);
    await ctx.anchor();
  } catch (error) {
    await store.close();
    throw error;
  }
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  // Request bodies are never logged.
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: config.TRUST_PROXY === 'true' });
  await app.register(cookie);
  await app.register(rateLimit, { max: limits.global, timeWindow: '1 minute' });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) return reply.status(error.status).send({ error: error.message, code: error.code });
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status === 429) return reply.status(429).send({ error: 'Too many requests', code: 'rate_limited' });
    if (status < 500) return reply.status(status).send({ error: 'Bad request', code: 'invalid_request' });
    console.error(error);
    return reply.status(500).send({ error: 'Something went wrong', code: 'internal' });
  });
  app.setNotFoundHandler((_request, reply) => reply.status(404).send({ error: 'Not found', code: 'not_found' }));

  const words = createCompanyWords(ctx, config.SERVER_MASTER_KEY);
  const deps: Deps = { ctx, config, sessions: new Sessions(), limits, judge: options.judge ?? {}, words };
  app.get('/healthz', async () => {
    await store.raw('SELECT 1');
    return { ok: true };
  });
  deviceRoutes(app, deps);
  adminRoutes(app, deps);
  judgeRoutes(app, deps);
  if (existsSync(config.WATCHTOWER_DIR)) {
    await app.register(serveStatic, {
      root: resolve(config.WATCHTOWER_DIR),
      setHeaders: (reply) => {
        reply.header('content-security-policy', CONTENT_POLICY);
        reply.header('x-content-type-options', 'nosniff');
      },
    });
  }
  app.addHook('onClose', () => store.close());
  return { app, ctx };
}
