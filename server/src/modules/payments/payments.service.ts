import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { AuthSessionUser } from '../../shared/types.js';
import type { PaymentsRepository } from './payments.repository.js';

export class PaymentsService {
  constructor(private readonly repo: PaymentsRepository) {}

  private async assertDirector(userId: string) {
    if (!(await this.repo.isDirector(userId))) {
      throw new ForbiddenError('Director access required.');
    }
  }

  async listAccounts() {
    return this.repo.listAccounts();
  }

  async getAccountDetails(bookingId: string) {
    const details = await this.repo.getAccountDetails(bookingId);
    if (!details) throw new NotFoundError('Booking account not found.');
    return details;
  }

  async planPayments(
    actor: AuthSessionUser,
    input: { booking_id: string; months: number; first_due: string; credit_token: boolean },
  ) {
    await this.assertDirector(actor.id);
    const result = await this.repo.planPayments(actor, input);
    if (result === 'NOT_FOUND') throw new NotFoundError('Confirmed booking not found.');
    if (result === 'ALREADY_PLANNED') {
      throw new ConflictError('An installment plan already exists for this booking.');
    }
    if (result === 'INVALID') {
      throw new BadRequestError('Invalid installment count or token credit amount.');
    }
    return result;
  }

  async recordPayment(
    actor: AuthSessionUser,
    input: { booking_id: string; seq: number; amount: number; reference: string },
  ) {
    await this.assertDirector(actor.id);
    const result = await this.repo.recordPayment(actor, input);
    if (result === 'NOT_FOUND') throw new NotFoundError('Installment not found.');
    if (result === 'DUPLICATE_REFERENCE') {
      throw new ConflictError('A receipt with this reference number already exists.');
    }
    if (result === 'OVERPAYMENT') {
      throw new BadRequestError('Check payment amount against the remaining balance.');
    }
    return result;
  }
}
