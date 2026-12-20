import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sha256 } from '../crypto.ts';
import { deviceSummary } from '../services/stats.ts';
import { trustEntries } from '../services/trust-seed.ts';
import { whispersProgress } from '../services/whispers.ts';
import { requireAdmin, requireDevice, secretsMatch, COOKIE } from '../auth.ts';
import type { Deps } from '../app.ts';
import { HttpError, parse } from '../http.ts';
import { noticesFor } from '../services/cases.ts';
import { forbiddenFingerprints, ingest, registerDevice } from '../services/events.ts';
import { forTeam, readPolicy } from '../services/policy.ts';
import { eventSchema, registerSchema } from '../services/schemas.ts';
import { refuseRawData } from './guarded.ts';

export function deviceRoutes(app: FastifyInstance, { ctx, config, sessions, limits, words }: Deps): void {
  const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

  app.post('/v1/devices/register', perMinute(limits.register), async (request, reply) => {
    const body = parse(registerSchema, request.body);
    if (!secretsMatch(body.enrolmentCode, config.ENROLMENT_CODE)) {
      throw new HttpError(401, 'unauthorized', 'Wrong enrolment code');
    }
    await refuseRawData(ctx, 'register', request.body);
    return reply.status(201).send(await registerDevice(ctx, body.deviceName, body.osUserHash, body.team));
  });

  // The reply says nothing about matches, so it cannot be used to test guesses.
  app.post('/v1/events', perMinute(limits.events), async (request, reply) => {
    const device = await requireDevice(ctx, request);
    await refuseRawData(ctx, 'events', request.body, device.id);
    const event = parse(eventSchema, request.body);
    const forbidden = forbiddenFingerprints(event);
    if (forbidden.length > 0) {
      throw new HttpError(400, 'fingerprint_not_allowed', `No fingerprints for: ${[...new Set(forbidden)].join(', ')}`);
    }
    // A laptop with an old word list may still have a company term in its text.
    if (event.maskedPreview) event.maskedPreview = (await words.mask(event.maskedPreview)).slice(0, 500);
    if (event.reason) event.reason = (await words.mask(event.reason)).slice(0, 500);
    return reply.status(201).send(await ctx.lock(() => ingest(ctx, device, event)));
  });

  app.get('/v1/notices', async (request) => ({
    notices: await noticesFor(ctx, (await requireDevice(ctx, request)).pseudonym),
  }));

  app.get('/v1/me/summary', async (request) => {
    const device = await requireDevice(ctx, request);
    // The laptop says when its day started: the server does not know its time zone.
    const { since } = parse(z.strictObject({ since: z.iso.datetime() }), request.query);
    return {
      ...(await deviceSummary(ctx, device.id, Date.parse(since))),
      whispers: await whispersProgress(ctx, device.pseudonym),
    };
  });

  app.get('/v1/trust', async (request, reply) => {
    if (sessions.get(request.cookies[COOKIE]) !== undefined) requireAdmin(sessions, request);
    else await requireDevice(ctx, request);
    const entries = await trustEntries(ctx);
    const etag = `"${sha256(JSON.stringify(entries)).slice(0, 32)}"`;
    reply.header('etag', etag);
    if (request.headers['if-none-match'] === etag) return reply.status(304).send();
    return { entries };
  });

  app.get('/v1/policy', async (request, reply) => {
    const admin = sessions.get(request.cookies[COOKIE]) !== undefined;
    const team = admin ? undefined : (await requireDevice(ctx, request)).team;
    if (admin) requireAdmin(sessions, request);
    const { version, policy } = await readPolicy(ctx);
    const companyList = team === undefined ? undefined : await words.deviceList();
    const etag = `"v${version}${team ? `-${encodeURIComponent(team)}` : ''}${companyList ? `-w${companyList.version}` : ''}"`;
    reply.header('etag', etag);
    if (request.headers['if-none-match'] === etag) return reply.status(304).send();
    return team === undefined
      ? { version, ...policy }
      : { version, ...forTeam(policy, team), fingerprintSalt: ctx.salt, companyList };
  });
}
