/** Run in its own process by crash.test.ts, because what it guards against ends the process. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8 } from 'fflate';
import * as demo from '../../../fixtures/make-files.ts';
import { createScanner } from '../src/main/logic/files/scanner.ts';

const path = join(process.argv[2]!, 'big.zip');
const log = Array.from({ length: 60_000 }, (_, i) => `request from ${demo.email(i)} ok`).join('\n');
writeFileSync(path, demo.zip({ 'app.log': strToU8(log), 'invoice.pdf': demo.pdf() }));
await createScanner(new URL('../src/main/logic/files/worker.ts', import.meta.url))({ path, vault: {}, salt: 's' }, () => {}).result;
// The worker is now on its way out.
await new Promise((done) => setTimeout(done, 3000));
console.log('still running');
