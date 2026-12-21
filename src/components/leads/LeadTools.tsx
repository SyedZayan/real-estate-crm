'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { createClient } from '@/lib/api/database';
import { crmService } from '@/lib/crm-service';
import { downloadLeads, parseLeads } from '@/lib/lead-csv';
import { LEAD_STAGES, type Lead } from '@/lib/types/crm';

type Signal = Lead & { score: string; inactive: boolean };
type Source = { source: string; total: number; booked: number; lost: number };
type Rep = { id: string; full_name: string; role: string; verified: boolean; projects: string[] };
const field = 'rounded-lg border bg-background px-3 py-2 text-sm';
const db = createClient();
export default function LeadTools({ close, changed }: { close: () => void; changed: () => void }) {
  const user = crmService.getCurrentUser(),
    admin = user.role === 'admin';
  const [tab, setTab] = useState('Open leads'),
    [page, setPage] = useState(0),
    [version, reload] = useState(0);
  const [items, setItems] = useState<Signal[]>([]),
    [sources, setSources] = useState<Source[]>([]),
    [reps, setReps] = useState<Rep[]>([]);
  const [ids, select] = useState<string[]>([]),
    [action, setAction] = useState(''),
    [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [batch, setBatch] = useState<ReturnType<typeof parseLeads>>([]);
  const visible = items.slice(0, 50),
    chosen = visible.filter((l) => ids.includes(l.id));
  function reset() {
    select([]);
    setAction('');
    setReason('');
    setError('');
    setItems([]);
    setLoading(true);
  }
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    async function load() {
      if (tab === 'Sources') {
        const result = await db
          .from('lead_sources')
          .select()
          .order('total', { ascending: false })
          .abortSignal(signal);
        if (result.error) throw Error();
        setSources(result.data);
      } else if (tab !== 'Import CSV') {
        let query = db
          .from('lead_signals')
          .select()
          .order('last_touch')
          .order('id')
          .range(page * 50, page * 50 + 50);
        if (tab === 'Recovery') query = query.eq('stage', 'Lost');
        else if (tab === 'Booked') query = query.eq('stage', 'Booked');
        else if (tab === 'Inactive') query = query.eq('inactive', true);
        else query = query.eq('is_open', true);
        const result = await query.abortSignal(signal);
        if (result.error) throw Error();
        setItems(result.data);
        if (admin) {
          const team = await db.rpc('team_members').abortSignal(signal);
          if (team.error) throw Error();
          setReps(
            team.data.filter((r: Rep) => r.role === 'sales_rep' && r.verified && r.projects.length),
          );
        }
      }
    }
    load()
      .catch(() => {
        if (!signal.aborted) setError('Unable to load lead tools. Refresh and retry.');
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, tab, admin, version]);
  async function apply() {
    if (busy) return;
    setBusy(true);
    setError('');
    const importing = tab === 'Import CSV';
    const result = importing
      ? await db.from('leads').insert(batch).select('id')
      : await db.rpc('bulk_leads', {
          rows: chosen.map(({ id, updated_at }) => ({ id, updated_at })),
          ...(action.startsWith('owner:') ? { owner: action.slice(6) } : { stage: action, reason }),
        });
    setBusy(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    toast.success(
      importing
        ? batch.length + (batch.length === 1 ? ' lead imported' : ' leads imported')
        : chosen.length + (chosen.length === 1 ? ' lead updated' : ' leads updated'),
    );
    setBatch([]);
    reset();
    setTab('Open leads');
    setPage(0);
    reload((n) => n + 1);
    changed();
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogTitle>Lead tools</DialogTitle>
        <DialogDescription>
          Review activity, recover lost opportunities and compare sources.
        </DialogDescription>
        <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
          {[
            'Open leads',
            'Inactive',
            'Recovery',
            'Booked',
            'Sources',
            ...(admin ? ['Import CSV'] : []),
          ].map((t) => (
            <Button
              key={t}
              size="sm"
              variant={tab === t ? 'default' : 'ghost'}
              aria-pressed={tab === t}
              disabled={busy}
              onClick={() => {
                if (t !== tab) {
                  reset();
                  setPage(0);
                  setTab(t);
                }
              }}
            >
              {t}
            </Button>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {loading ? (
          <p>Loading…</p>
        ) : tab === 'Sources' ? (
          <div className="divide-y">
            {sources.map((s) => (
              <div key={s.source} className="py-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>{s.source || 'Unknown'}</strong>
                  <span>
                    {s.total} leads · {s.booked} booked · {s.lost} lost ·{' '}
                    {Math.round((100 * s.booked) / s.total)}% booked
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary"
                    style={{ width: (100 * s.booked) / s.total + '%' }}
                  />
                </div>
              </div>
            ))}
            {!sources.length && 'No active leads.'}
          </div>
        ) : tab === 'Import CSV' ? (
          <div className="grid gap-4">
            <p>
              Import up to 100 new leads. Each gets a rep in rotation and a call in 24 hours. Blank
              source and currency default to Website and PKR. Source names accept lowercase and
              underscores, such as social_media. A duplicate phone or email cancels the whole batch.
            </p>
            <Button variant="outline" onClick={() => downloadLeads([])}>
              Download CSV template
            </Button>
            <input
              type="file"
              className={field}
              aria-label="Choose CSV"
              accept=".csv"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                setBatch([]);
                setError('');
                if (!file) return;
                setBusy(true);
                try {
                  if (file.size > 400000) throw Error('File exceeds 400 KB.');
                  setBatch(parseLeads(await file.text(), user.id));
                } catch (err) {
                  e.target.value = '';
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            />
            {batch.length > 0 && (
              <>
                <ul className="max-h-44 overflow-y-auto divide-y">
                  {batch.map((l, i) => (
                    <li key={i} className="py-2">
                      {l.first_name} {l.last_name} · {l.phone} · {l.source}
                    </li>
                  ))}
                </ul>
                <Button disabled={busy} onClick={apply}>
                  Import {batch.length} {batch.length === 1 ? 'lead' : 'leads'}
                </Button>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              Scores reflect stage, budget and activity. Seven days without activity flags an open
              lead as cold. Manual priority stays separate.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  disabled={!visible.length || busy}
                  checked={!!visible.length && chosen.length === visible.length}
                  onChange={(e) => select(e.target.checked ? visible.map((l) => l.id) : [])}
                />
                Select page ({visible.length})
              </label>
              <Button
                size="sm"
                variant="outline"
                disabled={!chosen.length}
                onClick={() => downloadLeads(chosen)}
              >
                Export selected ({chosen.length})
              </Button>
            </div>
            <div className="max-h-[38dvh] divide-y overflow-y-auto">
              {visible.map((l) => (
                <div key={l.id} className="flex items-center gap-3 py-3">
                  <input
                    aria-label={'Select ' + l.first_name + ' ' + l.last_name}
                    type="checkbox"
                    disabled={busy}
                    checked={ids.includes(l.id)}
                    onChange={(e) =>
                      select(e.target.checked ? [...ids, l.id] : ids.filter((i) => i !== l.id))
                    }
                  />
                  <Link className="min-w-0 flex-1 hover:underline" href={'/leads/' + l.id}>
                    <strong>
                      {l.first_name} {l.last_name}
                    </strong>
                    <div className="text-xs text-muted-foreground">
                      {l.stage} · {l.lost_reason || l.source} {l.inactive && ' · Inactive'}
                    </div>
                  </Link>
                  <span
                    className={
                      'rounded-full px-2 py-1 text-xs font-semibold ' +
                      (l.score === 'Hot'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : l.score === 'Warm'
                          ? 'bg-primary/10 text-primary'
                          : 'bg-muted text-muted-foreground')
                    }
                  >
                    {l.score}
                  </span>
                </div>
              ))}
              {!visible.length && !error && 'No leads in this view.'}
            </div>
            {admin && tab !== 'Booked' && chosen.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Bulk action"
                  className={field + ' flex-1'}
                  value={action}
                  disabled={busy}
                  onChange={(e) => setAction(e.target.value)}
                >
                  <option value="">Choose action</option>
                  <optgroup label="Move to stage">
                    {LEAD_STAGES.filter(
                      (t) => t !== 'Booked' && (tab !== 'Recovery' || t !== 'Lost'),
                    ).map((t) => (
                      <option key={t} value={t}>
                        Move to {t}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Assign to">
                    {[user, ...reps].map((r) => (
                      <option key={r.id} value={'owner:' + r.id}>
                        Assign to {r.full_name}
                      </option>
                    ))}
                  </optgroup>
                </select>
                {action === 'Lost' && (
                  <input
                    className={field}
                    placeholder="Lost reason"
                    maxLength={300}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                )}
                <Button
                  disabled={busy || !action || (action === 'Lost' && !reason.trim())}
                  onClick={apply}
                >
                  Apply to {chosen.length}
                </Button>
              </div>
            )}
            {(page > 0 || items.length > 50) && (
              <div className="flex justify-between">
                <Button
                  disabled={!page || busy}
                  onClick={() => {
                    reset();
                    setPage(page - 1);
                  }}
                >
                  Previous
                </Button>
                <Button
                  disabled={items.length <= 50 || busy}
                  onClick={() => {
                    reset();
                    setPage(page + 1);
                  }}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
