import { detect, type DetectOptions, type Finding } from '../src/index.ts';

export const types = (text: string, options?: DetectOptions): string[] =>
  detect(text, options).map((f) => f.type);

export const only = (text: string, options?: DetectOptions): Finding => {
  const found = detect(text, options);
  if (found.length !== 1 || !found[0]) {
    throw new Error(`expected one finding, got ${JSON.stringify(found.map((f) => f.type))}`);
  }
  return found[0];
};
