import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { randomToken, sha256 } from './crypto.ts';
import { HttpError } from './http.ts';
import type { Context } from './services/context.ts';
import { deviceForToken, type Device } from './services/events.ts';

export const COOKIE = 'hussh_session';
const LIFETIME_MS = 8 * 60 * 60 * 1000;

const same = (a: string, b: string): boolean => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
export const secretsMatch = same;

/** Admin sessions live in memory: restarting the server signs everyone out. */
export class Sessions {
  private readonly live = new Map<string, { csrf: string; expires: number }>();

  create(): { id: string; csrfToken: string } {
    const id = randomToken();
    const csrfToken = randomToken();
    this.live.set(sha256(id), { csrf: csrfToken, expires: Date.now() + LIFETIME_MS });
    return { id, csrfToken };
  }

  get(id: string | undefined): { csrf: string } | undefined {
    if (!id) return undefined;
    const session = this.live.get(sha256(id));
    if (session && session.expires < Date.now()) this.live.delete(sha256(id));
    return this.live.get(sha256(id));
  }

  end(id: string): void {
    this.live.delete(sha256(id));
  }
}

/** A signed-in admin. Anything that changes state also needs the CSRF token. */
export function requireAdmin(sessions: Sessions, request: FastifyRequest): { csrf: string } {
  const session = sessions.get(request.cookies[COOKIE]);
  if (!session) throw new HttpError(401, 'unauthorized', 'Sign in first');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const sent = request.headers['x-csrf-token'];
    if (typeof sent !== 'string' || !same(sent, session.csrf)) throw new HttpError(403, 'csrf', 'Missing or wrong CSRF token');
  }
  return session;
}

export async function requireDevice(ctx: Context, request: FastifyRequest): Promise<Device> {
  const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
  const device = token ? await deviceForToken(ctx, token) : undefined;
  if (!device) throw new HttpError(401, 'unauthorized', 'A valid device token is needed');
  return device;
}
