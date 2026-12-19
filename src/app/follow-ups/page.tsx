'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Clock, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogTitle, DialogDescription, DialogContent } from '@/components/ui/dialog';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { toast } from 'sonner';

type Task = {
  id: string;
  lead_id: string;
  first_name: string;
  last_name: string;
  note: string;
  task_type: string;
  follow_up_date: string;
  completed_at: string | null;
};
const tabs = ['Overdue', 'Today', 'Upcoming', 'Calendar', 'Completed'];
const local = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const size = 25;
export default function FollowUps() {
  const [asOf,setAsOf]=useState(()=>Date.now());
  const [tab, setTab] = useState('Today');
  const [day, setDay] = useState(() => local(new Date()).slice(0, 10));
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Task[]>();
  const [error, setError] = useState(false);
  const [revision, refresh] = useState(0);
  const [dialog, setDialog] = useState<{ task: Task; move: boolean }>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) refresh((r) => r + 1);
    };
    const timer = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (isNodeApiMode()) {
        const items = (await nodeApi.operations.listFollowUps()) as Array<{
          id: string;
          lead_id: string;
          note: string;
          task_type: string | null;
          follow_up_date: string | null;
          completed_at: string | null;
          lead: { first_name: string; last_name: string; phone: string; stage: string };
        }>;
        const now = new Date();
        const start = tab === 'Calendar' ? new Date(day + 'T00:00') : new Date();
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setDate(start.getDate() + 1);
        const done = tab === 'Completed';
        const filtered = items.filter((item) => {
          if (kind && item.task_type !== kind) return false;
          if (done) return Boolean(item.completed_at);
          if (item.completed_at || !item.follow_up_date) return false;
          const t = new Date(item.follow_up_date).getTime();
          if (tab === 'Overdue') return t < now.getTime();
          if (tab === 'Upcoming') return t >= end.getTime();
          return t >= start.getTime() && t < end.getTime();
        });
        if (!controller.signal.aborted) {
          setAsOf(now.getTime());
          setRows(
            filtered.map((item) => ({
              id: item.id,
              lead_id: item.lead_id,
              note: item.note,
              task_type: item.task_type ?? 'Follow-up',
              follow_up_date: item.follow_up_date ?? '',
              completed_at: item.completed_at,
              person: `${item.lead.first_name} ${item.lead.last_name}`.trim(),
              phone: item.lead.phone,
              stage: item.lead.stage,
            })) as never,
          );
          setError(false);
        }
        return;
      }
      const client = createClient();
      if (!client) throw Error();
      const now = new Date();
      const start = tab === 'Calendar' ? new Date(day + 'T00:00') : new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(start.getDate() + 1);
      const done = tab === 'Completed';
      let q = client.from('follow_up_queue').select('*');
      if (kind) q = q.eq('task_type', kind);
      if (done) q = q.not('completed_at', 'is', null);
      else {
        q = q.is('completed_at', null);
        if (tab === 'Overdue') q = q.lt('follow_up_date', now.toISOString());
        else if (tab === 'Upcoming') q = q.gte('follow_up_date', end.toISOString());
        else q = q.gte('follow_up_date', start.toISOString()).lt('follow_up_date', end.toISOString());
      }
      const { data, error } = await q
        .order(done ? 'completed_at' : 'follow_up_date', { ascending: !done })
        .order('id')
        .range(page * size, page * size + size)
        .abortSignal(controller.signal);
      if (error) throw error;
      if (!controller.signal.aborted) {
        setAsOf(now.getTime());
        setRows(data);
        setError(false);
      }
    }
    load().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [day, tab, page, kind, revision]);
  function restart() {
    setRows(undefined);
    setPage(0);
    setError(false);
    refresh((r) => r + 1);
  }
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dialog || saving) return;
    const { task, move } = dialog;
    const due = move ? new Date(String(new FormData(e.currentTarget).get('due'))) : null;
    if (due && !(due.getTime() > Date.now())) return toast.error('Choose a future time.');
    setSaving(true);
    if (isNodeApiMode()) {
      try {
        await nodeApi.operations.updateFollowUp(task.id, {
          expected_follow_up_date: task.follow_up_date,
          next_follow_up_date: due?.toISOString() ?? null,
          is_completed: !move,
        });
        toast.success(move ? 'Follow-up rescheduled' : 'Follow-up completed');
        setDialog(undefined);
        restart();
        window.dispatchEvent(new Event('crm-reminders'));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to update follow-up.');
        refresh((r) => r + 1);
      } finally {
        setSaving(false);
      }
      return;
    }
    const result = await createClient()?.rpc('change_follow_up', {
      task: task.id,
      expected: task.follow_up_date,
      next_due: due?.toISOString() ?? null,
    });
    setSaving(false);
    if (!result || result.error) {
      toast.error(
        result?.error?.code === 'P0001' ? result.error.message : 'Unable to update follow-up.',
      );
      refresh((r) => r + 1);
      return;
    }
    toast.success(move ? 'Follow-up rescheduled' : 'Follow-up completed');
    setDialog(undefined);
    restart();
    window.dispatchEvent(new Event('crm-reminders'));
  }
  function shift(days: number) {
    const d = new Date(day + 'T12:00');
    d.setDate(d.getDate() + days);
    setDay(local(d).slice(0, 10));
    restart();
  }
  return (
    <DashboardShell
      title="Follow-ups"
      subtitle="Schedule a call, meeting or site visit from a lead’s profile."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3">
          {tabs.map((t) => (
            <Button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t);
                restart();
              }}
              size="sm"
              variant={tab === t ? 'default' : 'ghost'}
            >
              {t === 'Calendar' && <CalendarDays />}
              {t}
            </Button>
          ))}
          <select
            aria-label="Type"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              restart();
            }}
            className="ml-auto rounded-lg border bg-card p-2 text-xs"
          >
            <option value="">All types</option>
            {['Call', 'Meeting', 'Site visit', 'Follow-up'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        {tab === 'Calendar' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="icon" aria-label="Previous day" variant="outline" onClick={() => shift(-1)}>
              <ChevronLeft />
            </Button>
            <Input
              className="w-auto"
              type="date"
              aria-label="Calendar date"
              value={day}
              onChange={(e) => {
                if (e.target.value) {
                  setDay(e.target.value);
                  restart();
                }
              }}
            />
            <Button size="icon" aria-label="Next day" variant="outline" onClick={() => shift(1)}>
              <ChevronRight />
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Local time ·{' '}
            {tab === 'Today'
              ? 'All tasks due today, including overdue tasks'
              : tab === 'Upcoming'
                ? 'Starting tomorrow'
                : tab === 'Calendar'
                  ? 'Open tasks on the selected day'
                  : tab}
          </p>
          <Link className="text-sm font-medium text-primary" href="/leads">
            Open leads →
          </Link>
        </div>
        <div className="divide-y overflow-hidden rounded-2xl border bg-card">
          {error ? (
            <div className="p-6 text-sm" role="alert">
              Follow-ups unavailable. Check connection and migration 012.{' '}
              <Button variant="outline" onClick={restart}>
                Retry
              </Button>
            </div>
          ) : !rows ? (
            <p className="p-8 text-sm">Loading follow-ups…</p>
          ) : !rows.length ? (
            <p className="p-10 text-center text-sm text-muted-foreground">No follow-ups in this view.</p>
          ) : (
            rows.slice(0, size).map((t) => (
              <article key={t.id} className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
                <div className="w-40 text-xs">
                  <span className="inline-block rounded-full bg-primary/10 px-2 py-1 font-semibold text-primary">
                    {t.task_type}
                  </span>
                  <div
                    className={
                      'mt-2 flex items-center gap-1 ' +
                      (!t.completed_at && Date.parse(t.follow_up_date) < asOf
                        ? 'text-destructive'
                        : 'text-muted-foreground')
                    }
                  >
                    <Clock size={14} />
                    {new Date(t.follow_up_date).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </div>
                </div>
                <div className="min-w-0 flex-[1_1_200px]">
                  <Link className="font-semibold hover:underline" href={'/leads/' + t.lead_id}>
                    {t.first_name} {t.last_name}
                  </Link>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    {t.note}
                  </p>
                </div>
                {t.completed_at ? (
                  <span className="text-xs text-muted-foreground">
                    Completed {new Date(t.completed_at).toLocaleString()}
                  </span>
                ) : (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDialog({ task: t, move: true })}
                    >
                      Reschedule
                    </Button>
                    <Button size="sm" onClick={() => setDialog({ task: t, move: false })}>
                      <Check />
                      Complete
                    </Button>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
        {!!rows && (page > 0 || rows.length > size) && (
          <div className="flex justify-end gap-2">
            <Button disabled={!page} variant="outline" onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button disabled={rows.length <= size} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        )}
      </div>
      {dialog && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v && !saving) setDialog(undefined);
          }}
        >
          <DialogContent>
            <DialogTitle>{dialog.move ? 'Reschedule' : 'Complete'} follow-up</DialogTitle>
            <DialogDescription>
              {dialog.task.task_type} · {dialog.task.first_name} {dialog.task.last_name} ·{' '}
              {new Date(dialog.task.follow_up_date).toLocaleString()}
            </DialogDescription>
            <form onSubmit={save} className="space-y-4">
              {dialog.move && (
                <Input aria-label="New local date and time" type="datetime-local" name="due" required />
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setDialog(undefined)}
                >
                  Cancel
                </Button>
                <Button disabled={saving} type="submit">
                  {saving ? 'Saving…' : 'Confirm'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </DashboardShell>
  );
}
