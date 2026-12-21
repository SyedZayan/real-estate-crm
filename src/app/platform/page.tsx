'use client';
import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  LogOut,
  Building2,
  LayoutDashboard,
  Wallet,
  History,
  Layers,
  Search,
} from 'lucide-react';
import Overview, { type Snapshot } from './Overview';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { getApiBaseUrl } from '@/lib/api/client';
import { money, date, panel, pill, select } from '@/lib/subscription';

const form = (e: React.FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
export default function Console() {
  const [token, setToken] = useState(''),
    [data, set] = useState<Snapshot>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [tab, view] = useState('Overview'),
    [picked, pick] = useState(''),
    [query, search] = useState(''),
    [pending, confirm] = useState<{ message: string; body: object }>();
  const [phase, setPhase] = useState('');
  const [invoiceFilter, setInvoiceFilter] = useState('');
  function open(next: string, hq = '') {
    view(next);
    search('');
    setPhase('');
    pick(hq);
    setInvoiceFilter(next === 'Billing' ? hq : '');
    window.scrollTo({ top: 0 });
  }
  const clear = () => {
    setToken('');
    set(undefined);
    confirm(undefined);
    pick('');
    search('');
    view('Overview');
    setPhase('');
    setInvoiceFilter('');
  };
  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(clear, 30 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [token]);
  useEffect(() => {
    if (!token || busy || pending) return;
    const controller = new AbortController();
    let running = false;
    async function update() {
      if (running || document.hidden || !navigator.onLine) return;
      running = true;
      try {
        const res = await fetch(getApiBaseUrl(true) + '/platform', {
          cache: 'no-store',
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (controller.signal.aborted) return;
        if (res.status === 401 || res.status === 403) return clear();
        if (res.ok) {
          const next = await res.json();
          if (!controller.signal.aborted) set(next);
        }
      } catch {
        // Keep the last dated snapshot while offline.
      } finally {
        running = false;
      }
    }
    const timer = setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
    };
  }, [token, busy, pending]);
  async function request(path = '', body?: object, key = token) {
    const res = await fetch(getApiBaseUrl(true) + '/platform' + path, {
      cache: 'no-store',
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) {
      if (res.status === 401) clear();
      throw Error(json.error || 'Request failed.');
    }
    return json;
  }
  async function run(path = '', body?: object) {
    if (busy) return;
    wait(true);
    fail('');
    confirm(undefined);
    try {
      let key = token;
      if (path === '/login') {
        key = (await request(path, body)).token;
        setToken(key);
      } else if (body) await request(path, body);
      if (path !== '/logout') set(await request('', undefined, key));
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Connection unavailable.');
    } finally {
      if (path === '/logout') clear();
      wait(false);
    }
  }
  const ask = (message: string, body: object) => confirm({ message, body });
  const alert = error && (
    <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
      {error}
    </p>
  );
  if (!data)
    return (
      <main className="grid min-h-dvh place-items-center bg-muted/40 p-5">
        <form
          className={panel + ' w-full max-w-md space-y-5 sm:p-8'}
          onSubmit={(e) => run('/login', form(e))}
        >
          <ShieldCheck className="size-12 rounded-2xl bg-primary p-3 text-primary-foreground" />
          <div>
            <p className="text-xs font-semibold tracking-widest text-muted-foreground">
              NESTCRM / PLATFORM
            </p>
            <h1 className="mt-2 text-2xl font-bold">Owner sign-in</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              For NestCRM platform owners. Company directors and sales teams use{' '}
              <a className="font-semibold text-primary" href="/login">
                team sign-in
              </a>
              .
            </p>
          </div>
          {['email', 'password', 'otp'].map((k) => (
            <label key={k} className="block space-y-2 text-sm font-medium">
              <span>
                {k === 'otp' ? 'Authenticator code' : k === 'email' ? 'Owner email' : 'Password'}
              </span>
              <Input
                required
                name={k}
                type={k === 'otp' ? 'text' : k}
                inputMode={k === 'otp' ? 'numeric' : undefined}
                pattern={k === 'otp' ? '[0-9]{6}' : undefined}
                placeholder={k === 'otp' ? '6 digits from your app' : undefined}
                maxLength={k === 'otp' ? 6 : 128}
                autoComplete={
                  k === 'otp' ? 'one-time-code' : k === 'email' ? 'username' : 'current-password'
                }
              />
            </label>
          ))}
          <details className="text-sm text-muted-foreground">
            <summary className="cursor-pointer font-medium text-primary">
              Where do I find my code?
            </summary>
            <p className="mt-2">
              Open your authenticator app and look for NestCRM. Use the current six digits. If you
              have no entry, ask the person who set up this server for help.
            </p>
          </details>
          {alert}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? 'Checking…' : 'Open console'}
          </Button>
        </form>
      </main>
    );
  const { companies, plans, invoices, audit } = data;
  const matches = companies.filter(
    (c) =>
      (!phase || c.phase === phase) &&
      (c.company + ' ' + c.hq + ' ' + c.tier + ' ' + c.phase)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const c = matches.find((v) => v.hq === picked) ?? matches[0];
  const bills = invoices.filter((i) => !invoiceFilter || i.hq === invoiceFilter);
  const tabs = [
    ['Overview', LayoutDashboard],
    ['Companies', Building2],
    ['Billing', Wallet],
    ['Plans', Layers],
    ['Activity', History],
  ] as const;
  return (
    <main className="min-h-dvh bg-muted/40 pb-16">
      <header className="bg-[#091a2b] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-5 sm:px-8">
          <ShieldCheck className="size-10 rounded-xl bg-teal-400/15 p-2 text-teal-200" />
          <div className="mr-auto">
            <div className="font-bold tracking-tight">NestCRM</div>
            <p className="text-xs text-slate-300">Platform owner</p>
          </div>
          <ThemeToggle />
          <Button
            variant="ghost"
            disabled={busy}
            aria-label="Sign out"
            onClick={() => run('/logout', {})}
          >
            <LogOut />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
        <nav
          aria-label="Platform navigation"
          className="mx-auto grid max-w-7xl grid-cols-5 px-1 sm:flex sm:gap-3 sm:px-8"
        >
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              type="button"
              aria-current={tab === name ? 'page' : undefined}
              onClick={() => open(name)}
              className="flex min-w-0 flex-col items-center gap-1 border-b-2 border-transparent px-0 py-3 text-[10px] font-medium text-slate-300 hover:text-white aria-[current=page]:border-teal-300 aria-[current=page]:text-teal-200 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm"
            >
              <Icon size={16} />
              {name}
            </button>
          ))}
        </nav>
      </header>
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {tab === 'Overview' ? 'Platform overview' : tab}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Updated{' '}
              {new Date(data.asOf).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
              {date(data.asOf)}
            </p>
          </div>
          <Button variant="outline" disabled={busy} aria-label="Refresh" onClick={() => run()}>
            <RefreshCw className={busy ? 'animate-spin' : ''} />
            {busy ? 'Updating…' : 'Refresh'}
          </Button>
        </div>
        {alert}
        {tab === 'Overview' && <Overview data={data} open={open} />}
        {tab === 'Companies' && (
          <>
            <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
              <section className={panel + ' space-y-2'}>
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">Directory · {matches.length}</h2>
                  <Search size={16} />
                </div>
                <select
                  aria-label="Filter companies by status"
                  value={phase}
                  onChange={(e) => setPhase(e.target.value)}
                  className={select}
                >
                  <option value="">All statuses</option>
                  {Array.from(new Set(companies.map((v) => v.phase)))
                    .sort()
                    .map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                </select>
                <Input
                  aria-label="Search companies"
                  placeholder="Search company, office or plan"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {!matches.length && <p>No matches.</p>}
                {matches.map((v) => (
                  <button
                    key={v.hq}
                    aria-pressed={c === v}
                    onClick={() => {
                      pick(v.hq);
                      if (window.innerWidth < 1024)
                        requestAnimationFrame(() =>
                          document
                            .getElementById('company-detail')
                            ?.scrollIntoView({ block: 'start' }),
                        );
                    }}
                    className={
                      'flex w-full flex-wrap items-center gap-2 rounded-xl border p-3 text-left ' +
                      (c === v
                        ? 'border-primary bg-primary/5'
                        : 'border-transparent hover:bg-muted')
                    }
                  >
                    <div className="mr-auto min-w-0 break-all font-semibold">
                      {v.company}
                      <div className="text-xs font-normal text-muted-foreground">
                        {v.hq} · {v.tier}
                      </div>
                    </div>
                    <span className={pill(v.phase)}>{v.phase}</span>
                  </button>
                ))}
              </section>
              {c && (
                <section
                  id="company-detail"
                  key={c.hq + c.tier + c.ends + c.grace_days}
                  className={panel + ' space-y-5'}
                >
                  <div>
                    <h2 className="break-all text-lg font-semibold">{c.company}</h2>
                    <p className="text-xs text-muted-foreground">
                      Joined {date(c.created)} · {c.ends ? 'Ends ' + date(c.ends) : 'No expiry'}
                    </p>
                  </div>
                  {c.usage ? (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {[
                        ['Offices', c.usage.offices],
                        ['Seats', c.usage.seats],
                        ['Units', c.usage.units],
                        ['Storage', (c.usage.bytes / 1048576).toFixed(1) + ' MB'],
                        ['NestAI this month', c.calls],
                        ['Signed in', c.usage.active],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-xl bg-muted p-3">
                          <p className="text-xs text-muted-foreground">{k}</p>
                          <b>{v}</b>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-destructive">Usage unavailable. Check office connections.</p>
                  )}
                  {c.usage && (
                    <div className="space-y-3">
                      {plans
                        .filter((p) => p.name === c.tier)
                        .map((p) => (
                          <div key={p.name} className="space-y-3">
                            {(
                              [
                                ['Seats', c.usage!.seats, p.seats],
                                ['Units', c.usage!.units, p.units],
                                ['Storage', c.usage!.bytes / 1048576, p.storage_mb],
                                ['NestAI', c.calls, p.ai],
                              ] as const
                            ).map(([name, n, limit]) => (
                              <div
                                key={name}
                                className="grid grid-cols-[4rem_1fr_4rem] items-center gap-2 text-xs"
                              >
                                <span>{name}</span>
                                <div className="h-2 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className={
                                      'h-full rounded-full ' +
                                      (n >= limit ? 'bg-amber-500' : 'bg-teal-600')
                                    }
                                    style={{ width: Math.min(100, (n / limit) * 100) + '%' }}
                                  />
                                </div>
                                <span className="text-right">{Math.round((n / limit) * 100)}%</span>
                              </div>
                            ))}
                          </div>
                        ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {(c.state === 'pending'
                      ? ['approve']
                      : [c.suspended ? 'resume' : 'suspend']
                    ).map((status) => (
                      <Button
                        variant="outline"
                        className="capitalize"
                        key={status}
                        onClick={() =>
                          ask(
                            (status === 'approve'
                              ? 'Start a 14-day trial for '
                              : status === 'suspend'
                                ? 'Sign out staff and suspend all offices for '
                                : 'Restore access for ') +
                              c.company +
                              '?',
                            { action: 'status', status, hq: c.hq },
                          )
                        }
                      >
                        {status} company
                      </Button>
                    ))}
                  </div>
                  {c.state !== 'pending' && (
                    <>
                      <form
                        className="grid gap-3 border-t pt-4 sm:grid-cols-2"
                        onSubmit={(e) => {
                          const f = form(e);
                          ask(
                            'Apply subscription dates and plan to ' +
                              c.company +
                              ' without a payment?',
                            {
                              action: 'terms',
                              hq: c.hq,
                              tier: f.tier,
                              ends: new Date(f.ends + 'T23:59:59Z').toISOString(),
                              grace_days: Number(f.days),
                            },
                          );
                        }}
                      >
                        <label className="text-sm">
                          Plan
                          <select className={select} name="tier" defaultValue={c.tier}>
                            {plans.map((p) => (
                              <option key={p.name}>{p.name}</option>
                            ))}
                          </select>
                        </label>
                        <label className="min-w-0 text-sm">
                          Expiry (UTC)
                          <Input
                            name="ends"
                            type="date"
                            defaultValue={c.ends?.slice(0, 10)}
                            required
                          />
                        </label>
                        <label className="text-sm">
                          Grace days
                          <Input
                            name="days"
                            type="number"
                            min="0"
                            max="30"
                            defaultValue={c.grace_days}
                            required
                          />
                        </label>
                        <Button type="submit" className="self-end">
                          Apply terms
                        </Button>
                      </form>
                      <form
                        className="grid gap-3 border-t pt-4 sm:grid-cols-2"
                        onSubmit={(e) => {
                          const f = form(e);
                          ask(
                            'Issue a one-month ' +
                              f.tier +
                              ' invoice for ' +
                              c.company +
                              ' · ' +
                              money(Number(f.amount)) +
                              '?',
                            { action: 'invoice', tier: f.tier, amount: Number(f.amount), hq: c.hq },
                          );
                        }}
                      >
                        <label className="text-sm">
                          Invoice plan
                          <select
                            className={select}
                            name="tier"
                            defaultValue={c.tier}
                            onChange={(e) => {
                              const input = e.currentTarget.form?.elements.namedItem('amount');
                              const tier = e.currentTarget.value;
                              const price =
                                tier === c.tier
                                  ? c.price
                                  : plans.find((p) => p.name === tier)?.price;
                              if (input instanceof HTMLInputElement)
                                input.value = price ? String(price) : '';
                            }}
                          >
                            {plans.map((p) => (
                              <option key={p.name}>{p.name}</option>
                            ))}
                          </select>
                        </label>
                        <label className="text-sm">
                          Amount (PKR)
                          <Input
                            required
                            type="number"
                            min="1"
                            name="amount"
                            max={10000000}
                            defaultValue={c.price || ''}
                          />
                        </label>
                        <Button type="submit" variant="outline">
                          Issue invoice
                        </Button>
                      </form>
                    </>
                  )}
                </section>
              )}
            </div>
          </>
        )}
        {tab === 'Billing' && (
          <section className={panel + ' divide-y'}>
            <div className="flex flex-wrap items-center gap-3 pb-4">
              <h2 className="mr-auto font-semibold">Invoices · {bills.length}</h2>
              <select
                className={select + ' sm:max-w-xs'}
                aria-label="Filter invoices by company"
                value={invoiceFilter}
                onChange={(e) => setInvoiceFilter(e.target.value)}
              >
                <option value="">All companies</option>
                {companies.map((v) => (
                  <option key={v.hq} value={v.hq}>
                    {v.company} · {v.hq}
                  </option>
                ))}
              </select>
            </div>
            {!bills.length && (
              <p className="pt-4 text-sm text-muted-foreground">No invoices yet.</p>
            )}
            {bills.map((i) => (
              <div className="flex flex-wrap items-center gap-3 py-4" key={i.id}>
                <div className="mr-auto min-w-0 break-all">
                  <b>
                    #{i.id} · {i.hq} · {money(i.amount)}
                  </b>
                  <p className="text-sm">
                    {i.tier} · {date(i.issued)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {i.reference || 'Awaiting reference'}
                  </p>
                </div>
                <span className={pill(i.status)}>{i.status}</span>
                {i.status === 'submitted' && (
                  <Button
                    onClick={() =>
                      ask(
                        'Confirm bank receipt of ' +
                          money(i.amount) +
                          ' for ' +
                          i.hq +
                          ' against ' +
                          i.reference +
                          ' and extend access by one month?',
                        { action: 'review', invoice: i.id, accept: true },
                      )
                    }
                  >
                    Verify payment
                  </Button>
                )}
                {['submitted', 'issued'].includes(i.status) && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      ask('Void invoice #' + i.id + '?', {
                        action: 'review',
                        invoice: i.id,
                        accept: false,
                      })
                    }
                  >
                    Void
                  </Button>
                )}
              </div>
            ))}
          </section>
        )}
        {tab === 'Plans' && (
          <div className="grid gap-4 md:grid-cols-3">
            {plans.map((p) => (
              <form
                className={panel + ' space-y-3'}
                key={JSON.stringify(p)}
                onSubmit={(e) => {
                  const f = form(e);
                  const changes = Object.fromEntries(
                    Object.entries(f).map(([k, v]) => [k, Number(v)]),
                  );
                  ask('Apply these limits to all ' + p.name + ' companies?', {
                    action: 'plan',
                    plan: { ...p, ...changes, analytics: !!f.analytics, branding: !!f.branding },
                  });
                }}
              >
                <h2 className="font-semibold">{p.name}</h2>
                {(['price', 'seats', 'branches', 'units', 'storage_mb', 'ai'] as const).map(
                  (k, i) => (
                    <label className="block text-sm" key={k}>
                      {
                        [
                          'Monthly PKR · 0 for quote',
                          'Seats',
                          'Offices',
                          'Units',
                          'Storage (MB)',
                          'Monthly NestAI requests',
                        ][i]
                      }
                      <Input
                        name={k}
                        type="number"
                        required
                        min={i ? 1 : 0}
                        max={k === 'branches' ? 16 : k === 'price' ? 100000000 : 10000000}
                        defaultValue={p[k]}
                      />
                    </label>
                  ),
                )}
                {(['analytics', 'branding'] as const).map((k) => (
                  <label className="block text-sm capitalize" key={k}>
                    <input type="checkbox" name={k} defaultChecked={p[k]} /> {k}
                  </label>
                ))}
                <Button type="submit">Save plan</Button>
              </form>
            ))}
          </div>
        )}
        {tab === 'Activity' && (
          <div className={panel + ' divide-y'}>
            {audit.map((r) => (
              <div key={r.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span>
                  {r.hq || 'Platform'} · {r.event}
                </span>
                <span className="text-xs text-muted-foreground">
                  {r.actor === 'Owner'
                    ? 'Owner'
                    : r.actor === 'Registration'
                      ? 'Registration'
                      : 'Director'}{' '}
                  · {new Date(r.recorded).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      <Dialog
        open={!!pending}
        onOpenChange={(v) => {
          if (!v) confirm(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Confirm platform change</DialogTitle>
          <DialogDescription>{pending?.message}</DialogDescription>
          <DialogFooter>
            <Button variant="outline" onClick={() => confirm(undefined)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => run('', pending?.body)}>
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
