import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('the scan worker', () => {
  it('can finish a large zip with a PDF in it without taking the app down', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hussh-crash-'));
    try {
      const child = spawnSync(process.execPath, [fileURLToPath(new URL('./scan-child.ts', import.meta.url)), dir], { encoding: 'utf8', timeout: 90_000 });
      expect({ status: child.status, signal: child.signal, out: child.stdout.trim() }).toEqual({ status: 0, signal: null, out: 'still running' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 100_000);
});
