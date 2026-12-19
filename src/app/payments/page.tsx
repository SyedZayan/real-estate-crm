'use client';
import { useState } from 'react';
import { Wallet, ChevronLeft, ChevronRight } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { field, panel, local, useRows, searchText } from '@/components/operations/queries';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { toast } from 'sonner';

type Account = {
  id: string;
  person: string;
  listing: string;
  currency: string;
  reserved_price: number;
  booking_amount: number;
  estimated: boolean;
  next_due: string | null;
  planned: number;
  collected: number | null;
  booking_date: string;
};
type Bill = {
  seq: number;
  due: string;
  amount: number;
  token_credit: number;
  receipts: { amount: number; reference: string; recorded_at: string }[];
};
const money = (a: Account, n: number) =>
  a.currency +
  ' ' +
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (n: number) => Math.round(n * 100);
const remaining = (b: Bill) =>
  (cents(b.amount) - b.receipts.reduce((sum, r) => sum + cents(r.amount), 0)) / 100;
function Ledger({
  account: a,
  director,
  close,
}: {
  account: Account;
  director: boolean;
  close: (changed?: boolean) => void;
}) {
  const [item, choose] = useState<Bill>(),
    [busy, setBusy] = useState(false),
    [credit, setCredit] = useState(false),
    [months, setMonths] = useState('12');
  const rows = useRows<Bill>(a.id, (db) =>
    db
      .from('installments')
      .select('seq,due,amount,token_credit,receipts(amount,reference,recorded_at)')
      .eq('booking_id', a.id)
      .order('seq')
      .limit(120),
  );
  const today = local(new Date()).slice(0, 10);
  const balance = cents(a.reserved_price) - (credit ? cents(a.booking_amount) : 0);
  const portion = Math.floor(balance / Number(months));
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (!data.get('confirm')) return;
    setBusy(true);
    try {
      if (isNodeApiMode()) {
        if (item) {
          await nodeApi.operations.recordPayment(a.id, {
            seq: item.seq,
            amount: Number(data.get('amount')),
            reference: String(data.get('reference')),
          });
        } else {
          await nodeApi.operations.planPayments(a.id, {
            months: Number(months),
            first_due: String(data.get('due')),
            credit_token: credit,
          });
        }
        toast.success(item ? 'Payment recorded' : 'Installment plan created');
        close(true);
        return;
      }
      const db = createClient()!;
      const { error } = item
        ? await db.rpc('record_payment', {
            target: a.id,
            item: item.seq,
            paid: String(data.get('amount')),
            receipt: data.get('reference'),
          })
        : await db.rpc('plan_payments', {
            target: a.id,
            months: Number(months),
            first_due: data.get('due'),
            credit_token: credit,
          });
      if (error) {
        toast.error(
          error.code === '23505'
            ? item
              ? 'Receipt reference already used.'
              : 'Plan already exists. Refresh bookings.'
            : error.message.includes('balance')
              ? 'Check the remaining balance.'
              : 'Save failed. Check your access and booking status.',
        );
        return;
      }
      toast.success(item ? 'Payment recorded' : 'Installment plan created');
      close(true);
    } catch {
      toast.error('Connection lost. Refresh before retrying.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>
          {item
            ? 'Record payment'
            : a.planned
              ? 'Installment history'
              : 'Set up monthly installments'}
        </DialogTitle>
        <DialogDescription>
          {a.person} · {a.listing} · {money(a, a.reserved_price)}
          {a.estimated ? ' (estimated historical price)' : ''}
        </DialogDescription>
        {a.planned > 0 && !item ? (
          <div className="space-y-3 text-sm">
            {rows === null ? (
              'Unable to load schedule'
            ) : !rows ? (
              'Loading schedule…'
            ) : (
              <>
                <div className="rounded-xl bg-muted p-3">
                  Booking credit · {money(a, rows[0]?.token_credit ?? 0)}
                  <br />
                  Outstanding · {money(a, a.reserved_price - (a.collected ?? 0))}
                </div>
                {rows.map((b) => {
                  const left = remaining(b);
                  return (
                    <section className="rounded-xl border p-3 space-y-2" key={b.seq}>
                      <div className="flex flex-wrap justify-between gap-2">
                        <strong>
                          #{b.seq} · {b.due}
                        </strong>
                        <span
                          className={
                            left && b.due < today ? 'text-destructive' : 'text-muted-foreground'
                          }
                        >
                          {!left
                            ? 'Paid'
                            : b.due < today
                              ? 'Overdue'
                              : left < b.amount
                                ? 'Part paid'
                                : 'Due'}{' '}
                          · {money(a, b.amount)}
                        </span>
                      </div>
                      {b.receipts.map((r) => (
                        <p key={r.reference} className="break-words text-xs text-muted-foreground">
                          {new Date(r.recorded_at).toLocaleString()} · {r.reference} ·{' '}
                          {money(a, r.amount)}
                        </p>
                      ))}
                      {left > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          Remaining · {money(a, left)}
                          {director && (
                            <Button size="sm" variant="outline" onClick={() => choose(b)}>
                              Record payment
                            </Button>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </>
            )}
          </div>
        ) : director ? (
          <form className="grid min-w-0 gap-4 text-sm" onSubmit={submit}>
            {item ? (
              <>
                <p>
                  Installment #{item.seq} · {money(a, remaining(item))} outstanding
                </p>
                <label>
                  Amount received ({a.currency})
                  <Input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    max={remaining(item)}
                    name="amount"
                    defaultValue={remaining(item)}
                  />
                </label>
                <label>
                  Unique receipt reference
                  <Input
                    required
                    maxLength={80}
                    name="reference"
                    placeholder="Bank or receipt number"
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  Number of months
                  <Input
                    required
                    type="number"
                    min={1}
                    max={120}
                    value={months}
                    onChange={(e) => setMonths(e.target.value)}
                  />
                </label>
                <label>
                  First due date
                  <input className={field} type="date" required name="due" defaultValue={today} />
                </label>
                <label className="flex gap-2 items-start">
                  <input
                    className="mt-1"
                    type="checkbox"
                    checked={credit}
                    onChange={(e) => setCredit(e.target.checked)}
                  />
                  Apply confirmed booking payment of {money(a, a.booking_amount)} as credit
                </label>
                <div className="rounded-xl bg-muted p-4">
                  {balance <= 0 ? (
                    'No positive balance to schedule.'
                  ) : Number(months) >= 1 &&
                    Number(months) <= 120 &&
                    Number.isInteger(Number(months)) &&
                    portion > 0 ? (
                    <>
                      <strong>{money(a, balance / 100)} to collect</strong>
                      <p>
                        {months} monthly payments of {money(a, portion / 100)} · Final payment{' '}
                        {money(a, (balance - portion * (Number(months) - 1)) / 100)}
                      </p>
                    </>
                  ) : (
                    'Enter a valid installment count.'
                  )}
                </div>
              </>
            )}
            <label className="flex gap-2 items-start">
              <input type="checkbox" className="mt-1" required name="confirm" />I verified{' '}
              {item ? 'the receipt and amount' : 'the price, dates and booking credit'}. This entry
              cannot be edited here.
            </label>
            <div className="flex gap-2 justify-end">
              {item && (
                <Button
                  variant="outline"
                  type="button"
                  disabled={busy}
                  onClick={() => choose(undefined)}
                >
                  Back
                </Button>
              )}
              <Button type="submit" disabled={busy || (!item && !(balance > 0 && portion > 0))}>
                {busy ? 'Saving…' : item ? 'Confirm receipt' : 'Create plan'}
              </Button>
            </div>
          </form>
        ) : (
          <p>A director can set up this plan.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function Payments() {
  const [page, setPage] = useState(0),
    [filter, setFilter] = useState('All bookings'),
    [term, setTerm] = useState(''),
    [account, open] = useState<Account>(),
    [revision, refresh] = useState(0);
  const today = local(new Date()).slice(0, 10),
    q = searchText(term);
  const roles = useRows<boolean>('director', async (db) => {
    const { data, error } = await db.rpc('team_director');
    return { data: [data === true], error };
  });
  const rows = useRows<Account>(
    [revision, filter, q, page, today].join('/'),
    (db) => {
      const query = db.from('payment_accounts').select('*');
      if (q) query.or('person.ilike.*' + q + '*,listing.ilike.*' + q + '*');
      if (filter === 'Overdue') query.lt('next_due', today);
      if (filter === 'Upcoming') query.gte('next_due', today);
      if (filter === 'No plan') query.eq('planned', 0);
      if (filter === 'Paid') query.gt('planned', 0).is('next_due', null);
      return query
        .order('next_due', { nullsFirst: false })
        .order('booking_date', { ascending: false })
        .order('id')
        .range(page * 12, page * 12 + 12);
    },
    200,
  );
  return (
    <DashboardShell
      title="Payments"
      subtitle="Track confirmed bookings, monthly installments and receipts."
    >
      <div className="flex gap-3 mb-5 flex-wrap">
        <Input
          className="max-w-sm"
          aria-label="Search bookings"
          placeholder="Search client or listing"
          value={term}
          onChange={(e) => {
            setPage(0);
            setTerm(e.target.value);
          }}
        />
        <select
          className={field + ' sm:max-w-48'}
          aria-label="Status"
          value={filter}
          onChange={(e) => {
            setPage(0);
            setFilter(e.target.value);
          }}
        >
          {['All bookings', 'Overdue', 'Upcoming', 'No plan', 'Paid'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {roles === null && (
        <p role="alert">Director permissions unavailable. Viewing records only.</p>
      )}
      {rows === null ? (
        <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
          Bookings unavailable · Retry
        </Button>
      ) : !rows ? (
        'Loading payments…'
      ) : !rows.length ? (
        <div className={panel}>No confirmed bookings match this view.</div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {rows.slice(0, 12).map((a) => (
            <section className={panel + ' flex flex-col gap-4 text-sm'} key={a.id}>
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0 break-words">
                  <h2 className="font-semibold text-base">{a.person}</h2>
                  <p className="text-muted-foreground">
                    {a.listing} · {new Date(a.booking_date).toLocaleDateString()}
                  </p>
                </div>
                <span
                  className={
                    'shrink-0 rounded-full px-3 py-1 text-xs ' +
                    (a.next_due && a.next_due < today
                      ? 'bg-destructive/10 text-destructive'
                      : 'bg-primary/10')
                  }
                >
                  {!a.planned
                    ? 'No plan'
                    : !a.next_due
                      ? 'Paid'
                      : a.next_due < today
                        ? 'Overdue'
                        : 'Active'}
                </span>
              </div>
              <div className="space-y-2 mt-auto">
                <p className="text-muted-foreground">
                  {a.estimated ? 'Estimated price' : 'Reserved price'}
                </p>
                <strong className="text-xl">{money(a, a.reserved_price)}</strong>
                {a.planned > 0 ? (
                  <>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{ width: ((a.collected ?? 0) * 100) / a.reserved_price + '%' }}
                      />
                    </div>
                    <p>Received · {money(a, a.collected ?? 0)}</p>
                    <p>Balance · {money(a, a.reserved_price - (a.collected ?? 0))}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.next_due ? 'Next due · ' + a.next_due : 'All installments settled'}
                    </p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    Booking token · {money(a, a.booking_amount)}
                  </p>
                )}
              </div>
              <Button
                variant="outline"
                disabled={!a.planned && !roles?.[0]}
                onClick={() => open(a)}
              >
                <Wallet />
                {a.planned ? 'View installments' : roles?.[0] ? 'Create plan' : 'Awaiting director'}
              </Button>
            </section>
          ))}
        </div>
      )}
      <div className="flex gap-2 justify-end mt-5">
        {page > 0 && (
          <Button variant="outline" onClick={() => setPage(page - 1)}>
            <ChevronLeft />
            Previous
          </Button>
        )}
        {rows && rows.length > 12 && (
          <Button variant="outline" onClick={() => setPage(page + 1)}>
            Next
            <ChevronRight />
          </Button>
        )}
      </div>
      {account && (
        <Ledger
          account={account}
          director={!!roles?.[0]}
          close={(changed) => {
            open(undefined);
            if (changed) refresh((n) => n + 1);
          }}
        />
      )}
    </DashboardShell>
  );
}
