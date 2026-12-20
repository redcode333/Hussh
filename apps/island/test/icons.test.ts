import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const build = resolve(import.meta.dirname, '../build');

describe('the app icon', () => {
  it('has the sizes Windows asks for, each a PNG', () => {
    const ico = readFileSync(join(build, 'icon.ico'));
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
      const at = 6 + i * 16;
      const offset = ico.readUInt32LE(at + 12);
      expect(ico.subarray(offset, offset + 4).toString('latin1')).toBe('\x89PNG');
      expect(ico.readUInt32BE(offset + 16)).toBe(ico[at] || 256);
      return ico[at] || 256;
    });
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
  });
});
