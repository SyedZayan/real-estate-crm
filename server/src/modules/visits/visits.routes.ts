import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { createVisitSchema, updateVisitSchema, visitStatusEnum } from './visits.schemas.js';
import type { VisitsService } from './visits.service.js';

export function createVisitsRoutes(visitsService: VisitsService) {
  return async function visitsRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/visits',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Visits'],
          summary: 'List site visits calendar',
          security: [{ bearerAuth: [] }],
          querystring: z.object({ status: visitStatusEnum.optional() }),
        },
      },
      async (req) => ({ visits: await visitsService.list(req.user!, req.query.status) }),
    );

    server.get(
      '/visits/counts',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Visits'],
          summary: 'Get daily visit counts for a 31-day window',
          security: [{ bearerAuth: [] }],
          querystring: z.object({
            first_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            zone: z.string().default('Asia/Karachi'),
          }),
        },
      },
      async (req) => ({ counts: await visitsService.counts(req.query.first_day, req.query.zone) }),
    );

    server.post(
      '/visits',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Visits'],
          summary: 'Schedule a site visit with conflict detection',
          security: [{ bearerAuth: [] }],
          body: createVisitSchema,
        },
      },
      async (req, reply) => {
        const visit = await visitsService.schedule(req.user!, req.body);
        return reply.status(201).send({ visit });
      },
    );

    server.patch(
      '/visits/:id',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Visits'],
          summary: 'Reschedule or record outcome/cancellation for a site visit',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: updateVisitSchema,
        },
      },
      async (req) => ({ visit: await visitsService.update(req.user!, req.params.id, req.body) }),
    );
  };
}
