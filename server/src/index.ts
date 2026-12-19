import { buildApp } from './app.js';
import { env } from './config/env.js';

async function start() {
  if(env.DATA_MODE!=='postgres') throw Error('The portal requires DATA_MODE=postgres and a standalone DATABASE_URL. Memory mode is reserved for isolated API tests.');
  const app = await buildApp();
  try {
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
    app.log.info(`Swagger docs available at http://localhost:${env.PORT}/docs`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
