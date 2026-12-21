import { useState } from 'react';
import { toast } from 'sonner';
import { FileDown } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { field, local, useRows } from '@/components/operations/queries';
import { createClient } from '@/lib/api/database';
import { money, remaining, type Account, type Bill, type Entry } from './finance';
import Plan from './Plan';

type Action =
  | 'Account'
  | 'Create plan'
  | 'Record payment'
  | 'Refund'
  | 'Cancel booking'
  | 'Set commission'
  | 'Approve commission'
  | 'Record payout';
export default function Ledger({
  account: a,
  director,
  close,
}: {
  account: Account;
  director: boolean;
  close: (changed?: boolean) => void;
}) {
  const cancelled = a.status === 'Cancelled';
  const [action, setAction] = useState<Action>('Account'),
    [bill, pick] = useState<Bill>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [rate, setRate] = useState('');
  const rows = useRows<Bill>(a.id, (db) =>
    db.from('finance_ledger').select().eq('booking_id', a.id).order('seq').limit(120),
  );
  const today = local(new Date()).slice(0, 10);
  const fmt = (n: number) => money(a, n);
  const balance = a.reserved_price - a.collected;
  const cancel = action === 'Cancel booking',
    refund = action === 'Refund',
    payment = action === 'Record payment';
  const commission: Action =
    a.commission_status === 'Approved'
      ? 'Record payout'
      : a.commission_status === 'Pending'
        ? 'Approve commission'
        : 'Set commission';
  function go(next: Action, b?: Bill) {
    setError('');
    setAction(next);
    pick(b);
  }
  async function pdf(b?: Bill, r?: Entry) {
    if (!rows || busy) return;
    setBusy(true);
    try {
      await (await import('./documents')).download(a, rows, b, r);
    } catch {
      toast.error('Unable to prepare PDF. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  async function save(name: string, values: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await createClient().rpc(name, { target: a.id, ...values });
    setBusy(false);
    if (result.error) {
      setError(
        result.error.code === '23505'
          ? 'Reference or record already exists. Refresh and check the entry.'
          : result.error.message,
      );
      return;
    }
    toast.success('Account updated');
    close(true);
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget),
      ref = String(data.get('ref') || '').trim();
    if (payment)
      return save('record_payment', { item: bill!.seq, paid: data.get('amount'), receipt: ref });
    if (refund || cancel)
      return save('refund_payment', {
        item: bill?.seq ?? null,
        refund: cancel ? a.collected : data.get('amount'),
        ref,
        why: data.get('why'),
        cancel_booking: cancel,
      });
    return save('change_commission', {
      step:
        action === 'Set commission'
          ? 'request'
          : action === 'Approve commission'
            ? 'approve'
            : 'pay',
      percent_rate: rate || null,
      ref: ref || null,
    });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogTitle>
          {action === 'Account' ? (cancelled ? 'Cancelled booking' : 'Payment account') : action}
        </DialogTitle>
        <DialogDescription>
          {a.person} · {a.listing} · {fmt(a.reserved_price)} {a.estimated ? '(estimated)' : ''}
        </DialogDescription>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {rows === null ? (
          <p role="alert">Unable to load the account. Reopen to retry.</p>
        ) : !rows ? (
          'Loading account…'
        ) : action === 'Account' ? (
          <>
            <div className="grid gap-2 rounded-xl bg-muted p-4 sm:grid-cols-3">
              {[
                ['Booking credit', fmt(a.credit)],
                ...(cancelled
                  ? [
                      ['Refunded at closure', fmt(a.refunded ?? 0)],
                      ['Reference', a.reference],
                    ]
                  : [
                      ['Received', fmt(a.collected)],
                      ['Outstanding', fmt(balance)],
                    ]),
              ].map(([k, v]) => (
                <div key={k}>
                  <div className="text-xs text-muted-foreground">{k}</div>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            {cancelled && (
              <p>
                {a.reason} · {a.recorded_at && new Date(a.recorded_at).toLocaleString()}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => pdf()}>
                <FileDown />
                Statement PDF
              </Button>
              {a.credit > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    pdf(undefined, {
                      amount: a.credit,
                      reference: a.id,
                      recorded_at: a.booking_date,
                      reason: null,
                    })
                  }
                >
                  Token receipt
                </Button>
              )}
              {!cancelled && director && !a.planned && balance > 0 && (
                <Button size="sm" onClick={() => go('Create plan')}>
                  Create plan
                </Button>
              )}
            </div>
            {!cancelled && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
                <div>
                  <strong>Commission · {a.agent_name || 'Unknown agent'}</strong>
                  <p className="text-xs text-muted-foreground">
                    {a.commission_status
                      ? a.rate +
                        '% · ' +
                        fmt(a.commission_amount!) +
                        ' · ' +
                        a.commission_status +
                        (a.payout_ref
                          ? ' · ' + a.payout_ref + ' · ' + new Date(a.paid_at!).toLocaleDateString()
                          : '')
                      : 'No rate assigned'}
                  </p>
                </div>
                {director && a.booked_by && !a.estimated && a.commission_status !== 'Paid' && (
                  <Button size="sm" variant="outline" onClick={() => go(commission)}>
                    {commission}
                  </Button>
                )}
              </div>
            )}
            {rows.map((b) => {
              const left = remaining(b);
              return (
                <section key={b.seq} className="space-y-3 rounded-xl border p-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>
                      {b.down_payment ? 'Down payment' : '#' + b.seq} · {b.due}
                    </strong>
                    <span>{fmt(b.amount)}</span>
                  </div>
                  {b.receipts.map((r, i) => (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
                    >
                      <span>
                        {new Date(r.recorded_at).toLocaleDateString()} · {r.reference} ·{' '}
                        {fmt(r.amount)} {r.reason && ' · ' + r.reason}
                      </span>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => pdf(b, r)}>
                        {r.amount < 0 ? 'Refund PDF' : 'Receipt PDF'}
                      </Button>
                    </div>
                  ))}
                  {!cancelled && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          'mr-auto text-xs font-semibold ' +
                          (left && b.due < today ? 'text-destructive' : 'text-primary')
                        }
                      >
                        {left
                          ? (b.due < today ? 'Overdue' : 'Remaining') + ' · ' + fmt(left)
                          : 'Paid'}
                      </span>
                      <Button variant="outline" disabled={busy} size="sm" onClick={() => pdf(b)}>
                        Invoice PDF
                      </Button>
                      {director && b.paid > 0 && (
                        <Button variant="outline" size="sm" onClick={() => go('Refund', b)}>
                          Refund
                        </Button>
                      )}
                      {director && left > 0 && (
                        <Button size="sm" onClick={() => go('Record payment', b)}>
                          Record payment
                        </Button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
            {director &&
              !cancelled &&
              (a.commission_status === 'Paid' ? (
                <p className="text-xs text-muted-foreground">
                  Cancellation locked after commission payout.
                </p>
              ) : (
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => go('Cancel booking')}
                >
                  Cancel booking
                </Button>
              ))}
          </>
        ) : action === 'Create plan' ? (
          <Plan
            a={a}
            busy={busy}
            save={(rows, down) =>
              save('custom_plan', { schedule: JSON.stringify(rows), down_first: down })
            }
          />
        ) : (
          <form className="grid gap-4" onSubmit={submit}>
            {bill && (
              <label>
                Installment #{bill.seq} · {refund ? 'Refund up to' : 'Outstanding'}{' '}
                {fmt(refund ? bill.paid : remaining(bill))}
                <input
                  className={field}
                  type="number"
                  min="0.01"
                  max={refund ? bill.paid : remaining(bill)}
                  step="0.01"
                  required
                  name="amount"
                  placeholder="Amount"
                />
              </label>
            )}
            {cancel && (
              <p className="rounded-xl bg-destructive/10 p-4 text-destructive">
                Record a full refund of {fmt(a.collected)}, release this unit and void any unpaid
                commission. This permanently closes the booking.
              </p>
            )}
            {action === 'Set commission' ? (
              <label>
                Percentage of reserved price for {a.agent_name}
                <input
                  className={field}
                  type="number"
                  min="0.001"
                  max="100"
                  step="0.001"
                  required
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
                {rate && <strong>{fmt((a.reserved_price * Number(rate)) / 100)}</strong>}
              </label>
            ) : (
              !bill &&
              !cancel && (
                <p>
                  {a.agent_name} · {a.rate}% · {fmt(a.commission_amount!)}
                </p>
              )
            )}
            {(payment || refund || cancel || action === 'Record payout') && (
              <label>
                Unique transaction reference
                <input className={field} name="ref" required maxLength={80} pattern=".*\S.*" />
              </label>
            )}
            {(refund || cancel) && (
              <label>
                Reason
                <textarea className={field} required name="why" maxLength={300} />
              </label>
            )}
            <label className="flex items-start gap-2">
              <input type="checkbox" required />{' '}
              {action === 'Set commission' || action === 'Approve commission'
                ? 'I verified the agent, rate and amount.'
                : 'I verified the external transaction. This records it without transferring money.'}
            </label>
            <Button
              type="submit"
              disabled={busy}
              variant={cancel || refund ? 'destructive' : 'default'}
            >
              {payment ? 'Confirm receipt' : 'Confirm · ' + action}
            </Button>
          </form>
        )}
        {action !== 'Account' && (
          <Button type="button" disabled={busy} variant="outline" onClick={() => go('Account')}>
            Back to account
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
