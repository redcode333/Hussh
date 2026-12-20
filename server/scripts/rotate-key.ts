// Re-seals the database under NEW_SERVER_MASTER_KEY. Stop the server first; see docs/deploy.md.
import { loadConfig } from '../src/config.ts';
import { rotateMasterKey } from '../src/services/rotate.ts';

try {
  const config = loadConfig(process.env);
  const done = await rotateMasterKey(config, config.SERVER_MASTER_KEY, process.env['NEW_SERVER_MASTER_KEY'] ?? '');
  console.log(done.length ? `Sealed under the new key: ${done.join(', ')}` : 'Already sealed under the new key.');
  console.log('Now set SERVER_MASTER_KEY to the new value and start the server.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
