import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import type { BookingsService } from './bookings.service.js';

export function createBookingsRoutes(bookingsService: BookingsService) {
  return async function bookingsRoutes(app: FastifyInstance) {
    const server = app.withTypeProvider<ZodTypeProvider>();

    server.get(
      '/bookings',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Bookings'],
          summary: 'List reservations',
          security: [{ bearerAuth: [] }],
          querystring: z.object({
            page: z.coerce.number().int().min(1).default(1),
            page_size: z.coerce.number().int().min(1).max(100).default(20),
          }),
        },
      },
      async (req) => bookingsService.list(req.user!, req.query.page, req.query.page_size),
    );

    server.get(
      '/bookings/totals',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Bookings'],
          summary: 'Get confirmed booking totals grouped by currency',
          security: [{ bearerAuth: [] }],
        },
      },
      async (req) => ({ totals: await bookingsService.totals(req.user!) }),
    );

    server.post(
      '/bookings',
      {
        preHandler: [requireAuth],
        schema: {
          tags: ['Bookings'],
          summary: 'Reserve an available unit for a lead (atomic)',
          security: [{ bearerAuth: [] }],
          body: z.object({
            lead_id: z.string().uuid(),
            unit_id: z.string().uuid(),
            booking_amount: z.number().nonnegative(),
            notes: z.string().trim().max(1000).nullable().optional(),
          }),
        },
      },
      async (req, reply) => {
        const booking = await bookingsService.bookUnit(req.user!, req.body);
        return reply.status(201).send({ booking });
      },
    );
  };
}
