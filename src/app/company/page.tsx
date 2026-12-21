'use client';
import { useLive } from '@/lib/live';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Building2, CheckCircle2, ArrowRight, ReceiptText, Upload } from 'lucide-react';
import OfficeLink from '@/components/team/OfficeLink';
import { apiRequest, workspace } from '@/lib/api/client';
import {
  type Plan,
  type Account,
  type Usage,
  type Invoice,
  money,
  date,
  panel,
  pill,
  select,
} from '@/lib/subscription';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { toast } from 'sonner';

type Company = Account & {
  currency: string;
  zone: string;
  contact: string;
  address: string;
  logo: string;
  greeting: string;
  onboarded: boolean;
  branding: boolean;
};
type Details = {
  head: boolean;
  account: Company;
  usage: Usage;
  calls: number;
  plans: Plan[];
  invoices: Invoice[];
  instructions: string;
};
async function thumbnail(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5000000)
    throw Error('Use a PNG, JPEG or WebP under 5 MB.');
  const img = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const scale = 192 / Math.max(img.width, img.height);
  canvas
    .getContext('2d')!
    .drawImage(
      img,
      (192 - img.width * scale) / 2,
      (192 - img.height * scale) / 2,
      img.width * scale,
      img.height * scale,
    );
  img.close();
  return canvas.toDataURL('image/webp', 0.88);
}
export default function CompanyPage() {
  return (
    <DashboardShell
      title="Company & billing"
      subtitle="Manage your workspace, branding and subscription."
    >
      <Workspace />
    </DashboardShell>
  );
}
function Workspace() {
  const live = useLive('company');
  const router = useRouter();
  const [data, show] = useState<Details>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [tab, view] = useState(''),
    [logoDraft, upload] = useState<string>();
  const logo = logoDraft ?? data?.account.logo ?? '';
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<Details>('/subscription', { signal: controller.signal })
      .then((v) => {
        show(v);
        view((tab) => tab || (v.account.onboarded ? 'Subscription' : 'Setup'));
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [live]);
  async function save(path: string, body: object) {
    wait(true);
    fail('');
    try {
      await apiRequest('/subscription/' + path, { method: 'POST', body: JSON.stringify(body) });
      const fresh = await apiRequest<Details>('/subscription');
      show(fresh);
      upload(undefined);
      toast.success(
        path === 'settings'
          ? 'Company saved.'
          : path === 'payment'
            ? 'Reference sent for verification.'
            : 'Invoice issued.',
      );
      if (path === 'settings' && tab === 'Setup') router.push('/');
      else view(path === 'settings' ? 'Setup' : 'Billing');
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Try again.';
      fail(message);
      toast.error(message);
    } finally {
      wait(false);
    }
  }
  if (!data) return <p>{error || 'Loading company…'}</p>;
  const { account: a, usage: u, plans, invoices } = data;
  const blocked = a.phase === 'expired';
  if (!data.head)
    return (
      <div className={panel}>
        <h2 className="font-semibold">
          {a.company} · {a.tier}
        </h2>
        <p>Contact the head office to manage your plan. Workspace status is {a.phase}.</p>
      </div>
    );
  const p = plans.find((v) => v.name === a.tier)!;
  const unpaid = invoices.find((i) => ['issued', 'submitted'].includes(i.status));
  const steps = [
    [
      'Company profile',
      a.contact || 'Add your logo and business contact details.',
      'Branding',
      !!a.contact,
    ],
    [
      'Head office',
      u.offices === 1 ? 'Ready. You can add more offices later.' : u.offices + ' offices ready.',
      '/team',
      u.offices > 0,
    ],
    [
      'Invite your team',
      u.seats + ' active members · Assign roles and project access.',
      '/team',
      u.seats > 1,
    ],
    [
      'Add your first unit',
      u.units + ' units · Create a property and add a unit.',
      '/properties',
      u.units > 0,
    ],
  ] as const;
  const backlog = steps.filter((s) => s[3]).length;
  const settings = {
    company: a.company,
    zone: a.zone,
    currency: a.currency,
    contact: a.contact,
    address: a.address,
    greeting: a.greeting,
  };
  return (
    <>
      <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-[#091a2b] p-6 text-white">
        {a.logo && a.branding ? (
          <Image
            width={192}
            height={192}
            unoptimized
            className="size-14 rounded-xl bg-white object-contain"
            alt=""
            src={a.logo}
          />
        ) : (
          <Building2 className="size-12 rounded-xl bg-white/10 p-3 text-teal-200" />
        )}
        <div className="mr-auto min-w-0">
          <h2 className="break-words text-xl font-semibold">{a.company}</h2>
          <p className="text-sm text-slate-300">
            {a.hq} · {a.tier} · <span className="capitalize">{a.phase}</span>
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-300">
            {a.phase === 'trial' ? 'Trial ends' : 'Subscription end'}
          </p>
          <b>{date(a.ends)}</b>
        </div>
      </section>
      {blocked && (
        <p className={panel}>
          Your workspace is read-only. Choose a plan and submit your payment reference to renew.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {['Setup', 'Branding', 'Subscription', 'Billing'].map((t) => (
          <Button key={t} variant={tab === t ? 'default' : 'outline'} onClick={() => view(t)}>
            {t}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {tab === 'Setup' && (
        <section className={panel + ' space-y-5'}>
          <div>
            <h2 className="text-lg font-semibold">Set up your workspace</h2>
            <p className="text-sm text-muted-foreground">
              {backlog} of 4 steps complete · You can return here anytime.
            </p>
          </div>
          <OfficeLink code={workspace()} />
          <div className="flex gap-1">
            {steps.map(([name, , , done]) => (
              <div
                key={name}
                className={'h-1.5 flex-1 rounded-full ' + (done ? 'bg-teal-600' : 'bg-muted')}
              />
            ))}
          </div>
          {steps.map(([title, hint, path, done], index) => (
            <div key={title} className="flex flex-wrap items-center gap-3 border-b pb-4">
              {done ? (
                <CheckCircle2 className="size-7 text-teal-600" />
              ) : (
                <span className="grid size-7 place-items-center rounded-full bg-muted text-sm">
                  {index + 1}
                </span>
              )}
              <div className="mr-auto min-w-0 flex-1">
                <h3 className="font-medium">{title}</h3>
                <p className="break-words text-xs text-muted-foreground">{hint}</p>
              </div>
              {path === 'Branding' ? (
                <Button variant="outline" onClick={() => view(path)}>
                  Edit
                </Button>
              ) : (
                <Link
                  className="flex items-center gap-2 text-sm font-medium text-primary"
                  href={path}
                >
                  {path === '/team' ? 'Manage team' : 'View inventory'} <ArrowRight size={16} />
                </Link>
              )}
            </div>
          ))}
          {a.onboarded ? (
            <Link className="font-semibold text-primary" href="/">
              Open dashboard
            </Link>
          ) : (
            <Button
              disabled={busy || blocked}
              onClick={() => save('settings', { ...settings, logo: a.logo, onboarded: true })}
            >
              Continue to dashboard
            </Button>
          )}
        </section>
      )}
      {tab === 'Branding' && (
        <form
          className={panel + ' grid gap-5 sm:grid-cols-2'}
          onSubmit={(e) => {
            e.preventDefault();
            save('settings', {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              logo,
              onboarded: a.onboarded,
            });
          }}
        >
          <div className="space-y-2 sm:col-span-2">
            <h2 className="font-semibold">Business identity</h2>
            <p className="text-xs text-muted-foreground">
              {a.branding
                ? 'Your logo, contact information and welcome message are public on customer pages.'
                : 'Upgrade to Professional to publish your branding.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {logo && (
                <Image
                  width={192}
                  height={192}
                  unoptimized
                  alt="Logo preview"
                  className="size-16 rounded-xl border bg-white object-contain"
                  src={logo}
                />
              )}
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                <Upload size={16} />
                Choose logo
                <input
                  type="file"
                  className="sr-only"
                  accept="image/png,image/webp,image/jpeg"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      upload(await thumbnail(file));
                    } catch {
                      toast.error('Choose a valid PNG, JPEG or WebP under 5 MB.');
                    }
                  }}
                />
              </label>
              {logo && (
                <Button type="button" variant="ghost" onClick={() => upload('')}>
                  Remove
                </Button>
              )}
            </div>
          </div>
          {(['company', 'contact', 'address', 'zone', 'currency', 'greeting'] as const).map(
            (k, i) => (
              <label className="block min-w-0 space-y-2 text-sm font-medium" key={k}>
                <span>
                  {
                    [
                      'Company name',
                      'Public phone or email',
                      'Business address',
                      'Time zone',
                      'Default listing currency',
                      'Client welcome message',
                    ][i]
                  }
                </span>
                {k === 'zone' ? (
                  <select className={select} name={k} defaultValue={a.zone}>
                    {Array.from(
                      new Set([a.zone, 'UTC', ...Intl.supportedValuesOf('timeZone')]),
                    ).map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                ) : (
                  <Input
                    name={k}
                    defaultValue={a[k]}
                    required={k === 'company' || k === 'currency'}
                    pattern={k === 'currency' ? '[A-Z]{3}' : undefined}
                    maxLength={[90, 160, 240, 80, 3, 320][i]}
                  />
                )}
              </label>
            ),
          )}
          <Button type="submit" disabled={busy || blocked} className="w-fit">
            Save profile
          </Button>
        </form>
      )}
      {tab === 'Subscription' && (
        <>
          <section className={panel}>
            <h2 className="mb-4 font-semibold">Company usage</h2>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['Seats', u.seats, p.seats],
                  ['Offices', u.offices, p.branches],
                  ['Property units', u.units, p.units],
                  ['Storage (MB)', Math.ceil(u.bytes / 1048576), p.storage_mb],
                  ['NestAI this month', data.calls, p.ai],
                ] as const
              ).map(([label, n, limit]) => (
                <div key={label}>
                  <div className="mb-2 flex justify-between text-sm">
                    <span>{label}</span>
                    <span>
                      {n} / {limit}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className={
                        'h-full rounded-full ' + (n >= limit ? 'bg-amber-500' : 'bg-primary')
                      }
                      style={{ width: Math.min((n / limit) * 100, 100) + '%' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
          <div className="grid gap-4 lg:grid-cols-3">
            {plans.map((t) => (
              <section
                className={panel + ' space-y-4 ' + (a.tier === t.name ? 'border-primary' : '')}
                key={t.name}
              >
                <h2 className="font-semibold">
                  {t.name} {a.tier === t.name ? '· Current' : ''}
                </h2>
                <h3 className="text-xl font-bold">
                  {t.price ? money(t.price) + ' / month' : 'Custom pricing'}
                </h3>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  <li>
                    {t.seats} seats · {t.branches} offices
                  </li>
                  <li>
                    {t.units} units · {t.storage_mb / 1024} GB
                  </li>
                  <li>{t.ai} monthly NestAI requests</li>
                  {t.analytics && <li>Advanced analytics</li>}
                  {t.branding && <li>Client branding</li>}
                </ul>
                {t.price ? (
                  <Button
                    disabled={busy || !!unpaid}
                    variant={a.tier === t.name ? 'default' : 'outline'}
                    onClick={() => save('invoice', { tier: t.name })}
                  >
                    Request invoice
                  </Button>
                ) : (
                  <p className="text-sm">Contact the platform owner for a quote.</p>
                )}
              </section>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {unpaid
              ? 'An invoice is already open. Review Billing before requesting another.'
              : 'Changes take effect after payment verification. Downgrading may restrict new records when usage exceeds a limit.'}
          </p>
        </>
      )}
      {tab === 'Billing' && (
        <section className={panel + ' space-y-5'}>
          <h2 className="flex items-center gap-2 font-semibold">
            <ReceiptText />
            Invoices & payments
          </h2>
          <p className="text-sm text-muted-foreground">{data.instructions}</p>
          {!invoices.length && <p>No invoices yet. Choose a plan in Subscription.</p>}
          {invoices.map((i) => (
            <article key={i.id} className="space-y-3 border-t pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="mr-auto">
                  <b>
                    Invoice #{i.id} · {i.tier}
                  </b>
                  <p className="text-xs text-muted-foreground">
                    One month · Issued {date(i.issued)} {i.paid && ' · Paid ' + date(i.paid)}
                  </p>
                </div>
                <span className={pill(i.status)}>{i.status}</span>
                <b>{money(i.amount)}</b>
              </div>
              {i.reference && <p className="break-all text-sm">Reference · {i.reference}</p>}
              {i.status === 'issued' && (
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save('payment', {
                      invoice: i.id,
                      reference: new FormData(e.currentTarget).get('reference'),
                    });
                  }}
                >
                  <Input
                    className="min-w-0 flex-1"
                    name="reference"
                    required
                    minLength={4}
                    maxLength={100}
                    placeholder="Bank transfer reference"
                  />
                  <Button type="submit" disabled={busy}>
                    Submit for verification
                  </Button>
                </form>
              )}
            </article>
          ))}
        </section>
      )}
    </>
  );
}
