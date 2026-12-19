'use client';
import { useEffect, useState } from 'react';
import { History, Phone, Mail, MessageCircle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import type { Lead } from '@/lib/types/crm';
import { toast } from 'sonner';

type EventRow = {
  id: number;
  event: string;
  actor_name: string | null;
  happened_at: string;
  changes: Record<string, string | [string | null, string | null]>;
};
function describe(key: string, value: string | [string | null, string | null]) {
  const label =
    key === 'assigned_to' ? 'Owner' : key.replaceAll('_', ' ').replace(/^./, (v) => v.toUpperCase());
  if (key === 'visit_outcome' && typeof value === 'string') return value;
  if (typeof value === 'string')
    return key==='task'?value:key==='next_due'?'Rescheduled to '+new Date(value).toLocaleString():key === 'due' ? 'Due ' + new Date(value).toLocaleString() : label + ' changed';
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
      if (isNodeApiMode()) {
        const data = await nodeApi.leads.listActivity(id);
        if (!controller.signal.aborted) {
          setRows(data as EventRow[]);
          setMore(false);
        }
        return;
      }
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
              <time className="text-muted-foreground">{new Date(row.happened_at).toLocaleString()}</time>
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
  const [version, refresh] = useState(0);
  const digits = lead.phone
    .replace(/\D/g, '')
    .replace(/^00/, '')
    .replace(/^0(?=3\d{9}$)/, '92');
  const links = [
    { label: 'Call', href: 'tel:' + lead.phone.replace(/[^+0-9]/g, ''), Icon: Phone },
    { label: 'WhatsApp', href: digits ? 'https://wa.me/' + digits : '', Icon: MessageCircle },
    {
      label: 'Email',
      href: lead.email ? 'mailto:' + encodeURIComponent(lead.email).replace('%40', '@') : '',
      Icon: Mail,
    },
  ];
  async function log(channel: string) {
    if (isNodeApiMode()) {
      const mapped = channel.toLowerCase() as 'call' | 'whatsapp' | 'email' | 'sms';
      try {
        await nodeApi.leads.logContact(lead.id, mapped);
        refresh((n) => n + 1);
      } catch {
        toast.error('Could not record the contact action.');
      }
      return;
    }
    const client = createClient();
    if (!client) return;
    const { error } = await client.rpc('log_lead_contact', { target: lead.id, channel });
    if (error) toast.error('Could not record the contact action.');
    else refresh((n) => n + 1);
  }
  return (
    <section className="min-w-0 rounded-xl border bg-card shadow-2xs">
      <div className="flex flex-wrap items-center gap-2 p-3">
        {!lead.archived_at &&
          links
            .filter((l) => l.href)
            .map(({ label, href, Icon }) => (
              <a
                key={label}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-muted"
                target={label === 'WhatsApp' ? '_blank' : undefined}
                rel="noreferrer"
                href={href}
                onClick={() => void log(label)}
              >
                <Icon size={15} />
                {label}
              </a>
            ))}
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
        <Entries key={lead.id + lead.updated_at + (lead.notes[0]?.id ?? '') + version} id={lead.id} />
      )}
    </section>
  );
}
