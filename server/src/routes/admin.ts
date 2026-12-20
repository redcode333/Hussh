import bcrypt from 'bcryptjs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { COOKIE, requireAdmin } from '../auth.ts';
import type { Deps } from '../app.ts';
import { HttpError, parse } from '../http.ts';
import { readAnchors } from '../services/anchors.ts';
import { actOnCase, caseDetail, listCases } from '../services/cases.ts';
import { append, verify } from '../services/chain.ts';
import { writePolicy } from '../services/policy.ts';
import { trustEntries } from '../services/trust-seed.ts';
import { actionSchema, assetSchema, policySchema, trustSchema, wordsAddSchema, wordsRemoveSchema } from '../services/schemas.ts';
import { stats } from '../services/stats.ts';
import { recentLog } from '../services/log.ts';
import { newTools } from '../services/tools.ts';
import { listAssets, saveAsset } from '../services/whispers.ts';
import { refuseRawData } from './guarded.ts';

const loginSchema = z.strictObject({ password: z.string().min(1).max(200) });
const casesQuery = z.object({ status: z.enum(['open', 'watching', 'closed']).optional() });
const statsQuery = z.object({ range: z.enum(['week', 'month']).default('week') });
const logQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });
const idParams = z.object({ id: z.uuid() });

export function adminRoutes(app: FastifyInstance, { ctx, config, sessions, limits, words }: Deps): void {
  const admin = { onRequest: async (request: FastifyRequest) => void requireAdmin(sessions, request) };
  const { db, t } = ctx.store;

  /** Check an admin's change for raw data, validate it, apply it and audit it. */
  async function change<T>(request: FastifyRequest, what: string, schema: z.ZodType<T>, apply: (body: T) => Promise<unknown>) {
    await refuseRawData(ctx, what, request.body);
    const body = parse(schema, request.body);
    return ctx.lock(async () => {
      const result = await apply(body);
      await append(ctx.store, 'admin', '', { changed: what });
      return result;
    });
  }

  app.post('/v1/admin/login', { config: { rateLimit: { max: limits.login, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { password } = parse(loginSchema, request.body);
    if (!(await bcrypt.compare(password, config.ADMIN_PASSWORD_HASH))) {
      throw new HttpError(401, 'unauthorized', 'Wrong password');
    }
    const { id, csrfToken } = sessions.create();
    reply.setCookie(COOKIE, id, { httpOnly: true, sameSite: 'strict', secure: config.COOKIE_SECURE === 'true', path: '/' });
    return { csrfToken };
  });
  app.get('/v1/admin/session', admin, async (request) => ({ csrfToken: requireAdmin(sessions, request).csrf }));
  app.post('/v1/admin/logout', admin, async (request, reply) => {
    sessions.end(request.cookies[COOKIE] ?? '');
    return reply.clearCookie(COOKIE, { path: '/' }).send({ ok: true });
  });

  app.put('/v1/policy', admin, async (request) =>
    change(request, 'policy', policySchema, async (policy) => ({ version: await writePolicy(ctx, policy), ...policy })),
  );

  const trustList = () => trustEntries(ctx);
  app.put('/v1/trust', admin, async (request) =>
    change(request, 'trust', z.strictObject({ entries: z.array(trustSchema).max(500) }), async ({ entries }) => {
      // The list sent replaces the list stored.
      await db.delete(t.trust);
      for (const entry of entries) {
        const values = { match: entry.match, entry: JSON.stringify(entry) };
        await db.insert(t.trust).values(values).onConflictDoUpdate({ target: t.trust.match, set: values });
      }
      return { entries: await trustList() };
    }),
  );

  app.get('/v1/company-words', admin, async () => words.view());
  // Not checked for raw data: these are names on purpose. Only that they changed is audited.
  async function changeWords<T>(request: FastifyRequest, schema: z.ZodType<T>, apply: (body: T) => Promise<unknown>) {
    const body = parse(schema, request.body);
    return ctx.lock(async () => {
      const result = await apply(body);
      await append(ctx.store, 'admin', '', { changed: 'company-words' });
      return result;
    });
  }
  app.post('/v1/company-words', admin, async (request) => changeWords(request, wordsAddSchema, ({ terms }) => words.add(terms)));
  app.post('/v1/company-words/remove', admin, async (request) => changeWords(request, wordsRemoveSchema, ({ terms }) => words.remove(terms)));

  app.get('/v1/assets', admin, async () => ({ assets: await listAssets(ctx) }));
  app.get('/v1/tools/new', admin, async () => ({ tools: await newTools(ctx) }));
  app.get('/v1/org', admin, async () => {
    const devices = await db.select().from(t.devices);
    return { devices: devices.length, teams: [...new Set(devices.map((d) => d.team).filter(Boolean))].sort() };
  });
  app.get('/v1/admin/enrolment', admin, async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { code: config.ENROLMENT_CODE };
  });
  app.put('/v1/assets', admin, async (request) =>
    change(request, 'assets', assetSchema, async (asset) => {
      await saveAsset(ctx, asset);
      return { ok: true };
    }),
  );

  app.get('/v1/cases', admin, async (request) => ({ cases: await listCases(ctx, parse(casesQuery, request.query).status) }));
  app.get('/v1/cases/:id', admin, async (request) => {
    const found = await caseDetail(ctx, parse(idParams, request.params).id);
    if (!found) throw new HttpError(404, 'not_found', 'No such case');
    return found;
  });
  app.post('/v1/cases/:id/actions', admin, async (request) => {
    const { id } = parse(idParams, request.params);
    await refuseRawData(ctx, 'case-action', request.body);
    const { action, note } = parse(actionSchema, request.body);
    const result = await ctx.lock(() => actOnCase(ctx, id, action, note));
    if (!result) throw new HttpError(404, 'not_found', 'No such case');
    return result;
  });

  app.get('/v1/stats', admin, async (request) => stats(ctx, parse(statsQuery, request.query).range));
  app.get('/v1/audit/verify', admin, async () => ctx.lock(() => verify(ctx.store, ctx.anchorPath)));
  app.get('/v1/audit/events', admin, async (request) => ({ events: await recentLog(ctx, parse(logQuery, request.query).limit) }));
  app.get('/v1/audit/anchors', admin, async () => ({ anchors: await readAnchors(ctx.anchorPath) }));
}
