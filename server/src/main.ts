import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';

try {
  const config = loadConfig(process.env);
  const { app } = await buildApp(config);
  await app.listen({ host: config.HOST, port: config.PORT });
  console.log(`Hussh server listening on http://${config.HOST}:${config.PORT}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void app.close().then(() => process.exit(0)));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
