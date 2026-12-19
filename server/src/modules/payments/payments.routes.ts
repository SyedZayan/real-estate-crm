import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import type { PaymentsService } from './payments.service.js';

export function createPaymentsRoutes(paymentsService: PaymentsService) {
  return async function paymentsRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/payments/accounts',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Payments'],
          summary: 'List confirmed booking payment accounts',
          security: [{ bearerAuth: [] }],
        },
      },
      async () => ({ accounts: await paymentsService.listAccounts() }),
    );

    server.get(
      '/payments/accounts/:bookingId',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Payments'],
          summary: 'Get installment schedule and receipt history for a booking',
          security: [{ bearerAuth: [] }],
          params: z.object({ bookingId: z.string().uuid() }),
        },
      },
      async (req) => paymentsService.getAccountDetails(req.params.bookingId),
    );

    server.post(
      '/payments/accounts/:bookingId/plan',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Payments'],
          summary: 'Generate a monthly installment plan (Director only)',
          security: [{ bearerAuth: [] }],
          params: z.object({ bookingId: z.string().uuid() }),
          body: z.object({
            months: z.number().int().min(1).max(120),
            first_due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            credit_token: z.boolean().default(true),
          }),
        },
      },
      async (req, reply) => {
        const installments = await paymentsService.planPayments(req.user!, {
          booking_id: req.params.bookingId,
          ...req.body,
        });
        return reply.status(201).send({ installments });
      },
    );

    server.post(
      '/payments/accounts/:bookingId/receipts',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Payments'],
          summary: 'Record an installment receipt (Director only)',
          security: [{ bearerAuth: [] }],
          params: z.object({ bookingId: z.string().uuid() }),
          body: z.object({
            seq: z.number().int().min(1).max(120),
            amount: z.number().positive(),
            reference: z.string().trim().min(1).max(80),
          }),
        },
      },
      async (req, reply) => {
        const receipt = await paymentsService.recordPayment(req.user!, {
          booking_id: req.params.bookingId,
          ...req.body,
        });
        return reply.status(201).send({ receipt });
      },
    );
  };
}
