/**
 * Whether the system can blur what is behind the island. It blurs the whole
 * window, so with it the window is the island: system corners, no morph.
 */
export type Glass = 'acrylic' | 'vibrancy' | 'none';

export interface System {
  platform: string;
  release: string;
  reducedTransparency: boolean;
  /** HUSSH_BLUR=1. The designed pill is the default, because blur replaces its shape. */
  asked: boolean;
}

// backgroundMaterial needs Windows 11 22H2.
const ACRYLIC_BUILD = 22621;

export function glassFor({ platform, release, reducedTransparency, asked }: System): Glass {
  if (!asked || reducedTransparency) return 'none';
  if (platform === 'darwin') return 'vibrancy';
  return platform === 'win32' && Number(release.split('.')[2] ?? 0) >= ACRYLIC_BUILD ? 'acrylic' : 'none';
}
