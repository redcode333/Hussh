/**
 * A local demo: a throwaway database filled from fixtures/seed.ts, and the server serving the
 * built Watchtower. The login below is for this demo only.
 *
 *   npm run demo -w @hussh/watchtower             run until Ctrl+C
 *   npm run demo -w @hussh/watchtower -- --shot   also save screenshots (needs Microsoft Edge), then stop
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

const PASSWORD = 'demo-admin-passphrase';
const PORT = Number(process.env.PORT ?? 8080);
const root = fileURLToPath(new URL('../../../', import.meta.url));
const at = (path) => join(root, path);

if (!existsSync(at('apps/watchtower/dist/index.html'))) {
  console.error('Build it first: npm run build -w @hussh/watchtower');
  process.exit(1);
}

const data = mkdtempSync(join(tmpdir(), 'hussh-demo-'));
const env = {
  ...process.env,
  SERVER_MASTER_KEY: randomBytes(32).toString('base64url'),
  ADMIN_PASSWORD_HASH: bcrypt.hashSync(PASSWORD, 10),
  ENROLMENT_CODE: 'demo-enrolment-code',
  DATABASE_URL: '',
  SQLITE_PATH: join(data, 'demo.db'),
  ANCHOR_PATH: join(data, 'anchors.log'),
  HOST: '127.0.0.1',
  PORT: String(PORT),
  COOKIE_SECURE: 'false',
};

const seeded = spawnSync(process.execPath, [at('fixtures/seed.ts')], { env, stdio: 'inherit' });
if (seeded.status !== 0) process.exit(1);
const server = spawn(process.execPath, [at('server/src/main.ts')], { env, stdio: 'inherit' });

const stop = () => {
  server.kill();
  server.once('exit', () => {
    rmSync(data, { recursive: true, force: true });
    process.exit(process.exitCode ?? 0);
  });
};
process.once('SIGINT', stop);

const url = `http://127.0.0.1:${PORT}/`;
for (let tries = 0; ; tries++) {
  if (await fetch(`${url}healthz`).then((r) => r.ok, () => false)) break;
  if (tries > 100 || server.exitCode !== null) throw new Error('The server did not start');
  await new Promise((done) => setTimeout(done, 100));
}
console.log(`\nWatchtower: ${url}\nAdmin password (this demo only): ${PASSWORD}\n`);

if (process.argv.includes('--shot')) {
  const { chromium } = await import('playwright-core');
  const out = at('docs/screens');
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge' });
  const problems = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1160 }, reducedMotion: 'reduce' });
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(url);
    await page.getByLabel('Admin password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: /payment-engine is/ }).click();
    await page.getByText('Why this needs you').waitFor();
    await page.getByText('Audit chain intact').waitFor();
    await page.screenshot({ path: join(out, 'watchtower.png'), fullPage: true });

    // Not for the repository: every page at the two laptop widths, to look over.
    const extra = process.env.SHOTS;
    if (extra) {
      mkdirSync(extra, { recursive: true });
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        for (const id of ['today', 'cases', 'whispers', 'tools', 'audit', 'policies', 'settings']) {
          await page.goto(`${url}#/${id}`);
          await page.waitForLoadState('networkidle');
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          if (wide > 0) problems.push(`${id} at ${width} scrolls sideways by ${wide}px`);
          await page.screenshot({ path: join(extra, `${id}-${width}.png`), fullPage: true });
        }
      }
    }
  } finally {
    await browser.close();
    console.log('problems:', JSON.stringify(problems));
    process.exitCode = problems.length ? 1 : 0;
    stop();
  }
}
