'use client';
import { crmService } from '@/lib/crm-service';
import { can } from '@/lib/permissions';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { History, Phone, Mail, MessageCircle } from 'lucide-react';
import { createClient } from '@/lib/api/database';

import { Button } from '@/components/ui/button';
import type { Lead } from '@/lib/types/crm';
import { toast } from 'sonner';

const PortalAccess = dynamic(() => import('./PortalAccess'));
const MessageComposer = dynamic(() => import('./MessageComposer'));

type EventRow = {
  id: number;
  event: string;
  actor_name: string | null;
  happened_at: string;
  changes: Record<string, string | [string | null, string | null]>;
};
function describe(key: string, value: string | [string | null, string | null]) {
  const label =
    key === 'assigned_to'
      ? 'Owner'
      : key.replaceAll('_', ' ').replace(/^./, (v) => v.toUpperCase());
  if ((key === 'message' || key === 'subject') && typeof value === 'string')
    return (
      <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {key === 'subject' ? 'Subject · ' : ''}
        {value}
      </span>
    );
  if (key === 'visit_outcome' && typeof value === 'string') return value;
  if (typeof value === 'string')
    return key === 'task'
      ? value
      : key === 'next_due'
        ? 'Rescheduled to ' + new Date(value).toLocaleString()
        : key === 'due'
          ? 'Due ' + new Date(value).toLocaleString()
          : label + ' changed';
  const empty = key === 'assigned_to' ? 'Unassigned' : '—';
  return label + ' · ' + (value[0] ?? empty) + ' → ' + (value[1] ?? empty);
}

function Entries({ id }: { id: string }) {
  const [rows, setRows] = useState<EventRow[]>([]);
  const [cursor, setCursor] = useState<number>();
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const client = createClient();
      if (!client) throw Error();
      let query = client
        .from('lead_activity')
        .select('id,actor_name,event,changes,happened_at')
        .eq('lead_id', id)
        .order('id', { ascending: false })
        .limit(16);
      if (cursor) query = query.lt('id', cursor);
      const { data, error } = await query.abortSignal(controller.signal);
      if (error) throw error;
      if (!controller.signal.aborted) {
        setRows((prev) => [...prev, ...(data.slice(0, 15) as EventRow[])]);
        setMore(data.length > 15);
      }
    }
    load()
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [id, cursor, retry]);
  return (
    <div className="border-t px-4 pb-4 text-xs">
      <ol className="divide-y">
        {rows.map((row) => (
          <li key={row.id} className="space-y-1 py-3">
            <div className="flex flex-wrap justify-between gap-1">
              <strong>{row.event}</strong>
              <time className="text-muted-foreground">
                {new Date(row.happened_at).toLocaleString()}
              </time>
            </div>
            <div className="font-medium text-primary">{row.actor_name || 'System'}</div>
            {Object.entries(row.changes).map(([k, v]) => (
              <p className="break-words text-muted-foreground" key={k}>
                {describe(k, v)}
              </p>
            ))}
          </li>
        ))}
      </ol>
      {busy ? (
        <p className="pt-3">Loading activity…</p>
      ) : failed ? (
        <p role="alert">
          History unavailable.{' '}
          <Button
            variant="ghost"
            onClick={() => {
              setBusy(true);
              setFailed(false);
              setRetry((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </p>
      ) : more ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setBusy(true);
            setCursor(rows[rows.length - 1].id);
          }}
        >
          Older activity
        </Button>
      ) : !rows.length ? (
        <p className="pt-3 text-muted-foreground">No activity recorded since tracking began.</p>
      ) : null}
    </div>
  );
}

export function LeadActivity({ lead }: { lead: Lead & { notes: { id: string }[] } }) {
  const [open, setOpen] = useState(false);
  const [portal, showPortal] = useState(false);
  const [version, refresh] = useState(0);
  const [channel, compose] = useState<'WhatsApp' | 'Email'>();
  async function log(channel: string) {
    const client = createClient();
    if (!client) return;
    const { error } = await client.rpc('log_lead_contact', { target: lead.id, channel });
    if (error) toast.error('Could not record the contact action.');
    else refresh((n) => n + 1);
  }
  return (
    <section className="min-w-0 rounded-xl border bg-card shadow-2xs">
      <div className="flex flex-wrap items-center gap-2 p-3">
        {!lead.archived_at && crmService.getCurrentUser()?.role === 'admin' && (
          <Button size="sm" variant="outline" onClick={() => showPortal(true)}>
            Customer portal
          </Button>
        )}
        {portal && (
          <PortalAccess
            lead={lead}
            close={() => showPortal(false)}
            refresh={() => refresh((n) => n + 1)}
          />
        )}
        {can('documents') && (
          <Link
            href={'/documents?kind=Lead&target=' + lead.id}
            prefetch={false}
            className="rounded-lg border px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            Documents
          </Link>
        )}
        {can('tasks') && !lead.archived_at && (
          <>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={
                <a
                  href={'tel:' + lead.phone.replace(/[^+0-9]/g, '')}
                  onClick={() => void log('Call')}
                />
              }
            >
              <Phone /> Call
            </Button>
            <Button variant="outline" size="sm" onClick={() => compose('WhatsApp')}>
              <MessageCircle />
              WhatsApp
            </Button>
            {lead.email && (
              <Button variant="outline" size="sm" onClick={() => compose('Email')}>
                <Mail />
                Email
              </Button>
            )}
            {channel && (
              <MessageComposer
                key={lead.id}
                channel={channel}
                lead={lead}
                close={() => compose(undefined)}
                refresh={() => refresh((n) => n + 1)}
              />
            )}
          </>
        )}
        <Button
          size="sm"
          className="ml-auto"
          variant="ghost"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <History size={16} />
          Activity history
        </Button>
      </div>
      {open && (
        <Entries
          key={lead.id + lead.updated_at + (lead.notes[0]?.id ?? '') + version}
          id={lead.id}
        />
      )}
    </section>
  );
}
