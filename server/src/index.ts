import './otel.js';

const { buildApp } = await import('./app.js');
const app = buildApp({ redisUrl: process.env.REDIS_URL ?? 'redis://127.0.0.1:56379' });
const port = Number(process.env.API_PORT ?? 3105);

try {
  await app.listen({ port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
