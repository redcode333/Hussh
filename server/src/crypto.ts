import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync } from 'node:crypto';

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
export const hmac = (key: Buffer, value: string): string => createHmac('sha256', key).update(value).digest('hex');
export const randomToken = (): string => randomBytes(32).toString('base64url');

/** JSON with object keys sorted, so equal data always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const derive = (masterKey: string, salt: Buffer): Buffer => scryptSync(masterKey, salt, 32);

/** AES-256-GCM, stored as salt.iv.tag.data in base64url. */
export function seal(masterKey: string, plain: Buffer): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(masterKey, salt), iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return [salt, iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url')).join('.');
}

export function open(masterKey: string, sealed: string): Buffer {
  const [salt, iv, tag, data] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'));
  if (!salt || !iv || !tag || !data) throw new Error('Malformed sealed value');
  const decipher = createDecipheriv('aes-256-gcm', derive(masterKey, salt), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}
