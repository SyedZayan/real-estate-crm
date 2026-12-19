import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { BookingRecord } from '../../shared/memory-db.js';
import { withTransaction } from '../../shared/pg.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { BookingsRepository, BookingTotal } from './bookings.repository.js';

export class PostgresBookingsRepository implements BookingsRepository {
  constructor(private readonly pool: Pool) {}

  async list(
    user: AuthSessionUser,
    page: number,
    pageSize: number,
  ): Promise<{ items: BookingRecord[]; total: number }> {
    const offset = (page - 1) * pageSize;
    const { rows } = await this.pool.query<BookingRecord>(
      `SELECT id, lead_id, unit_id, booked_by, booking_date::text,
              booking_amount::float8, reserved_price::float8, currency,
              status, agent_name, notes, created_at::text, updated_at::text
       FROM public.bookings
       WHERE ($1::text = 'admin' OR booked_by = $2::uuid)
       ORDER BY created_at DESC
       LIMIT $3 OFFSET $4`,
      [user.role, user.id, pageSize, offset],
    );
    const countRes = await this.pool.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM public.bookings
       WHERE ($1::text = 'admin' OR booked_by = $2::uuid)`,
      [user.role, user.id],
    );
    return { items: rows, total: countRes.rows[0]?.total ?? 0 };
  }

  async totals(user: AuthSessionUser): Promise<BookingTotal[]> {
    const { rows } = await this.pool.query<BookingTotal>(
      `SELECT currency, count(*)::int AS count,
              COALESCE(sum(reserved_price), 0)::float8 AS reserved,
              COALESCE(sum(booking_amount), 0)::float8 AS tokens
       FROM public.bookings
       WHERE status = 'Confirmed'
         AND ($1::text = 'admin' OR booked_by = $2::uuid)
       GROUP BY currency`,
      [user.role, user.id],
    );
    return rows;
  }

  async bookUnit(
    actor: AuthSessionUser,
    input: { lead_id: string; unit_id: string; booking_amount: number; notes?: string | null },
  ): Promise<BookingRecord | 'UNIT_NOT_FOUND' | 'LEAD_NOT_FOUND' | 'ALREADY_BOOKED' | 'FORBIDDEN'> {
    return withTransaction(this.pool, async (client) => {
      const unitRes = await client.query<{
        id: string;
        unit_number: string;
        price: number;
        status: string;
        assigned_to: string | null;
        currency: string | null;
      }>(
        `SELECT u.id, u.unit_number, u.price::float8, u.status, u.assigned_to, ul.currency
         FROM public.units u
         LEFT JOIN public.unit_locations ul ON ul.unit_id = u.id
         WHERE u.id = $1 FOR UPDATE OF u`,
        [input.unit_id],
      );
      const unit = unitRes.rows[0];
      if (!unit) return 'UNIT_NOT_FOUND';

      const leadRes = await client.query<{
        id: string;
        assigned_to: string | null;
        budget_currency: string | null;
      }>(
        `SELECT id, assigned_to, budget_currency
         FROM public.leads WHERE id = $1 AND archived_at IS NULL FOR UPDATE`,
        [input.lead_id],
      );
      const lead = leadRes.rows[0];
      if (!lead) return 'LEAD_NOT_FOUND';

      if (actor.role === 'sales_rep' && (unit.assigned_to !== actor.id || lead.assigned_to !== actor.id)) {
        return 'FORBIDDEN';
      }
      if (unit.status !== 'Available') return 'ALREADY_BOOKED';

      const currency = unit.currency ?? lead.budget_currency ?? 'PKR';
      await client.query(`UPDATE public.units SET status = 'Booked', updated_at = now() WHERE id = $1`, [
        unit.id,
      ]);
      await client.query(`UPDATE public.leads SET stage = 'Booked', updated_at = now() WHERE id = $1`, [
        lead.id,
      ]);

      const { rows } = await client.query<BookingRecord>(
        `INSERT INTO public.bookings
           (id, lead_id, unit_id, booked_by, booking_date, booking_amount, reserved_price, currency, status, agent_name, notes)
         VALUES ($1, $2, $3, $4, now(), $5, $6, $7, 'Confirmed', $8, $9)
         RETURNING id, lead_id, unit_id, booked_by, booking_date::text,
                   booking_amount::float8, reserved_price::float8, currency,
                   status, agent_name, notes, created_at::text, updated_at::text`,
        [
          randomUUID(),
          lead.id,
          unit.id,
          actor.id,
          input.booking_amount,
          unit.price,
          currency,
          actor.full_name,
          input.notes ?? null,
        ],
      );

      await client.query(
        `INSERT INTO public.lead_notes (id, lead_id, author_id, note, task_type, is_completed, completed_at, completed_by)
         VALUES ($1, $2, $3, $4, 'Booking', true, now(), $3)`,
        [randomUUID(), lead.id, actor.id, `Booked unit ${unit.unit_number} (${currency} ${unit.price})`],
      );

      return rows[0];
    });
  }
}
