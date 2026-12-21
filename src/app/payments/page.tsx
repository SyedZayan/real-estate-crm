'use client';
import { useState } from 'react';
import { Wallet, ChevronLeft, ChevronRight } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import dynamic from 'next/dynamic';
import { field, panel, local, useRows, searchText } from '@/components/operations/queries';
import { money, type Account } from './finance';
const Ledger = dynamic(() => import('./Ledger'));
const Reports = dynamic(() => import('./Reports'));
export default function Payments() {
  const [tab, setTab] = useState('Accounts');
  const reports = tab === 'Forecast' || tab === 'Sales & targets';
  const cancelled = tab === 'Cancellations';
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
    [revision, filter, q, page, today, tab].join('/'),
    (db) => {
      if (reports) return Promise.resolve({ data: [], error: null });
      const query = db.from(cancelled ? 'cancelled_accounts' : 'payment_accounts').select('*');
      if (q) query.or('person.ilike.*' + q + '*,listing.ilike.*' + q + '*');
      if (cancelled)
        return query
          .order('recorded_at', { ascending: false })
          .order('id')
          .range(page * 12, page * 12 + 12);
      if (filter === 'Overdue') query.lt('next_due', today);
      if (filter === 'Upcoming') query.gte('next_due', today);
      if (filter === 'No plan') query.eq('planned', 0).eq('settled', false);
      if (filter === 'Paid') query.eq('settled', true);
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
      subtitle="Manage installments, collections, commissions and sales targets."
    >
      <nav
        aria-label="Finance"
        className="mb-5 flex w-fit flex-wrap gap-1 rounded-xl border bg-card p-1"
      >
        {['Accounts', 'Forecast', 'Sales & targets', 'Cancellations'].map((t) => (
          <Button
            key={t}
            variant={tab === t ? 'default' : 'ghost'}
            aria-pressed={tab === t}
            onClick={() => {
              setPage(0);
              setFilter('All bookings');
              setTerm('');
              setTab(t);
            }}
          >
            {t}
          </Button>
        ))}
      </nav>
      {reports ? (
        <Reports forecast={tab === 'Forecast'} director={!!roles?.[0]} />
      ) : (
        <>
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
            {!cancelled && (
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
            )}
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
            <div className={panel}>No bookings match this view.</div>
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
                        (cancelled || (a.next_due && a.next_due < today)
                          ? 'bg-destructive/10 text-destructive'
                          : 'bg-primary/10')
                      }
                    >
                      {cancelled
                        ? 'Cancelled'
                        : a.collected === a.reserved_price
                          ? 'Paid'
                          : !a.planned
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
                    {cancelled ? (
                      <p>Refund at closure · {money(a, a.refunded ?? 0)}</p>
                    ) : a.planned > 0 ? (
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
                        <br />
                        Balance · {money(a, a.reserved_price - a.collected)}
                      </p>
                    )}
                  </div>
                  <Button variant="outline" onClick={() => open(a)}>
                    <Wallet />
                    {cancelled
                      ? 'View cancellation'
                      : a.planned
                        ? 'View installments'
                        : 'View account'}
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
        </>
      )}
    </DashboardShell>
  );
}
