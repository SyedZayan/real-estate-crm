import { useState } from 'react';
import { field, local } from '@/components/operations/queries';
import { Button } from '@/components/ui/button';
import { money, monthly, cents, type Account, type Row } from './finance';

export default function Plan({
  a,
  busy,
  save,
}: {
  a: Account;
  busy: boolean;
  save: (data: Row[], down: boolean) => void;
}) {
  const balance = cents(a.reserved_price) - cents(a.credit);
  const today = local(new Date()).slice(0, 10);
  const [first, setFirst] = useState(today),
    [count, setCount] = useState('12');
  const [custom, setCustom] = useState<Row[]>(),
    [down, setDown] = useState(false);
  const rows = custom ?? monthly(first, Number(count), balance);
  const delta = balance - rows.reduce((n, r) => n + cents(Number(r.amount)), 0);
  function change(i: number, key: keyof Row, value: string) {
    setCustom(rows.map((r, j) => (i === j ? { ...r, [key]: value } : r)));
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!delta && rows.length) save(rows, down);
      }}
    >
      <div className="rounded-xl bg-muted p-3">
        Booking credit · {money(a, a.credit)}
        <p className="font-semibold">To schedule · {money(a, balance / 100)}</p>
      </div>
      {!custom ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Monthly installments
            <input
              className={field}
              type="number"
              required
              min={1}
              max={120}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </label>
          <label>
            First due date
            <input
              className={field}
              type="date"
              required
              value={first}
              onChange={(e) => setFirst(e.target.value)}
            />
          </label>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{custom ? 'Custom schedule' : 'Monthly preview'}</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!rows.length && !custom}
          onClick={() => setCustom(custom ? undefined : rows)}
        >
          {custom ? 'Reset to monthly' : 'Customize dates & amounts'}
        </Button>
      </div>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={down} onChange={(e) => setDown(e.target.checked)} />
        Treat the first payment as a down payment in addition to the booking token
      </label>
      <div className="max-h-[34dvh] divide-y overflow-y-auto rounded-xl border px-3">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="text-xs text-muted-foreground">
              {down && !i ? 'Down payment' : '#' + (i + 1)}
            </span>
            {custom ? (
              <>
                <input
                  className={field + ' flex-auto sm:max-w-44'}
                  aria-label={'Due date ' + (i + 1)}
                  type="date"
                  required
                  min={rows[i - 1]?.due}
                  value={r.due}
                  onChange={(e) => change(i, 'due', e.target.value)}
                />
                <input
                  aria-label={'Amount ' + (i + 1)}
                  className={field + ' sm:max-w-40'}
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={r.amount}
                  onChange={(e) => change(i, 'amount', e.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={rows.length === 1}
                  onClick={() => setCustom(rows.filter((_, j) => i !== j))}
                >
                  Remove
                </Button>
              </>
            ) : (
              <>
                <span>{r.due}</span>
                <strong>{money(a, Number(r.amount))}</strong>
              </>
            )}
          </div>
        ))}
      </div>
      {custom && (
        <Button
          type="button"
          variant="outline"
          disabled={rows.length >= 120}
          onClick={() =>
            setCustom([
              ...rows,
              { due: rows.at(-1)?.due || today, amount: delta > 0 ? (delta / 100).toFixed(2) : '' },
            ])
          }
        >
          Add installment
        </Button>
      )}
      {delta !== 0 && (
        <p className="text-destructive" role="alert">
          {delta > 0 ? 'Unallocated' : 'Over budget'} · {money(a, Math.abs(delta) / 100)}
        </p>
      )}
      <label className="flex items-start gap-2">
        <input type="checkbox" required />I verified the amounts and dates. The saved schedule is
        final.
      </label>
      <Button type="submit" disabled={busy || !rows.length || delta !== 0}>
        Create plan
      </Button>
    </form>
  );
}
