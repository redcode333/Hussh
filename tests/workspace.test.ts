import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const readJson = <T>(path: string): T =>
  JSON.parse(readFileSync(resolve(root, path), 'utf8')) as T;

const { workspaces } = readJson<{ workspaces: string[] }>('package.json');

describe('repo setup', () => {
  it('declares the six workspaces', () => {
    expect(workspaces).toEqual([
      'packages/engine',
      'server',
      'apps/island',
      'apps/watchtower',
      'hooks',
      'fixtures',
    ]);
  });

  it.each(workspaces)('%s has a private @hussh package.json', (dir) => {
    expect(existsSync(resolve(root, dir, 'package.json'))).toBe(true);
    const pkg = readJson<{ name: string; private: boolean }>(`${dir}/package.json`);
    expect(pkg.name).toMatch(/^@hussh\//);
    expect(pkg.private).toBe(true);
  });

  it('keeps TypeScript strict', () => {
    const base = readJson<{ compilerOptions: { strict: boolean } }>('tsconfig.base.json');
    expect(base.compilerOptions.strict).toBe(true);
  });

  it('ignores env files and databases', () => {
    const ignored = readFileSync(resolve(root, '.gitignore'), 'utf8').split(/\r?\n/);
    expect(ignored).toEqual(expect.arrayContaining(['.env*', '*.db']));
  });
});
