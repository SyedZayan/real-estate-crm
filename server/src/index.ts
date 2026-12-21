import { buildApp } from './app.js';
import { env } from './config/env.js';
import { createPgPool } from './shared/pg.js';
import { validateRuntime, verifyDirectory } from './production.js';

async function start() {
  if (env.DATA_MODE !== 'postgres') throw Error('The API requires standalone PostgreSQL.');
  validateRuntime();
  const pool = createPgPool();
  if (env.NODE_ENV === 'production') {
    try {
      await verifyDirectory(pool);
    } catch (error) {
      await pool.end();
      throw error;
    }
  }
  const app = await buildApp(pool);
  let draining = false;
  async function shutdown() {
    if (draining) return;
    draining = true;
    const force = setTimeout(() => process.exit(1), 30000).unref();
    try {
      await app.close();
    } finally {
      clearTimeout(force);
    }
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  try {
    await app.listen({ port: env.PORT, host: '127.0.0.1' });
  } catch (error) {
    await shutdown();
    throw error;
  }
}
start().catch((error) => {
  console.error('NestCRM startup failed.', error.code || error.message);
  process.exitCode = 1;
});
