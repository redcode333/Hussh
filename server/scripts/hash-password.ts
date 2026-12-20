// Prints a bcrypt hash for ADMIN_PASSWORD_HASH. The password is read from standard input.
import { createInterface } from 'node:readline';
import bcrypt from 'bcryptjs';

const lines = createInterface({ input: process.stdin });
process.stderr.write('Admin password (will be visible): ');
lines.once('line', (password) => {
  lines.close();
  if (password.length < 12) {
    console.error('Use at least 12 characters.');
    process.exit(1);
  }
  console.log(`'${bcrypt.hashSync(password, 12)}'`);
});
