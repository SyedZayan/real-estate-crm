import { useState } from 'react';
import { toast } from 'sonner';
import { Target, Trophy, Wallet } from 'lucide-react';
import { local, field, panel, useRows } from '@/components/operations/queries';
import { createClient } from '@/lib/api/database';
import { Button } from '@/components/ui/button';
import { money } from './finance';

type Agent = {
  agent: string;
  name: string;
  volume: number;
  deals: number;
  earned: number;
  paid_out: number;
  goal: number | null;
  leads_count: number;
  converted: number;
  response_minutes: number | null;
  team_goal: number | null;
};
type Period = { currency: string; period: string; amount: number; items: number };
function Progress({ value, goal }: { value: number; goal: number | null }) {
  if (!goal) return <p className="text-xs text-muted-foreground">No target set</p>;
  return (
    <div className="space-y-1">
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full bg-primary"
          style={{ width: Math.min(100, (value / goal) * 100) + '%' }}
        />
      </div>
      <div className="text-xs text-muted-foreground">
        {((value / goal) * 100).toFixed(1)}% of{' '}
        {goal.toLocaleString('en-US', { maximumFractionDigits: 2 })}
      </div>
    </div>
  );
}
function Forecast() {
  const periods = useRows<Period>('cash', (db) =>
    db.from('finance_forecast').select().order('currency').order('period').limit(1000),
  );
  if (!periods) return <p>{periods === null ? 'Forecast unavailable' : 'Loading forecast…'}</p>;
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Scheduled collections</h2>
      <p className="text-sm text-muted-foreground">
        Remaining installments by due month, after receipts and refunds. Bookings without a plan are
        excluded.
      </p>
      {!periods.length && <p>No scheduled balances.</p>}
      {Array.from(new Set(periods.map((p) => p.currency))).map((currency) => {
        const data = periods.filter((p) => p.currency === currency),
          peak = Math.max(...data.map((p) => p.amount));
        return (
          <div key={currency} className={panel + ' space-y-4'}>
            <h3 className="font-semibold">
              {money(
                { currency },
                data.reduce((n, p) => n + p.amount, 0),
              )}{' '}
              outstanding
            </h3>
            {[
              ...data.filter((p) => p.period === 'Overdue'),
              ...data.filter((p) => p.period !== 'Overdue'),
            ].map((p) => (
              <div
                key={p.period}
                className="grid items-center gap-2 text-sm sm:grid-cols-[11rem_1fr_14rem]"
              >
                <span>
                  {p.period} · {p.items} due
                </span>
                <div className="h-3 rounded-full bg-muted overflow-hidden">
                  <div
                    className={
                      'h-full rounded-full ' +
                      (p.period === 'Overdue' ? 'bg-destructive' : 'bg-primary')
                    }
                    style={{ width: (p.amount / peak) * 100 + '%' }}
                  />
                </div>
                <strong className="sm:text-right">{money(p, p.amount)}</strong>
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}

function Board({ director }: { director: boolean }) {
  const [month, setMonth] = useState(local(new Date()).slice(0, 7)),
    [currency, setCurrency] = useState('PKR'),
    [revision, reload] = useState(0),
    [busy, setBusy] = useState(false);
  const period = month + '-01',
    fmt = (n: number) => money({ currency }, n);
  const rows = useRows<Agent>([month, currency, revision].join('/'), (db) =>
    db
      .rpc('sales_board', { period, code: currency })
      .order('volume', { ascending: false })
      .order('deals', { ascending: false })
      .order('name')
      .limit(1000),
  );
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form);
    setBusy(true);
    const { error } = await createClient().rpc('set_goal', {
      period,
      code: currency,
      agent: data.get('agent') || null,
      goal: data.get('goal'),
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Monthly target saved');
    form.reset();
    reload((n) => n + 1);
  }
  const total = (key: 'volume' | 'deals' | 'earned' | 'paid_out') =>
    rows?.reduce((n, r) => n + r[key], 0) ?? 0;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-lg font-semibold">
          {director ? 'Sales leaderboard' : 'My performance'}
        </h2>
        <input
          type="month"
          aria-label="Sales month"
          className={field + ' sm:max-w-52'}
          value={month}
          disabled={busy}
          onChange={(e) => {
            if (e.target.value) setMonth(e.target.value);
          }}
        />
        <select
          aria-label="Sales currency"
          className={field + ' sm:max-w-32'}
          value={currency}
          disabled={busy}
          onChange={(e) => setCurrency(e.target.value)}
        >
          {['PKR', 'USD', 'AED', 'GBP', 'EUR'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      {!rows ? (
        <p>{rows === null ? 'Performance unavailable' : 'Loading sales…'}</p>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-3">
            {(
              [
                ['Confirmed sales', total('volume'), Trophy],
                ['Approved commissions', total('earned'), Target],
                ['Paid out', total('paid_out'), Wallet],
              ] as const
            ).map(([title, value, Icon], i) => (
              <div className={panel + ' space-y-2'} key={title}>
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  {title}
                  <Icon size={17} />
                </div>
                <strong className="block text-lg">{fmt(value)}</strong>
                {i === 0 && (
                  <Progress
                    value={value}
                    goal={(director ? rows[0]?.team_goal : rows[0]?.goal) ?? null}
                  />
                )}
                {i === 1 && (
                  <p className="text-xs text-muted-foreground">
                    {fmt(value - total('paid_out'))} awaiting payout
                  </p>
                )}
              </div>
            ))}
          </div>
          {director && (
            <form
              key={period + currency}
              onSubmit={save}
              className={panel + ' grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto] items-end'}
            >
              <label className="text-sm">
                Monthly target for
                <select className={field} name="agent">
                  <option value="">Whole team</option>
                  {rows.map((r) => (
                    <option key={r.agent} value={r.agent}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                Sales target ({currency})
                <input
                  className={field}
                  type="number"
                  name="goal"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
              <Button type="submit" disabled={busy}>
                Save target
              </Button>
            </form>
          )}
          <div className={panel + ' divide-y text-sm'}>
            {rows.map((r, i) => (
              <section className="grid gap-4 py-4 sm:grid-cols-2 xl:grid-cols-4" key={r.agent}>
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary">
                    {director ? i + 1 : r.name[0]}
                  </span>
                  <div>
                    <strong>{r.name}</strong>
                    <p className="text-xs text-muted-foreground">{r.deals} confirmed</p>
                  </div>
                </div>
                <div className="space-y-2">
                  <strong>{fmt(r.volume)}</strong>
                  <Progress value={r.volume} goal={r.goal} />
                </div>
                <div>
                  <p>
                    {r.leads_count
                      ? Math.round((r.converted * 100) / r.leads_count) + '% converted'
                      : 'No new leads'}{' '}
                    · {r.converted}/{r.leads_count}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    First contact ·{' '}
                    {r.response_minutes === null ? 'No data' : r.response_minutes + ' min avg'}
                  </p>
                </div>
                <div>
                  <p>{fmt(r.earned)} earned</p>
                  <p className="text-xs text-muted-foreground">{fmt(r.paid_out)} paid</p>
                </div>
              </section>
            ))}
            {!rows.length && 'No active sales members.'}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Sales and commissions follow the booking month, currency and booking agent. Conversion
            covers leads created that month across currencies, grouped by current owner. First
            contact uses the first recorded call attempt or message marked sent.
          </p>
        </>
      )}
    </div>
  );
}
export default function Reports({ forecast, director }: { forecast: boolean; director: boolean }) {
  return forecast ? <Forecast /> : <Board director={director} />;
}
