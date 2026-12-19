'use client';
import { useEffect, useState } from 'react';
import { Bell, Check, CheckCheck, CalendarClock, UserPlus, Building2, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

type Notice = {
  notice: string;
  title: string;
  person: string;
  at_time: string;
  unread: boolean;
  lead_id: string;
};
export function ReminderBell() {
  const [unreadOnly, filter] = useState(false);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<Notice[]>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const useNode = isNodeApiMode();
    const client = useNode ? null : createClient();
    if (!useNode && !client) return;
    let active = true,
      running = false;
    async function load() {
      if ((!useNode && !client) || document.hidden || running) return;
      running = true;
      if (useNode) {
        try {
          const res = await nodeApi.operations.listInbox();
          if (!active) return;
          setFailed(false);
          if (open) {
            const mapped = (res.items as Array<{
              notice: string;
              title: string;
              lead_id: string;
              due_at: string;
              unread: boolean;
            }>).map((item) => ({
              notice: item.notice,
              title: item.title,
              person: item.title.split(':')[0] || 'Lead',
              at_time: item.due_at,
              unread: item.unread,
              lead_id: item.lead_id,
            }));
            setItems(mapped);
          } else {
            setCount(res.unread_count);
          }
        } catch {
          if (active) setFailed(true);
        } finally {
          running = false;
        }
        return;
      }
      const { count, data, error } = open
        ? await client!
            .from('inbox')
            .select('*')
            .order('unread', { ascending: false })
            .order('at_time', { ascending: false })
            .order('notice')
            .limit(20)
        : await client!.from('inbox').select('notice', { head: true, count: 'exact' }).eq('unread', true);
      running = false;
      if (!active) return;
      setFailed(!!error);
      if (!error) {
        if (open) setItems(data as Notice[]);
        else setCount(count ?? 0);
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    window.addEventListener('crm-reminders', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('crm-reminders', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [open, revision]);
  async function read(rows: Notice[]) {
    if (saving) return;
    setSaving(true);
    if (isNodeApiMode()) {
      try {
        await Promise.all(
          rows.filter((n) => n.unread).map((n) => nodeApi.operations.markNoticeRead(n.notice)),
        );
        refresh((n) => n + 1);
      } catch {
        toast.error('Unable to mark notifications read.');
      } finally {
        setSaving(false);
      }
      return;
    }
    const result = await createClient()
      ?.from('notice_reads')
      .upsert(
        rows.filter((n) => n.unread).map((n) => ({ notice: n.notice })),
        { ignoreDuplicates: true },
      );
    setSaving(false);
    if (!result || result.error) toast.error('Unable to mark notifications read.');
    else refresh((n) => n + 1);
  }
  const visible = items?.filter((n) => !unreadOnly || n.unread);
  return (
    <>
      <Button
        aria-label="Notifications"
        size="icon"
        variant="outline"
        className="relative rounded-full"
        onClick={() => {
          filter(false);
          setItems(undefined);
          setOpen(true);
        }}
      >
        <Bell />
        {count > 0 && !failed && (
          <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] sm:max-w-[460px] flex flex-col gap-0 overflow-hidden rounded-2xl bg-card p-0 sm:p-0">
          <div className="flex items-center gap-3 px-5 pb-4 pt-5 pr-10">
            <span className="rounded-xl bg-primary/10 p-3 text-primary">
              <Bell size={20} />
            </span>
            <div>
              <DialogTitle className="text-lg">Notifications</DialogTitle>
              <DialogDescription className="text-xs">
                Assignments, bookings and reminders
              </DialogDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 pb-3">
            <div className="flex rounded-full bg-muted p-1">
              {['All', 'Unread'].map((s, i) => (
                <button
                  key={s}
                  aria-pressed={unreadOnly === !!i}
                  onClick={() => filter(!!i)}
                  className="rounded-full px-3 py-1.5 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-sm"
                >
                  {s}
                </button>
              ))}
            </div>
            {!!items?.some((n) => n.unread) && (
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => read(items)}>
                <CheckCheck />
                Mark displayed as read
              </Button>
            )}
          </div>
          <div className="min-h-0 max-h-[53dvh] divide-y overflow-y-auto">
            {failed || !createClient() ? (
              <div role="alert" className="p-6 text-center">
                Notifications unavailable.{' '}
                <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
                  Retry
                </Button>
              </div>
            ) : !visible ? (
              <div className="space-y-3 p-5" role="status" aria-label="Loading notifications">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 animate-pulse rounded-xl bg-muted" />
                ))}
              </div>
            ) : !visible.length ? (
              <div className="p-10 text-center">
                <CheckCheck className="mx-auto mb-3 text-primary" />
                <strong>You’re all caught up</strong>
                <p className="mt-1 text-xs text-muted-foreground">
                  Reminders appear 15 minutes before a task is due.
                </p>
              </div>
            ) : (
              visible.map((n) => {
                const visit = n.notice.startsWith('visit-');
                const task = visit || n.notice.startsWith('task-');
                const Icon = task ? CalendarClock : n.notice.startsWith('owner-') ? UserPlus : Building2;
                return (
                  <div
                    key={n.notice}
                    className={
                      'flex items-center gap-2 px-4 py-3 hover:bg-muted/60 ' +
                      (n.unread ? 'bg-primary/5' : '')
                    }
                  >
                    <Link
                      href={visit ? '/visits?at=' + encodeURIComponent(n.at_time) : '/leads/' + n.lead_id}
                      className="flex min-w-0 flex-1 items-center gap-3"
                      onClick={() => setOpen(false)}
                    >
                      <span
                        className={
                          'shrink-0 rounded-xl p-2.5 ' +
                          (task
                            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            : 'bg-primary/10 text-primary')
                        }
                      >
                        <Icon size={18} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          {n.unread && <span className="size-2 rounded-full bg-primary" />}
                          {n.title}
                        </div>
                        <strong className="block truncate text-sm">{n.person}</strong>
                        <time className="text-xs text-muted-foreground">
                          {new Date(n.at_time).toLocaleString(undefined, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </time>
                      </div>
                    </Link>
                    {n.unread && (
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Mark read"
                        aria-label="Mark read"
                        disabled={saving}
                        onClick={() => read([n])}
                      >
                        <Check />
                      </Button>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <Link
            className="flex items-center justify-between border-t px-5 py-4 text-sm font-semibold text-primary hover:bg-muted"
            href="/follow-ups"
            onClick={() => setOpen(false)}
          >
            View follow-ups <ArrowRight size={16} />
          </Link>
        </DialogContent>
      </Dialog>
    </>
  );
}
