import type { InstallmentRecord, ReceiptRecord } from '../../shared/memory-db.js';
import type { AuthSessionUser } from '../../shared/types.js';

export interface PaymentAccountSummary {
  id: string;
  booking_date: string;
  currency: string;
  reserved_price: number;
  booking_amount: number;
  person: string;
  listing: string;
  next_due: string | null;
  planned: number;
  collected: number;
}

export interface PaymentsRepository {
  isDirector(userId: string): Promise<boolean>;
  listAccounts(): Promise<PaymentAccountSummary[]>;
  getAccountDetails(bookingId: string): Promise<{
    installments: InstallmentRecord[];
    receipts: ReceiptRecord[];
  } | null>;
  planPayments(
    actor: AuthSessionUser,
    input: { booking_id: string; months: number; first_due: string; credit_token: boolean },
  ): Promise<InstallmentRecord[] | 'NOT_FOUND' | 'ALREADY_PLANNED' | 'INVALID'>;
  recordPayment(
    actor: AuthSessionUser,
    input: { booking_id: string; seq: number; amount: number; reference: string },
  ): Promise<ReceiptRecord | 'NOT_FOUND' | 'DUPLICATE_REFERENCE' | 'OVERPAYMENT'>;
}
