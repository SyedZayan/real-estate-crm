import type { Booking, BookingTotal } from './types/crm';

export const bookingPageSize = 25;

export function money(amount: number, currency = 'USD') {
  return currency + ' ' + Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

// Local demo only. Live totals are computed using numeric columns in PostgreSQL.
export function demoTotals(rows: Booking[]) {
  const groups = new Map<string, BookingTotal>();
  for (const row of rows) {
    if (row.status !== 'Confirmed') continue;
    const currency = row.currency ?? row.unit?.unit_locations?.currency ?? 'USD';
    const total = groups.get(currency) ?? {
      currency,
      count: 0,
      reserved: 0,
      tokens: 0,
      estimated: false,
    };
    total.count++;
    total.tokens += Number(row.booking_amount);
    total.reserved += Number(row.reserved_price ?? row.unit?.price ?? 0);
    total.estimated ||= row.reserved_price == null;
    groups.set(currency, total);
  }
  return [...groups.values()];
}
