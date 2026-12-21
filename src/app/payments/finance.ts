export type Account = {
  id: string;
  person: string;
  listing: string;
  currency: string;
  reserved_price: number;
  booking_amount: number;
  estimated: boolean;
  next_due: string | null;
  planned: number;
  collected: number;
  booking_date: string;
  credit: number;
  status: 'Confirmed' | 'Cancelled';
  booked_by: string | null;
  agent_name: string | null;
  rate: number | null;
  commission_status: 'Pending' | 'Approved' | 'Paid' | null;
  commission_amount: number | null;
  payout_ref: string | null;
  paid_at: string | null;
  refunded?: number;
  reference?: string;
  reason?: string;
  recorded_at?: string;
};
export type Entry = {
  amount: number;
  reference: string;
  recorded_at: string;
  reason: string | null;
};
export type Bill = {
  seq: number;
  due: string;
  amount: number;
  paid: number;
  down_payment: boolean;
  receipts: Entry[];
};
export const money = (a: { currency: string }, n: number) =>
  a.currency +
  ' ' +
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const cents = (n: number) => Math.round(n * 100);
export const remaining = (b: Bill) => (cents(b.amount) - cents(b.paid)) / 100;
export type Row = { due: string; amount: string };

export function monthly(first: string, count: number, total: number) {
  if (!first || !Number.isInteger(count) || count < 1 || count > 120 || total < count) return [];
  const start = new Date(first + 'T00:00:00Z');
  if (!Number.isFinite(start.getTime())) return [];
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => {
    const month = start.getUTCMonth() + i;
    const last = new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate();
    const due = new Date(
      Date.UTC(start.getUTCFullYear(), month, Math.min(start.getUTCDate(), last)),
    )
      .toISOString()
      .slice(0, 10);
    return { due, amount: ((i === count - 1 ? total - base * i : base) / 100).toFixed(2) };
  });
}
