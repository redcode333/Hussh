import { HttpError } from '../http.ts';
import { append } from '../services/chain.ts';
import type { Context } from '../services/context.ts';
import { rawDataTypes } from '../services/guard.ts';

/** Refuse a payload that carries raw data, and record that it happened, without the data. */
export async function refuseRawData(ctx: Context, route: string, body: unknown, deviceId = ''): Promise<void> {
  const types = [...new Set(rawDataTypes(body))];
  if (types.length === 0) return;
  await ctx.lock(() => append(ctx.store, 'refused', deviceId, { note: 'raw data refused', route, types }));
  throw new HttpError(422, 'raw_data_refused', `Raw data refused: ${types.join(', ')}`);
}
