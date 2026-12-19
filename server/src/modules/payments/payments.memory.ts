import { randomUUID } from 'node:crypto';
import type { InstallmentRecord, MemoryDatabase, ReceiptRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { PaymentAccountSummary, PaymentsRepository } from './payments.repository.js';

export class InMemoryPaymentsRepository implements PaymentsRepository {
  constructor(private readonly db: MemoryDatabase) {}

  async isDirector(userId: string): Promise<boolean> {
    const u = this.db.profiles.get(userId);
    if (!u || u.profile.role !== 'admin') return false;
    return this.db.projectAccess.some((a) => a.user_id === userId && a.can_edit);
  }

  async listAccounts(): Promise<PaymentAccountSummary[]> {
    const results: PaymentAccountSummary[] = [];
    for (const b of this.db.bookings.values()) {
      if (b.status !== 'Confirmed') continue;
      const lead = this.db.leads.get(b.lead_id);
      const unit = this.db.units.get(b.unit_id);
      const inst = this.db.installments.filter((i) => i.booking_id === b.id);
      let collected = 0;
      let nextDue: string | null = null;

      for (const item of inst) {
        const paid = this.db.receipts
          .filter((r) => r.booking_id === b.id && r.seq === item.seq)
          .reduce((sum, r) => sum + r.amount, 0);
        collected += item.token_credit + paid;
        if (paid < item.amount && (!nextDue || item.due < nextDue)) {
          nextDue = item.due;
        }
      }

      results.push({
        id: b.id,
        booking_date: b.booking_date,
        currency: b.currency,
        reserved_price: b.reserved_price,
        booking_amount: b.booking_amount,
        person: lead ? `${lead.first_name} ${lead.last_name}`.trim() : 'Client',
        listing: unit ? (unit.listing_name ?? unit.unit_number) : 'Unit',
        next_due: nextDue,
        planned: inst.length,
        collected: Number(collected.toFixed(2)),
      });
    }
    return results;
  }

  async getAccountDetails(bookingId: string): Promise<{
    installments: InstallmentRecord[];
    receipts: ReceiptRecord[];
  } | null> {
    if (!this.db.bookings.has(bookingId)) return null;
    return {
      installments: this.db.installments
        .filter((i) => i.booking_id === bookingId)
        .sort((a, b) => a.seq - b.seq),
      receipts: this.db.receipts
        .filter((r) => r.booking_id === bookingId)
        .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)),
    };
  }

  async planPayments(
    actor: AuthSessionUser,
    input: { booking_id: string; months: number; first_due: string; credit_token: boolean },
  ): Promise<InstallmentRecord[] | 'NOT_FOUND' | 'ALREADY_PLANNED' | 'INVALID'> {
    const booking = this.db.bookings.get(input.booking_id);
    if (!booking || booking.status !== 'Confirmed') return 'NOT_FOUND';
    if (this.db.installments.some((i) => i.booking_id === input.booking_id)) {
      return 'ALREADY_PLANNED';
    }

    const credit = input.credit_token ? booking.booking_amount : 0;
    const balance = Number((booking.reserved_price - credit).toFixed(2));
    if (balance <= 0 || input.months < 1 || input.months > 120) return 'INVALID';

    const portion = Math.floor((balance / input.months) * 100) / 100;
    if (portion <= 0) return 'INVALID';

    const baseDate = new Date(`${input.first_due}T00:00:00.000Z`);
    const createdAt = new Date().toISOString();
    const created: InstallmentRecord[] = [];

    for (let i = 1; i <= input.months; i++) {
      const dueDate = new Date(baseDate);
      dueDate.setUTCMonth(dueDate.getUTCMonth() + (i - 1));
      const amount =
        i === input.months
          ? Number((balance - portion * (input.months - 1)).toFixed(2))
          : portion;
      const row: InstallmentRecord = {
        booking_id: booking.id,
        seq: i,
        due: dueDate.toISOString().slice(0, 10),
        amount,
        token_credit: i === 1 ? credit : 0,
        created_by: actor.id,
        created_at: createdAt,
      };
      this.db.installments.push(row);
      created.push(row);
    }

    return created;
  }

  async recordPayment(
    actor: AuthSessionUser,
    input: { booking_id: string; seq: number; amount: number; reference: string },
  ): Promise<ReceiptRecord | 'NOT_FOUND' | 'DUPLICATE_REFERENCE' | 'OVERPAYMENT'> {
    const inst = this.db.installments.find(
      (i) => i.booking_id === input.booking_id && i.seq === input.seq,
    );
    if (!inst) return 'NOT_FOUND';

    const normRef = input.reference.trim().toLowerCase();
    if (this.db.receipts.some((r) => r.reference.trim().toLowerCase() === normRef)) {
      return 'DUPLICATE_REFERENCE';
    }

    const paidSoFar = this.db.receipts
      .filter((r) => r.booking_id === input.booking_id && r.seq === input.seq)
      .reduce((sum, r) => sum + r.amount, 0);
    const remaining = Number((inst.amount - paidSoFar).toFixed(2));
    if (input.amount <= 0 || input.amount > remaining) return 'OVERPAYMENT';

    const receipt: ReceiptRecord = {
      id: randomUUID(),
      booking_id: input.booking_id,
      seq: input.seq,
      amount: Number(input.amount.toFixed(2)),
      reference: input.reference.trim(),
      recorded_by: actor.id,
      recorded_at: new Date().toISOString(),
    };
    this.db.receipts.push(receipt);
    return receipt;
  }
}
