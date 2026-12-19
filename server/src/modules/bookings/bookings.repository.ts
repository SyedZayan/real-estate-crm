import type { BookingRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';

export interface BookingTotal {
  currency: string;
  count: number;
  reserved: number;
  tokens: number;
}

export interface BookingsRepository {
  list(user: AuthSessionUser, page: number, pageSize: number): Promise<{ items: BookingRecord[]; total: number }>;
  totals(user: AuthSessionUser): Promise<BookingTotal[]>;
  bookUnit(
    actor: AuthSessionUser,
    input: {
      lead_id: string;
      unit_id: string;
      booking_amount: number;
      notes?: string | null;
    },
  ): Promise<BookingRecord | 'UNIT_NOT_FOUND' | 'LEAD_NOT_FOUND' | 'ALREADY_BOOKED' | 'FORBIDDEN'>;
}
