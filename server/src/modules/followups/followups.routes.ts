import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import type { FollowUpsService } from './followups.service.js';

export function createFollowUpsRoutes(followUpsService: FollowUpsService) {
  return async function followUpsRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/follow-ups',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Follow-ups'],
          summary: 'List scheduled follow-up tasks',
          security: [{ bearerAuth: [] }],
        },
      },
      async (req) => ({ items: await followUpsService.listQueue(req.user!) }),
    );

    server.patch(
      '/follow-ups/:id',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Follow-ups'],
          summary: 'Reschedule or complete a follow-up task',
          security: [{ bearerAuth: [] }],
          params: z.object({ id: z.string().uuid() }),
          body: z.object({
            expected_follow_up_date: z.string().datetime().nullable().optional(),
            next_follow_up_date: z.string().datetime().nullable().optional(),
            is_completed: z.boolean().optional(),
          }),
        },
      },
      async (req) => ({
        task: await followUpsService.changeFollowUp(req.user!, req.params.id, req.body),
      }),
    );

    server.get(
      '/inbox',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Follow-ups'],
          summary: 'List inbox notifications with unread count',
          security: [{ bearerAuth: [] }],
        },
      },
      async (req) => followUpsService.listInbox(req.user!),
    );

    server.post(
      '/inbox/:notice/read',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Follow-ups'],
          summary: 'Mark an inbox notice as read without closing the task',
          security: [{ bearerAuth: [] }],
          params: z.object({ notice: z.string().min(1).max(160) }),
        },
      },
      async (req) => followUpsService.markNoticeRead(req.user!, req.params.notice),
    );
  };
}
