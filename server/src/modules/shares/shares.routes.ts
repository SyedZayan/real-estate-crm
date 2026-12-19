import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import type { SharesService } from './shares.service.js';

export function createSharesRoutes(sharesService: SharesService) {
  return async function sharesRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/shares',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Shares'],
          summary: 'List client share links created by current user',
          security: [{ bearerAuth: [] }],
        },
      },
      async (req) => ({ shares: await sharesService.listMine(req.user!) }),
    );

    server.post(
      '/shares',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Shares'],
          summary: 'Create a client property shortlist link (1-10 units, 1/3/7 days)',
          security: [{ bearerAuth: [] }],
          body: z.object({
            units: z.array(z.string().uuid()).min(1).max(10),
            title: z.string().trim().min(2).max(120),
            contact: z.string().trim().min(3).max(120),
            days: z.union([z.literal(1), z.literal(3), z.literal(7)]).default(3),
          }),
        },
      },
      async (req, reply) => {
        const share = await sharesService.createShare(req.user!, req.body);
        return reply.status(201).send({ share });
      },
    );

    server.delete(
      '/shares/:token',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Shares'],
          summary: 'Revoke a client share link',
          security: [{ bearerAuth: [] }],
          params: z.object({ token: z.string().uuid() }),
        },
      },
      async (req) => sharesService.revokeShare(req.user!, req.params.token),
    );

    server.get(
      '/public/shares/:token',
      {
        schema: {
          tags: ['Shares'],
          summary: 'Publicly open an active client shortlist link',
          params: z.object({ token: z.string().uuid() }),
        },
      },
      async (req) => sharesService.openPublicShare(req.params.token),
    );
  };
}
