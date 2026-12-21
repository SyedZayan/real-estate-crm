'use client';
import { useEffect, useState } from 'react';
import { CalendarDays, Building2, Download, LockKeyhole, LogOut, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useBrand } from '@/lib/branding';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { workspace, getApiBaseUrl } from '@/lib/api/client';
import { money, remaining, type Account, type Bill } from '@/app/payments/finance';
import { toast } from 'sonner';

type Booking = Pick<
  Account,
  | 'id'
  | 'currency'
  | 'reserved_price'
  | 'booking_date'
  | 'estimated'
  | 'credit'
  | 'collected'
  | 'listing'
  | 'planned'
  | 'next_due'
> & { project: string; unit_number: string };
type Overview = {
  name: string;
  expires: string;
  bookings: Booking[];
  visits: { listing: string; starts: string; minutes: number; location: string }[];
  files: { id: string; title: string; booking_id: string; bytes: number }[];
};
const session = () => 'nest-customer-session:' + workspace();
const panel = 'rounded-2xl border bg-card p-5 shadow-xs';
async function request(path: string, body?: object, signal?: AbortSignal) {
  const token = sessionStorage.getItem(session());
  const r = await fetch(getApiBaseUrl() + '/portal/' + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) {
    if (token === sessionStorage.getItem(session())) {
      sessionStorage.removeItem(session());
      window.dispatchEvent(new Event('customer-ended'));
    }
    throw Error('This link or session has expired. Ask your agent for a new invitation.');
  }
  if (!r.ok) throw Error('Unable to open this record. Refresh and try again.');
  return r;
}
function Schedule({ booking: b, person }: { booking: Booking; person: string }) {
  const [rows, set] = useState<Bill[]>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    request('schedule/' + b.id, undefined, c.signal)
      .then((r) => r.json())
      .then((d) => set(d.rows))
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [b.id]);
  async function pdf(bill?: Bill, receipt?: Bill['receipts'][number]) {
    if (!rows || busy) return;
    wait(true);
    try {
      await (
        await import('@/app/payments/documents')
      ).download({ ...b, status: 'Confirmed', person }, rows, bill, receipt);
    } catch {
      toast.error('Could not prepare PDF.');
    } finally {
      wait(false);
    }
  }
  if (!rows) return <p>{error || 'Loading schedule…'}</p>;
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => pdf()}>
          <Download />
          Statement PDF
        </Button>
        {b.credit > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              pdf(undefined, {
                reference: b.id,
                amount: b.credit,
                recorded_at: b.booking_date,
                reason: null,
              })
            }
          >
            Token receipt
          </Button>
        )}
      </div>
      {!rows.length && (
        <p className="text-sm">
          {b.reserved_price === b.collected
            ? 'Paid in full'
            : 'Your payment schedule is awaiting confirmation.'}
        </p>
      )}
      {rows.map((row) => (
        <div className="rounded-xl bg-muted/60 p-4 text-sm space-y-3" key={row.seq}>
          <div className="flex flex-wrap justify-between gap-2">
            <strong>
              {row.down_payment ? 'Down payment' : 'Installment ' + row.seq} · {row.due}
            </strong>
            <span>{money(b, row.amount)}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-primary">
              {remaining(row) ? 'Due · ' + money(b, remaining(row)) : 'Paid'}
            </strong>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => pdf(row)}>
              Invoice PDF
            </Button>
          </div>
          {row.receipts.map((r) => (
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs"
              key={r.reference}
            >
              <span>
                {new Date(r.recorded_at).toLocaleDateString()} · {money(b, r.amount)}
              </span>
              <Button size="sm" disabled={busy} variant="ghost" onClick={() => pdf(row, r)}>
                {r.amount < 0 ? 'Refund receipt' : 'Receipt PDF'}
              </Button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
export default function Portal() {
  const identity = useBrand();
  const [invite, offer] = useState(''),
    [data, set] = useState<Overview>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [ready, start] = useState(false),
    [active, expand] = useState(''),
    [revision, refresh] = useState(0);
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get('invite');
    if (token) {
      history.replaceState(null, '', location.pathname + location.search);
      sessionStorage.removeItem(session());
      queueMicrotask(() => offer(token));
    }
    const c = new AbortController();
    function end() {
      c.abort();
      set(undefined);
      offer('');
      start(true);
      fail('Session ended. Request a new link to sign in again.');
    }
    window.addEventListener('customer-ended', end);
    let running = false;
    const load = async () => {
      if (running) return;
      if (!sessionStorage.getItem(session())) {
        start(true);
        return;
      }
      running = true;
      try {
        const result = await request('overview', undefined, c.signal);
        const next = await result.json();
        if (!c.signal.aborted) {
          set(next);
          fail('');
        }
      } catch (e) {
        if (!c.signal.aborted) {
          set(undefined);
          fail((e as Error).message);
        }
      } finally {
        running = false;
        start(true);
      }
    };
    void load();
    const verify = () => {
      if (document.visibilityState === 'visible' && sessionStorage.getItem(session())) {
        expand('');
        void load();
      }
    };
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine && sessionStorage.getItem(session())) void load();
    }, 60000);
    const onInvite = () => {
      if (location.hash.startsWith('#invite=')) location.reload();
    };
    window.addEventListener('hashchange', onInvite);
    document.addEventListener('visibilitychange', verify);
    return () => {
      clearInterval(timer);
      c.abort();
      window.removeEventListener('customer-ended', end);
      window.removeEventListener('hashchange', onInvite);
      document.removeEventListener('visibilitychange', verify);
    };
  }, [revision]);
  useEffect(() => {
    if (!data) return;
    const timer = setTimeout(
      () => {
        sessionStorage.removeItem(session());
        window.dispatchEvent(new Event('customer-ended'));
      },
      Math.max(0, Date.parse(data.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [data]);
  async function activate() {
    wait(true);
    fail('');
    try {
      const r = await request('activate', { invitation: invite });
      sessionStorage.setItem(session(), (await r.json()).token);
      offer('');
      start(false);
      refresh((n) => n + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function logout() {
    wait(true);
    try {
      await request('logout', {});
    } catch {
      toast.error('Signed out locally. Server sign-out could not be confirmed.');
    } finally {
      sessionStorage.removeItem(session());
      window.location.replace('/portal' + location.search);
    }
  }
  async function download(id: string) {
    try {
      const res = await request('agreement/' + id);
      const file = await res.blob();
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        'Agreement-' +
        id.slice(0, 8) +
        '.' +
        (file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1]);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          {identity.company === 'NestCRM' ? (
            <BrandLogo size={34} tagline="Customer portal" />
          ) : (
            <div className="flex min-w-0 items-center gap-2">
              {identity.logo && (
                <img
                  alt=""
                  src={identity.logo}
                  className="size-10 rounded-lg bg-white object-contain"
                />
              )}
              <div className="min-w-0 break-all">
                <b>{identity.company}</b>
                <p className="text-xs text-muted-foreground">{identity.contact}</p>
              </div>
            </div>
          )}
          {data && (
            <Button disabled={busy} variant="outline" onClick={logout}>
              <LogOut />
              Sign out
            </Button>
          )}
        </div>
      </header>
      {identity.greeting && (
        <p className="mx-auto max-w-5xl break-words px-5 pt-4 text-sm">{identity.greeting}</p>
      )}
      {!data ? (
        <main className="mx-auto max-w-md px-5 pt-[12vh]">
          <div className={panel + ' space-y-5 sm:p-8'}>
            <span className="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
              <LockKeyhole />
            </span>
            <h1 className="text-2xl font-semibold">Customer portal</h1>
            <p className="text-sm text-muted-foreground">
              {!ready
                ? 'Checking your session…'
                : error ||
                  (invite
                    ? 'Open your bookings, payment schedules and upcoming visits. This invitation works once. Use a private device.'
                    : 'Open the personal invitation from your sales representative. No password is needed. If the link has already been used, ask for a new one.')}
            </p>
            {invite && (
              <Button className="w-full" disabled={busy} onClick={activate}>
                {busy ? 'Opening…' : 'Open my portal'}
              </Button>
            )}
            {!invite && (
              <a href="/login" className="block text-sm font-medium text-primary">
                Working here? Team sign-in →
              </a>
            )}
            {error && !invite && (
              <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
                Retry
              </Button>
            )}
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-6xl space-y-6 px-5 py-8 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">Welcome, {data.name}</h1>
              <p className="text-sm text-muted-foreground">
                Your access expires {new Date(data.expires).toLocaleString()}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                expand('');
                refresh((n) => n + 1);
              }}
            >
              Refresh
            </Button>
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
            <section className="min-w-0 space-y-4">
              <h2 className="flex items-center gap-2 font-semibold">
                <Building2 size={18} />
                My bookings
              </h2>
              {!data.bookings.length && <p className={panel}>No confirmed bookings yet.</p>}
              {data.bookings.map((b) => (
                <article key={b.id} className={panel + ' space-y-4'}>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {b.project} · {b.unit_number}
                    </p>
                    <h3 className="text-lg font-semibold">{b.listing}</h3>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-muted p-4">
                      <p className="text-xs">Received</p>
                      <strong>{money(b, b.collected)}</strong>
                    </div>
                    <div className="rounded-xl bg-primary p-4 text-primary-foreground">
                      <p className="text-xs">Outstanding {b.estimated ? '(estimated)' : ''}</p>
                      <strong>{money(b, b.reserved_price - b.collected)}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                    <span>
                      {b.next_due
                        ? 'Next due · ' + b.next_due
                        : b.collected === b.reserved_price
                          ? 'Paid in full'
                          : 'Schedule pending'}
                    </span>
                    <Button
                      variant="outline"
                      aria-expanded={active === b.id}
                      onClick={() => expand(active === b.id ? '' : b.id)}
                    >
                      {active === b.id ? 'Hide payments' : 'View payments'}
                    </Button>
                  </div>
                  {active === b.id && <Schedule booking={b} person={data.name} />}
                </article>
              ))}
            </section>
            <aside className="min-w-0 space-y-5">
              <section className={panel + ' space-y-3 text-sm'}>
                <h2 className="flex items-center gap-2 font-semibold">
                  <CalendarDays size={18} />
                  Upcoming visits
                </h2>
                {data.visits.length ? (
                  data.visits.map((v, i) => (
                    <div key={i} className="border-t pt-3">
                      <strong>{v.listing}</strong>
                      <p>
                        {new Date(v.starts).toLocaleString()} · {v.minutes} min
                      </p>
                      <p className="text-muted-foreground">{v.location}</p>
                    </div>
                  ))
                ) : (
                  <p>No visits scheduled.</p>
                )}
              </section>
              <section className={panel + ' space-y-3 text-sm'}>
                <h2 className="flex items-center gap-2 font-semibold">
                  <FileText size={18} />
                  My agreements
                </h2>
                {data.files.length ? (
                  data.files.map((f) => (
                    <button
                      key={f.id}
                      className="flex w-full items-center justify-between gap-2 rounded-lg bg-muted p-3 text-left hover:bg-primary/10"
                      onClick={() => download(f.id)}
                    >
                      <span>
                        {f.title}
                        <small className="block text-muted-foreground">
                          {data.bookings.find((b) => b.id === f.booking_id)?.unit_number} ·{' '}
                          {Math.ceil(f.bytes / 1024)} KB
                        </small>
                      </span>
                      <Download className="shrink-0" size={16} />
                    </button>
                  ))
                ) : (
                  <p>No shared agreements yet.</p>
                )}
              </section>
            </aside>
          </div>
        </main>
      )}
    </div>
  );
}
