import { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Users,
  Wallet,
} from 'lucide-react';
import {
  date,
  money,
  panel,
  type Account,
  type Plan,
  type Invoice,
  type Usage,
} from '@/lib/subscription';

export type Snapshot = {
  asOf: string;
  readyOffices: number | null;
  registration: boolean;
  approval: boolean;
  emailConfigured: boolean;
  failures: number;
  companies: (Account & { usage: Usage | null })[];
  plans: Plan[];
  invoices: Invoice[];
  audit: { id: number; event: string; hq: string | null; recorded: string; actor: string }[];
};
const colors = ['#14877f', '#5367aa', '#d89c40'];
export default function Overview({
  data,
  open,
}: {
  data: Snapshot;
  open: (tab: string, hq?: string) => void;
}) {
  const [range, setRange] = useState(6);
  const { companies, plans, invoices, audit } = data;
  const now = new Date(data.asOf);
  const paying = companies.filter((c) => c.phase === 'active');
  const connected = companies.filter((c) => c.usage);
  const reviews = invoices.filter((i) => i.status === 'submitted');
  const pending = companies.filter((c) => c.phase === 'pending');
  const months = Array.from({ length: range }, (_, i) => {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i - range + 1, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const count = companies.filter((c) => new Date(c.created) < end).length;
    return { label: start.toLocaleString('en', { month: 'short', timeZone: 'UTC' }), count };
  });
  const max = Math.max(1, companies.length);
  const metrics = [
    {
      label: 'Companies',
      value: companies.length,
      hint: companies.filter((c) => c.phase === 'trial').length + ' on trial',
      icon: Building2,
      tab: 'Companies',
      color: 'bg-teal-500/10 text-teal-700 dark:text-teal-300',
    },
    {
      label: 'Monthly recurring revenue',
      value: money(paying.reduce((n, c) => n + c.price, 0)),
      hint: paying.length + ' active subscriptions',
      icon: Wallet,
      tab: 'Billing',
      color: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300',
    },
    {
      label: 'Signed-in users',
      value: connected.reduce((n, c) => n + c.usage!.active, 0),
      hint:
        connected.reduce((n, c) => n + c.usage!.seats, 0) +
        ' seats in use' +
        (connected.length < companies.length ? ' · partial data' : ''),
      icon: Users,
      tab: 'Companies',
      color: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
    },
    {
      label: 'Payments to review',
      value: reviews.length,
      hint: money(reviews.reduce((n, i) => n + i.amount, 0)) + ' submitted',
      icon: Clock3,
      tab: 'Billing',
      color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
    },
  ];
  const actions = [
    ...pending.map((c) => ({
      title: c.company,
      detail: 'Review new registration',
      tab: 'Companies',
      hq: c.hq,
    })),
    ...reviews.map((i) => ({
      title: companies.find((c) => c.hq === i.hq)?.company ?? i.hq,
      detail: 'Verify ' + money(i.amount) + ' · #' + i.id,
      tab: 'Billing',
      hq: i.hq,
    })),
    ...companies
      .filter((c) => !c.usage)
      .map((c) => ({
        title: c.company,
        detail: 'Usage unavailable · check connection',
        tab: 'Companies',
        hq: c.hq,
      })),
    ...companies
      .filter(
        (c) =>
          c.phase === 'grace' ||
          c.phase === 'expired' ||
          (c.ends &&
            ['trial', 'active'].includes(c.phase) &&
            Date.parse(c.ends) <= now.getTime() + 7 * 86400000),
      )
      .sort((a, b) => Date.parse(a.ends!) - Date.parse(b.ends!))
      .map((c) => ({
        title: c.company,
        detail:
          (c.phase === 'grace'
            ? 'In grace period since '
            : c.phase === 'expired'
              ? 'Expired '
              : 'Ends ') + date(c.ends),
        tab: 'Companies',
        hq: c.hq,
      })),
  ];
  const checks = [
    [
      'Company usage',
      connected.length + ' of ' + companies.length + ' available',
      connected.length === companies.length,
    ],
    ['Server errors', data.failures + ' since restart', data.failures === 0],
    [
      'Registration',
      data.registration ? (data.approval ? 'Approval required' : 'Open') : 'Closed',
      true,
    ],
    [
      'Office capacity',
      data.readyOffices === null ? 'Created on demand' : data.readyOffices + ' ready',
      data.readyOffices !== 0,
    ],
    [
      'Email delivery',
      data.emailConfigured ? 'Configured' : 'Local outbox only',
      data.emailConfigured,
    ],
  ] as const;
  const counts = plans.map((p) => companies.filter((c) => c.tier === p.name).length);
  const mix = plans.map((p, index) => {
    const count = counts[index];
    const start = (100 * counts.slice(0, index).reduce((sum, value) => sum + value, 0)) / max;
    return {
      ...p,
      count,
      start,
      end: start + (100 * count) / max,
      color: colors[index % colors.length],
    };
  });
  const chart = mix.map((p) => p.color + ' ' + p.start + '% ' + p.end + '%').join(',');
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ label, value, hint, icon: Icon, tab, color }) => (
          <button
            key={label}
            onClick={() => open(tab)}
            className="group flex min-w-0 flex-col rounded-2xl border bg-card p-3 text-left shadow-xs transition-colors hover:border-primary/50 sm:p-5"
          >
            <div className="flex w-full items-center justify-between">
              <Icon className={'size-9 rounded-xl p-2 ' + color} />
              <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-primary" />
            </div>
            <span className="mt-4 text-xs font-medium text-muted-foreground">{label}</span>
            <strong className="mt-auto max-w-full pt-1 text-xl tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-2xl">
              {value}
            </strong>
            <span className="mt-1 text-xs text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Company growth</h2>
            <select
              aria-label="Growth period"
              value={range}
              onChange={(e) => setRange(Number(e.target.value))}
              className="rounded-lg border bg-background px-2 py-1.5 text-xs"
            >
              <option value={6}>Last 6 months</option>
              <option value={12}>Last 12 months</option>
            </select>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Total registered companies by month · UTC
          </p>
          <div className="relative mt-6 flex h-44 gap-1 border-b px-1">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className="absolute inset-x-0 border-t border-dashed"
                style={{ top: i * 25 + '%' }}
              />
            ))}
            {months.map((m, i) => (
              <div
                key={i}
                className="relative flex min-w-0 flex-1 flex-col items-center justify-end gap-1 text-xs tabular-nums"
              >
                <span className="font-medium">{m.count}</span>
                <div
                  className={
                    'w-2/3 max-w-14 rounded-t-md ' +
                    (i === range - 1 ? 'bg-teal-600' : 'bg-primary/25')
                  }
                  style={{ height: (m.count / max) * 84 + '%' }}
                />
                <span
                  className={
                    'absolute top-full mt-2 text-[10px] text-muted-foreground sm:text-xs ' +
                    (range === 12 && i % 2 === 0 ? 'hidden sm:block' : '')
                  }
                >
                  {m.label}
                </span>
              </div>
            ))}
          </div>
          <div className="h-7" />
        </section>
        <section className={panel}>
          <h2 className="font-semibold">Plan distribution</h2>
          <p className="mt-1 text-xs text-muted-foreground">All companies, including trials</p>
          <div className="mt-5 flex flex-wrap items-center justify-around gap-5">
            <div
              className="grid size-36 place-items-center rounded-full bg-muted"
              aria-hidden
              style={{
                backgroundImage: companies.length ? 'conic-gradient(' + chart + ')' : undefined,
              }}
            >
              <div className="grid size-28 place-content-center rounded-full bg-card text-center">
                <strong className="text-3xl">{companies.length}</strong>
                <span className="text-xs text-muted-foreground">Companies</span>
              </div>
            </div>
            <ul className="min-w-36 flex-1 space-y-4">
              {mix.map((p) => (
                <li key={p.name} className="flex items-center gap-2 text-sm">
                  <span className="size-2.5 rounded-full" style={{ background: p.color }} />
                  {p.name}
                  <strong className="ml-auto">{p.count}</strong>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <section className={panel}>
          <h2 className="flex items-center gap-2 font-semibold">
            Needs attention{' '}
            <span className="rounded-full bg-muted px-2 text-xs leading-6">{actions.length}</span>
          </h2>
          <div className="mt-2 max-h-72 divide-y overflow-auto">
            {!actions.length && (
              <p className="py-8 text-sm text-muted-foreground">
                No pending approvals, payments or renewals due this week.
              </p>
            )}
            {actions.map((a, i) => (
              <button
                key={i}
                onClick={() => open(a.tab, a.hq)}
                className="flex w-full items-center gap-3 rounded-lg px-1 py-3 text-left hover:bg-muted"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{a.title}</p>
                  <p className="text-xs text-muted-foreground">{a.detail}</p>
                </div>
                <ChevronRight className="size-4 text-primary" />
              </button>
            ))}
          </div>
        </section>
        <section className={panel}>
          <h2 className="flex items-center gap-2 font-semibold">
            <Activity className="size-4 text-primary" />
            Platform checks
          </h2>
          <div className="mt-3 divide-y">
            {checks.map(([label, detail, ok]) => (
              <div key={label} className="flex items-center gap-2 py-3 text-xs">
                {ok ? (
                  <CheckCircle2 className="size-4 shrink-0 text-teal-600" />
                ) : (
                  <CircleAlert className="size-4 shrink-0 text-amber-600" />
                )}
                {label}
                <span className="ml-auto text-right font-medium">{detail}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className={panel}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Recent activity</h2>
          <button onClick={() => open('Activity')} className="text-xs font-semibold text-primary">
            View all →
          </button>
        </div>
        <div className="mt-2 divide-y">
          {audit.slice(0, 5).map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
            >
              <span className="min-w-0 break-words">
                {r.hq || 'Platform'} · {r.event}
              </span>
              <time className="text-xs text-muted-foreground">
                {new Date(r.recorded).toLocaleString()}
              </time>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
