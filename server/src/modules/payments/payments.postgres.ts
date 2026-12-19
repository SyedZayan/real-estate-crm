import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { InstallmentRecord, ReceiptRecord } from '../../shared/memory-db.js';
import { withTransaction } from '../../shared/pg.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { PaymentAccountSummary, PaymentsRepository } from './payments.repository.js';

export class PostgresPaymentsRepository implements PaymentsRepository {
  constructor(private readonly pool: Pool) {}

  async isDirector(userId: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ ok: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.profiles p
         JOIN public.map_project_access a ON a.user_id = p.id
         WHERE p.id = $1 AND p.role = 'admin' AND a.can_edit = true
       ) AS ok`,
      [userId],
    );
    return Boolean(rows[0]?.ok);
  }

  async listAccounts(): Promise<PaymentAccountSummary[]> {
    const { rows } = await this.pool.query<PaymentAccountSummary>(
      `SELECT id, booking_date::text, currency, reserved_price::float8, booking_amount::float8,
              person, listing, next_due::text, planned::int, COALESCE(collected, 0)::float8 AS collected
       FROM public.payment_accounts
       ORDER BY booking_date DESC`,
    );
    return rows;
  }

  async getAccountDetails(bookingId: string): Promise<{
    installments: InstallmentRecord[];
    receipts: ReceiptRecord[];
  } | null> {
    const bookingRes = await this.pool.query(`SELECT 1 FROM public.bookings WHERE id = $1`, [
      bookingId,
    ]);
    if (!bookingRes.rowCount) return null;

    const instRes = await this.pool.query<InstallmentRecord>(
      `SELECT booking_id, seq, due::text, amount::float8, token_credit::float8, created_by, created_at::text
       FROM public.installments WHERE booking_id = $1 ORDER BY seq ASC`,
      [bookingId],
    );
    const recRes = await this.pool.query<ReceiptRecord>(
      `SELECT id, booking_id, seq, amount::float8, reference, recorded_by, recorded_at::text
       FROM public.receipts WHERE booking_id = $1 ORDER BY recorded_at ASC`,
      [bookingId],
    );
    return { installments: instRes.rows, receipts: recRes.rows };
  }

  async planPayments(
    actor: AuthSessionUser,
    input: { booking_id: string; months: number; first_due: string; credit_token: boolean },
  ): Promise<InstallmentRecord[] | 'NOT_FOUND' | 'ALREADY_PLANNED' | 'INVALID'> {
    return withTransaction(this.pool, async (client) => {
      const bRes = await client.query<{ reserved_price: number; booking_amount: number }>(
        `SELECT reserved_price::float8, booking_amount::float8
         FROM public.bookings WHERE id = $1 AND status = 'Confirmed' FOR UPDATE`,
        [input.booking_id],
      );
      const b = bRes.rows[0];
      if (!b) return 'NOT_FOUND';

      const existing = await client.query(`SELECT 1 FROM public.installments WHERE booking_id = $1 LIMIT 1`, [
        input.booking_id,
      ]);
      if ((existing.rowCount ?? 0) > 0) return 'ALREADY_PLANNED';

      const credit = input.credit_token ? b.booking_amount : 0;
      const balance = Number((b.reserved_price - credit).toFixed(2));
      const portion = Math.floor((balance / input.months) * 100) / 100;
      if (balance <= 0 || portion <= 0) return 'INVALID';

      const { rows } = await client.query<InstallmentRecord>(
        `INSERT INTO public.installments (booking_id, seq, due, amount, token_credit, created_by)
         SELECT $1, i, ($2::date + make_interval(months => i - 1))::date,
                CASE WHEN i = $3 THEN $4 - $5 * ($3 - 1) ELSE $5 END,
                CASE WHEN i = 1 THEN $6 ELSE 0 END,
                $7
         FROM generate_series(1, $3) AS i
         RETURNING booking_id, seq, due::text, amount::float8, token_credit::float8, created_by, created_at::text`,
        [input.booking_id, input.first_due, input.months, balance, portion, credit, actor.id],
      );
      return rows;
    });
  }

  async recordPayment(
    actor: AuthSessionUser,
    input: { booking_id: string; seq: number; amount: number; reference: string },
  ): Promise<ReceiptRecord | 'NOT_FOUND' | 'DUPLICATE_REFERENCE' | 'OVERPAYMENT'> {
    return withTransaction(this.pool, async (client) => {
      const remRes = await client.query<{ remaining: number }>(
        `SELECT (i.amount - COALESCE((SELECT sum(r.amount) FROM public.receipts r WHERE r.booking_id = $1 AND r.seq = $2), 0))::float8 AS remaining
         FROM public.installments i WHERE i.booking_id = $1 AND i.seq = $2 FOR UPDATE`,
        [input.booking_id, input.seq],
      );
      const row = remRes.rows[0];
      if (!row) return 'NOT_FOUND';
      if (input.amount <= 0 || input.amount > row.remaining) return 'OVERPAYMENT';

      try {
        const { rows } = await client.query<ReceiptRecord>(
          `INSERT INTO public.receipts (id, booking_id, seq, amount, reference, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, booking_id, seq, amount::float8, reference, recorded_by, recorded_at::text`,
          [randomUUID(), input.booking_id, input.seq, input.amount, input.reference.trim(), actor.id],
        );
        return rows[0];
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') return 'DUPLICATE_REFERENCE';
        throw err;
      }
    });
  }
}
