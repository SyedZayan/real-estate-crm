'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus, MapPin, CalendarDays } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { crmService } from '@/lib/crm-service';
import { field, panel, local, useRows, searchText } from '@/components/operations/queries';
import { toast } from 'sonner';

type Visit = {
  id: string;
  lead_id: string;
  unit_id: string;
  agent: string;
  agent_name: string;
  starts: string;
  minutes: number;
  location: string;
  status: string;
  outcome: string;
  revision: number;
  listing: string;
  person: string;
};
type Option = {
  id: string;
  assigned_to: string | null;
  first_name?: string;
  last_name?: string;
  listing_name?: string;
  unit_number?: string;
};
const dateKey = (d: Date) => local(d).slice(0, 10);
const dayAt = (s: string) => new Date(s + 'T00:00');
function Picker({
  lead,
  value,
  choose,
}: {
  lead: boolean;
  value?: Option;
  choose: (v?: Option) => void;
}) {
  const [term, set] = useState('');
  const q = searchText(term);
  const options = useRows<Option>(
    String(lead) + q,
    (db) => {
      const query = lead
        ? db
            .from('leads')
            .select('id,first_name,last_name,assigned_to')
            .is('archived_at', null)
            .order('first_name')
        : db
            .from('units')
            .select('id,unit_number,listing_name,assigned_to')
            .eq('status', 'Available')
            .order('unit_number');
      if (q)
        query.or(
          (lead ? 'first_name,last_name' : 'listing_name,unit_number')
            .split(',')
            .map((k) => k + '.ilike.*' + q + '*')
            .join(','),
        );
      return query.limit(30);
    },
    220,
  );
  const label = lead ? 'Lead' : 'Available property';
  const name = (o: Option) =>
    lead
      ? o.first_name + ' ' + o.last_name
      : [o.listing_name, o.unit_number].filter(Boolean).join(' · ');
  return (
    <div className="space-y-1">
      {label}
      {value ? (
        <Button
          type="button"
          variant="outline"
          className="w-full justify-between"
          onClick={() => choose(undefined)}
        >
          <span className="truncate">{name(value)}</span>Change
        </Button>
      ) : (
        <>
          <Input
            aria-label={'Search ' + label}
            placeholder={lead ? 'Search by first or last name' : 'Search listing or unit number'}
            value={term}
            onChange={(e) => set(e.target.value)}
          />
          <select
            required
            aria-label={label}
            className={field}
            value=""
            onChange={(e) => choose(options?.find((o) => o.id === e.target.value))}
          >
            <option value="">
              {options === null
                ? 'Could not load options'
                : !options
                  ? 'Searching…'
                  : options.length
                    ? 'Select ' + label.toLowerCase()
                    : 'No matches'}
            </option>
            {options?.map((o) => (
              <option key={o.id} value={o.id}>
                {name(o)}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
}
function Editor({
  visit: v,
  day,
  close,
}: {
  visit?: Visit;
  day: string;
  close: (date?: string) => void;
}) {
  const [lead, setLead] = useState<Option>(),
    [unit, setUnit] = useState<Option>();
  const [status, setStatus] = useState('Scheduled'),
    [busy, setBusy] = useState(false);
  const me = crmService.getCurrentUser();
  const agents = useRows<{ rep_id: string; rep_name: string }>('agents', (db) =>
    db.rpc('listing_reps'),
  );
  const owner = v?.agent ?? (lead?.assigned_to === unit?.assigned_to ? lead?.assigned_to : null);
  const agent = agents?.find((a) => a.rep_id === owner);
  const schedule = status === 'Scheduled';
  const [initial] = useState(() =>
    v
      ? local(new Date(v.starts))
      : [day + 'T10:00', local(new Date(Date.now() + 3600000))].sort().pop(),
  );
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const starts = schedule ? new Date(String(form.get('starts'))).toISOString() : v!.starts;
    setBusy(true);
    try {
      if (isNodeApiMode()) {
        if (v?.id) {
          await nodeApi.operations.updateVisit(v.id, {
            expected_revision: v.revision,
            agent: schedule ? String(form.get('host')) : v.agent,
            starts,
            minutes: schedule ? Number(form.get('minutes')) : v.minutes,
            location: schedule ? String(form.get('point')).trim() : v.location,
            status,
            outcome: form.get('result') ? String(form.get('result')) : null,
          });
        } else {
          await nodeApi.operations.scheduleVisit({
            lead_id: lead?.id,
            unit_id: unit?.id,
            agent: String(form.get('host')),
            starts,
            minutes: Number(form.get('minutes')),
            location: String(form.get('point')).trim(),
          });
        }
        toast.success('Visit saved');
        close(true);
        return;
      }
      const { error } = await createClient()!.rpc('save_visit', {
        buyer: v?.lead_id ?? lead?.id,
        property_id: v?.unit_id ?? unit?.id,
        host: schedule ? form.get('host') : v!.agent,
        appointment: starts,
        duration_minutes: schedule ? Number(form.get('minutes')) : v!.minutes,
        meeting_point: schedule ? String(form.get('point')).trim() : v!.location,
        visit_status: status,
        result: form.get('result'),
        visit_id: v?.id ?? null,
        expected: v?.revision ?? null,
      });
      if (error) {
        toast.error(
          error.message.startsWith('Time conflict')
            ? error.message
            : error.message.startsWith('Enter an outcome')
              ? error.message
              : 'Check availability, agent access and time. Refresh if this visit changed.',
        );
        return;
      }
      toast.success('Visit saved');
      close(dateKey(new Date(starts)));
    } catch {
      toast.error('Could not save visit');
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogTitle>{v ? 'Manage visit' : 'Schedule a site visit'}</DialogTitle>
        <DialogDescription>
          {v
            ? v.person + ' · ' + v.listing
            : 'Choose an active lead and available property. Times use your device time zone.'}
        </DialogDescription>
        <form onSubmit={save} className="grid min-w-0 gap-4 text-sm">
          {v ? (
            <label>
              Visit status
              <select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
                {['Scheduled', 'Completed', 'No show', 'Cancelled'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <Picker lead value={lead} choose={setLead} />
              <Picker lead={false} value={unit} choose={setUnit} />
            </>
          )}
          {schedule ? (
            <>
              <label>
                Assigned agent
                <select className={field} key={owner} name="host" defaultValue={v?.agent ?? me.id}>
                  <option value={me.id}>Me · {me.full_name}</option>
                  {owner && owner !== me.id && (agent || v) && (
                    <option value={owner}>{agent?.rep_name ?? v?.agent_name}</option>
                  )}
                </select>
                {me.role === 'admin' && (
                  <span className="text-xs text-muted-foreground">
                    Reps must be assigned to both the lead and unit.
                  </span>
                )}
              </label>
              <label className="min-w-0">
                Start time
                <input
                  required
                  type="datetime-local"
                  name="starts"
                  className={field}
                  defaultValue={initial}
                />
              </label>
              <label>
                Duration
                <select name="minutes" className={field} defaultValue={v?.minutes ?? 60}>
                  {[30, 60, 90, 120].map((n) => (
                    <option key={n} value={n}>
                      {n} minutes
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Meeting point
                <Input
                  required
                  name="point"
                  maxLength={180}
                  placeholder="Building entrance or address"
                  defaultValue={v?.location}
                />
              </label>
            </>
          ) : (
            <label>
              Outcome or reason
              <textarea
                className={field}
                required
                name="result"
                maxLength={800}
                rows={4}
                placeholder="Record feedback and the agreed next step"
              />
            </label>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : v ? 'Save changes' : 'Schedule visit'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Visits() {
  const [day, setDay] = useState(() => dateKey(new Date())),
    [edit, setEdit] = useState<Visit | null>(),
    [revision, refresh] = useState(0),
    [page, setPage] = useState(0);
  const [agenda, setAgenda] = useState(false);
  useEffect(() => {
    const at = new URLSearchParams(location.search).get('at');
    if (at && Number.isFinite(Date.parse(at))) queueMicrotask(() => setDay(dateKey(new Date(at))));
  }, []);
  const first = dayAt(day.slice(0, 7) + '-01'),
    year = first.getFullYear(),
    month = first.getMonth();
  const key = (n: number) => dateKey(new Date(year, month, n));
  const counts = useRows<{ day: string; total: number }>(key(1) + revision, (db) =>
    db.rpc('visit_counts', {
      first_day: key(1),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  );
  const rows = useRows<Visit>([day, revision, page, agenda].join('/'), (db) => {
    const query = db
      .from('visit_calendar')
      .select('*')
      .order('starts')
      .order('id')
      .range(page * 15, page * 15 + 15);
    return agenda
      ? query.eq('status', 'Scheduled').gte('starts', new Date().toISOString())
      : query
          .gte('starts', dayAt(day).toISOString())
          .lt('starts', dayAt(key(dayAt(day).getDate() + 1)).toISOString());
  });
  function go(d: string) {
    setPage(0);
    setDay(d);
    setAgenda(false);
  }
  const today = dateKey(new Date());
  return (
    <DashboardShell
      title="Site Visits"
      subtitle="Plan viewings, coordinate agents and record client feedback."
    >
      <div className="flex flex-wrap gap-2 mb-5">
        <Button variant={agenda ? 'outline' : 'default'} onClick={() => go(today)}>
          Today
        </Button>
        <Button
          variant={agenda ? 'default' : 'outline'}
          onClick={() => {
            setPage(0);
            setAgenda(true);
          }}
        >
          Upcoming
        </Button>
        <Button className="sm:ml-auto" onClick={() => setEdit(null)}>
          <Plus />
          Schedule visit
        </Button>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(320px,2fr)_3fr]">
        <section className={panel}>
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              aria-label="Previous month"
              onClick={() => go(dateKey(new Date(year, month - 1, 1)))}
            >
              <ChevronLeft />
            </Button>
            <h2 className="font-semibold">
              {first.toLocaleDateString('en', { month: 'long', year: 'numeric' })}
            </h2>
            <Button
              variant="ghost"
              aria-label="Next month"
              onClick={() => go(dateKey(new Date(year, month + 1, 1)))}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1 text-center text-sm">
            {'Su Mo Tu We Th Fr Sa'.split(' ').map((s) => (
              <span className="text-xs text-muted-foreground" key={s}>
                {s}
              </span>
            ))}
            {Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
              const d = key(i + 1),
                total = counts?.find((r) => r.day === d)?.total;
              return (
                <button
                  key={d}
                  style={i ? undefined : { gridColumnStart: first.getDay() + 1 }}
                  aria-label={d + ' · ' + (total ?? 0) + ' visits'}
                  aria-pressed={!agenda && d === day}
                  className={
                    'flex h-14 flex-col items-center justify-center rounded-xl hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground ' +
                    (d === today ? 'ring-1 ring-primary' : '')
                  }
                  onClick={() => go(d)}
                >
                  {i + 1}
                  <span className="text-[10px] font-bold h-3">{total ? '● ' + total : ''}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
            {counts === null ? 'Counts unavailable' : 'Counts exclude cancellations'} ·{' '}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}
          </p>
        </section>
        <section className={panel}>
          <h2 className="flex items-center gap-2 font-semibold mb-4">
            <CalendarDays size={18} />
            {agenda
              ? 'Upcoming visits'
              : dayAt(day).toLocaleDateString('en', { dateStyle: 'full' })}
          </h2>
          {rows === null ? (
            <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
              Visits unavailable · Retry
            </Button>
          ) : !rows ? (
            'Loading visits…'
          ) : !rows.length ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No visits scheduled.</p>
          ) : (
            rows.slice(0, 15).map((v) => (
              <article key={v.id} className="border-t py-4 space-y-2 text-sm break-words">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>
                    {new Date(v.starts).toLocaleString('en', {
                      dateStyle: agenda ? 'medium' : undefined,
                      timeStyle: 'short',
                    })}{' '}
                    · {v.minutes} min
                  </strong>
                  <span className="rounded-full bg-primary/10 px-3 py-1 text-xs">{v.status}</span>
                </div>
                <Link className="font-semibold hover:underline" href={'/leads/' + v.lead_id}>
                  {v.person}
                </Link>{' '}
                · {v.listing}
                <p className="text-muted-foreground">
                  <MapPin size={14} className="inline" /> {v.location} · {v.agent_name}
                </p>
                {v.outcome && <p>{v.outcome}</p>}
                {v.status === 'Scheduled' && (
                  <Button variant="outline" size="sm" onClick={() => setEdit(v)}>
                    Manage visit
                  </Button>
                )}
              </article>
            ))
          )}
          <div className="flex justify-between">
            {page > 0 && (
              <Button variant="outline" onClick={() => setPage(page - 1)}>
                Previous
              </Button>
            )}
            {rows && rows.length > 15 && (
              <Button className="ml-auto" variant="outline" onClick={() => setPage(page + 1)}>
                Next
              </Button>
            )}
          </div>
        </section>
      </div>
      {edit !== undefined && (
        <Editor
          visit={edit ?? undefined}
          day={agenda ? today : day}
          close={(d) => {
            setEdit(undefined);
            if (d) {
              go(d);
              refresh((n) => n + 1);
            }
          }}
        />
      )}
    </DashboardShell>
  );
}
