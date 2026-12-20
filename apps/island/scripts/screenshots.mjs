// Launches the built app, drives it, and saves docs/screens/island-{pill,clipboard}.png.
// The island window is transparent, so a plain backdrop in the design's colour is
// painted behind it for the pictures. Everything else is the app as it runs.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const appDir = resolve(import.meta.dirname, '..');
const out = resolve(appDir, '../../docs/screens');
const data = mkdtempSync(join(tmpdir(), 'hussh-shot-'));
mkdirSync(out, { recursive: true });

const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: [appDir, `--user-data-dir=${data}`],
});
try {
  const page = await app.firstWindow();
  const problems = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.reload();
  await page.getByRole('button', { name: 'Open Hussh' }).waitFor();

  const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  const shot = async (name) => {
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(out, `island-${name}.png`) });
    console.log(name, JSON.stringify(await bounds()));
  };
  await page.evaluate(() => {
    document.body.style.background = '#E9E8E4';
  });
  console.log('renderer has node:', await page.evaluate(() => typeof window.require + ' ' + typeof window.process));
  await shot('pill');

  await page.getByRole('button', { name: 'Open Hussh' }).click();
  await page.getByRole('tab', { name: 'Clipboard' }).click();
  // Obviously fake values, from the demo fixtures' style.
  await page.getByRole('textbox', { name: 'Try it' }).fill(
    'DATABASE_URL=postgres://demo:not-a-real-password@db.example.internal:5432/demo_db\nreport to demo.user@example.test',
  );
  await page.getByRole('button', { name: 'Check' }).click();
  await page.locator('.preview').waitFor();
  await shot('clipboard');

  await page.getByRole('button', { name: 'Copy cleaned' }).click();
  await page.getByText('Copied safely').waitFor();
  console.log('clipboard now:', JSON.stringify(await app.evaluate(({ clipboard }) => clipboard.readText())));
  await page.waitForTimeout(4600);
  console.log('pill after 4s:', (await page.locator('.pill').innerText()).replace(/\n/g, ' | '), JSON.stringify(await bounds()));
  console.log('console problems:', JSON.stringify(problems));
} finally {
  await app.close();
  rmSync(data, { recursive: true, force: true });
}
