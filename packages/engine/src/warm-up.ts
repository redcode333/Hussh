import { detect, type DetectOptions } from './detect.ts';

/** Fake values that run the main detectors once. */
export const warmUpSample = [
  'mail warm.up@example.test or call 9876500000',
  'card 4111 1111 1111 1111 on 10.20.30.40',
  'password=not-a-real-value',
  'const warm = true;',
].join('\n');

/** Call once at start-up so that the first real paste is not slowed by a cold engine. */
export function warmUp(options: DetectOptions = {}): void {
  detect(warmUpSample, options);
}
