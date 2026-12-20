import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAdmin, requireDevice } from '../auth.ts';
import type { Deps } from '../app.ts';
import { parse } from '../http.ts';
import { append } from '../services/chain.ts';
import { createJudge } from '../services/judge/judge.ts';
import { judgeSettingsSchema, judgeTextSchema } from '../services/schemas.ts';
import { refuseRawData } from './guarded.ts';

export function judgeRoutes(app: FastifyInstance, { ctx, config, sessions, limits, judge: options, words }: Deps): void {
  const judge = createJudge(ctx, config.SERVER_MASTER_KEY, { timeoutMs: options.timeoutMs, perMinute: limits.judge });
  const admin = { onRequest: async (request: FastifyRequest) => void requireAdmin(sessions, request) };

  app.get('/v1/settings/judge', admin, async () => judge.view());

  // Not checked for raw data like other changes: the API key is a secret on purpose. It is never logged.
  app.put('/v1/settings/judge', admin, async (request) => {
    const input = parse(judgeSettingsSchema, request.body);
    return ctx.lock(async () => {
      await judge.save(input);
      await append(ctx.store, 'admin', '', { changed: 'judge' });
      return judge.view();
    });
  });

  app.post('/v1/settings/judge/test', admin, async () => judge.test());

  app.post('/v1/judge', async (request) => {
    const device = await requireDevice(ctx, request);
    await refuseRawData(ctx, 'judge', request.body, device.id);
    const { maskedText } = parse(judgeTextSchema, request.body);
    return judge.judge(await words.mask(maskedText));
  });
}
