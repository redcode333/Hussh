import { describe, expect, it } from 'vitest';
import { glassFor } from '../src/main/logic/glass.ts';
import { windowSize } from '../src/main/logic/window.ts';

const on = { platform: 'win32', release: '10.0.26300', reducedTransparency: false, off: false } as const;

describe('real blur', () => {
  it.each([
    [on, 'acrylic'],
    [{ ...on, release: '10.0.22621' }, 'acrylic'],
    [{ ...on, release: '10.0.22000' }, 'none'],
    [{ ...on, release: '10.0.19045' }, 'none'],
    [{ ...on, platform: 'darwin', release: '24.0.0' }, 'vibrancy'],
    [{ ...on, platform: 'linux' }, 'none'],
    [{ ...on, reducedTransparency: true }, 'none'],
    [{ ...on, off: true }, 'none'],
  ] as const)('%o gives %s', (system, expected) => {
    expect(glassFor(system)).toBe(expected);
  });

  it('needs the window to be exactly the island, with no room for a drawn shadow', () => {
    expect(windowSize({ width: 280, height: 48 }, 'acrylic')).toEqual({ width: 280, height: 48 });
    expect(windowSize({ width: 280, height: 48 })).toEqual({ width: 376, height: 142 });
  });
});
