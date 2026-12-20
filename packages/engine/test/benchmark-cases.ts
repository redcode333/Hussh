import { buildCompanyList, type DetectOptions } from '../src/index.ts';
import * as f from './fakes.ts';

const SIZE = 20 * 1024;
const terms = ['bluebird', 'project nimbus', ...Array.from({ length: 200 }, (_, i) => `codename ${i}`)];
export const options: DetectOptions = { companyList: buildCompanyList(terms, 'fake-org-salt') };

const fill = (make: (i: number) => string): string => {
  let out = '';
  for (let i = 0; out.length < SIZE; i++) out += make(i);
  return out.slice(0, SIZE);
};

export const cases: [string, string][] = [
  ['mixed text with secrets', fill((i) => `line ${i}: word${i} talks to db-${i}.internal about ${f.email} ${f.awsKey} 4111 1111 1111 1111\n`)],
  ['all-distinct words', fill((i) => `w${i.toString(36)} `)],
  ['spaced digits', fill((i) => `${i % 10} `)],
  ['one long token', fill(() => 'a')],
  ['dotted labels', fill(() => 'a.')],
  ['base64 blob', fill(() => btoa('just some fake readable text '))],
];
