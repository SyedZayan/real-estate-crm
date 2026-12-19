import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { env } from '../../config/env.js';

export async function healthRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/health',
    {
      schema: {
        tags: ['Health'],
        summary: 'API health check',
        response: {
          200: z.object({
            status: z.literal('ok'),
            service: z.string(),
            mode: z.enum(['memory', 'postgres']),
            timestamp: z.string(),
          }),
        },
      },
    },
    async () => ({
      status: 'ok' as const,
      service: 'nestcrm-server',
      mode: env.DATA_MODE,
      timestamp: new Date().toISOString(),
    }),
  );
}
