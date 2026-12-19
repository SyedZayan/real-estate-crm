import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import type { DashboardService } from './dashboard.service.js';

export function createDashboardRoutes(dashboardService: DashboardService) {
  return async function dashboardRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/dashboard/summary',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Dashboard'],
          summary: 'Get role-scoped CRM dashboard metrics',
          security: [{ bearerAuth: [] }],
          querystring: z.object({
            day_start: z.string().datetime().optional(),
            day_end: z.string().datetime().optional(),
          }),
        },
      },
      async (req) =>
        dashboardService.getSummary(req.user!, req.query.day_start, req.query.day_end),
    );
  };
}
