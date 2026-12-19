import { randomUUID } from 'node:crypto';
import type { BookingRecord, MemoryDatabase } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { BookingsRepository, BookingTotal } from './bookings.repository.js';

export class InMemoryBookingsRepository implements BookingsRepository {
  constructor(private readonly db: MemoryDatabase) {}

  private visibleBookings(user: AuthSessionUser): BookingRecord[] {
    const all = Array.from(this.db.bookings.values());
    if (user.role === 'admin') return all;
    return all.filter((b) => b.booked_by === user.id);
  }

  async list(
    user: AuthSessionUser,
    page: number,
    pageSize: number,
  ): Promise<{ items: BookingRecord[]; total: number }> {
    const sorted = this.visibleBookings(user).sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    const start = (page - 1) * pageSize;
    return {
      items: sorted.slice(start, start + pageSize),
      total: sorted.length,
    };
  }

  async totals(user: AuthSessionUser): Promise<BookingTotal[]> {
    const grouped = new Map<string, BookingTotal>();
    for (const b of this.visibleBookings(user)) {
      if (b.status !== 'Confirmed') continue;
      const cur = grouped.get(b.currency) ?? {
        currency: b.currency,
        count: 0,
        reserved: 0,
        tokens: 0,
      };
      cur.count += 1;
      cur.reserved += b.reserved_price;
      cur.tokens += b.booking_amount;
      grouped.set(b.currency, cur);
    }
    return Array.from(grouped.values());
  }

  async bookUnit(
    actor: AuthSessionUser,
    input: {
      lead_id: string;
      unit_id: string;
      booking_amount: number;
      notes?: string | null;
    },
  ): Promise<BookingRecord | 'UNIT_NOT_FOUND' | 'LEAD_NOT_FOUND' | 'ALREADY_BOOKED' | 'FORBIDDEN'> {
    const unit = this.db.units.get(input.unit_id);
    if (!unit) return 'UNIT_NOT_FOUND';
    const lead = this.db.leads.get(input.lead_id);
    if (!lead || lead.archived_at !== null) return 'LEAD_NOT_FOUND';

    if (actor.role === 'sales_rep') {
      if (unit.assigned_to !== actor.id || lead.assigned_to !== actor.id) {
        return 'FORBIDDEN';
      }
    }

    if (unit.status !== 'Available') return 'ALREADY_BOOKED';
    const existingConfirmed = Array.from(this.db.bookings.values()).some(
      (b) => b.unit_id === unit.id && b.status === 'Confirmed',
    );
    if (existingConfirmed) return 'ALREADY_BOOKED';

    const now = new Date().toISOString();
    const loc = this.db.unitLocations.get(unit.id);
    const currency = loc?.currency ?? lead.budget_currency ?? 'PKR';

    unit.status = 'Booked';
    unit.updated_at = now;
    lead.stage = 'Booked';
    lead.updated_at = now;

    const booking: BookingRecord = {
      id: randomUUID(),
      lead_id: lead.id,
      unit_id: unit.id,
      booked_by: actor.id,
      booking_date: now,
      booking_amount: input.booking_amount,
      reserved_price: unit.price,
      currency,
      status: 'Confirmed',
      agent_name: actor.full_name,
      notes: input.notes ?? null,
      created_at: now,
      updated_at: now,
    };
    this.db.bookings.set(booking.id, booking);

    this.db.leadNotes.set(randomUUID(), {
      id: randomUUID(),
      lead_id: lead.id,
      author_id: actor.id,
      note: `Booked unit ${unit.unit_number} (${currency} ${unit.price.toLocaleString()})`,
      task_type: 'Booking',
      follow_up_date: null,
      is_completed: true,
      completed_at: now,
      completed_by: actor.id,
      created_at: now,
    });

    return booking;
  }
}
