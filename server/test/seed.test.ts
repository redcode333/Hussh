import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createCompanyWords } from '../src/services/company.ts';
import { newTools } from '../src/services/tools.ts';

describe('demo seed', () => {
  it('leaves the unlisted site as the only AI tool new this week', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hussh-seed-'));
    const env = {
      SERVER_MASTER_KEY: randomBytes(32).toString('base64url'),
      ADMIN_PASSWORD_HASH: bcrypt.hashSync('demo-admin-passphrase', 4),
      ENROLMENT_CODE: 'demo-enrolment-code',
      SQLITE_PATH: join(dir, 'seed.db'),
      ANCHOR_PATH: join(dir, 'anchors.log'),
    };
    try {
      const run = spawnSync(process.execPath, [fileURLToPath(new URL('../../fixtures/seed.ts', import.meta.url))], {
        env: { ...process.env, ...env, DATABASE_URL: '' }, encoding: 'utf8',
      });
      expect(run.status, run.stderr).toBe(0);
      const { app, ctx } = await buildApp(loadConfig(env));
      const fresh = await newTools(ctx);
      const words = await createCompanyWords(ctx, env.SERVER_MASTER_KEY).view();
      expect(words.terms.map((w) => w.term)).toEqual(['Bluebird', 'Northwind Labs', 'Project Falcon']);
      await app.close();
      expect(fresh.map((tool) => tool.match)).toEqual(['demo-pdf-tool.example.test']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
