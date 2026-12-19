import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { BookingsRepository } from './bookings.repository.js';

export class BookingsService {
  constructor(private readonly repo: BookingsRepository) {}

  async list(user: AuthSessionUser, page: number, pageSize: number) {
    return this.repo.list(user, page, pageSize);
  }

  async totals(user: AuthSessionUser) {
    return this.repo.totals(user);
  }

  async bookUnit(
    actor: AuthSessionUser,
    input: { lead_id: string; unit_id: string; booking_amount: number; notes?: string | null },
  ) {
    const result = await this.repo.bookUnit(actor, input);
    if (result === 'UNIT_NOT_FOUND') throw new NotFoundError('Unit not found.');
    if (result === 'LEAD_NOT_FOUND') throw new NotFoundError('Lead not found.');
    if (result === 'FORBIDDEN') throw new ForbiddenError('You are not authorized to book this unit for this lead.');
    if (result === 'ALREADY_BOOKED') throw new ConflictError('This unit is already booked.');
    return result;
  }
}
