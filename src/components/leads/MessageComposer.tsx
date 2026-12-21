'use client';
import {workspaceQuery} from '@/lib/api/client';
import {can} from '@/lib/permissions';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogDescription, DialogContent } from '@/components/ui/dialog';
import { createClient } from '@/lib/api/database';
import type { Lead } from '@/lib/types/crm';

type Template = { name: string; subject: string; body: string };
type Channel = 'WhatsApp' | 'Email';
const db = createClient();
const field = 'mt-1 w-full rounded-lg border bg-background p-2 text-sm font-normal';
export default function MessageComposer({
  lead,
  channel,
  close,
  refresh,
}: {
  lead: Lead;
  channel: Channel;
  close: () => void;
  refresh: () => void;
}) {
  const greeting = 'Hello ' + lead.first_name + ', ';
  const initial = {
    name: 'Follow-up',
    subject: 'Your property search',
    body:
      greeting +
      'are you still looking for ' +
      (lead.preferred_type || 'a property') +
      (lead.locality ? ' in ' + lead.locality : '') +
      '? I can send you available options or schedule a visit.',
  };
  const [templates, setTemplates] = useState<Template[]>([
    initial,
    {
      name: 'Introduction',
      subject: 'Property requirements',
      body:
        greeting +
        'thank you for your enquiry. Which areas and budget should I focus on for your shortlist?',
    },
    {
      name: 'Reconnect',
      subject: 'Updated property options',
      body:
        greeting +
        'would you like to revisit your property search? Let me know if your requirements have changed.',
    },
    { name: 'Blank', subject: '', body: '' },
  ]);
  const [choice, choose] = useState(0),
    [body, setBody] = useState(initial.body),
    [subject, setSubject] = useState(initial.subject);
  const [busy, setBusy] = useState(false),
    [warning, setWarning] = useState(''),
    [opened, setOpened] = useState(false);
  const [incoming, setIncoming] = useState(false);
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    async function load() {
      const now = new Date().toISOString();
      const [visits, bills, links] = await Promise.all([
        db
          .from('visit_calendar')
          .select('starts,listing')
          .eq('lead_id', lead.id)
          .eq('status', 'Scheduled')
          .gt('starts', now)
          .order('starts')
          .limit(5)
          .abortSignal(signal),
        !can('ledger')?{data:[],error:null}:db
          .from('payment_alerts')
          .select()
          .eq('lead_id', lead.id)
          .order('due')
          .limit(5)
          .abortSignal(signal),
        !can('share')?{data:[],error:null}:db
          .from('client_shares')
          .select('token,title,expires_at')
          .is('revoked_at', null)
          .gt('expires_at', now)
          .order('created_at', { ascending: false })
          .limit(25)
          .abortSignal(signal),
      ]);
      if (signal.aborted) return;
      if (visits.error || bills.error || links.error)
        setWarning('Some reminder or brochure templates could not load.');
      const extras: Template[] = [];
      for (const v of visits.data ?? []) {
        const when = new Date(v.starts).toLocaleString(undefined, {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        extras.push({
          name: 'Visit · ' + v.listing + ' · ' + when,
          subject: 'Site visit reminder',
          body:
            greeting +
            'your visit to ' +
            v.listing +
            ' is scheduled for ' +
            when +
            '. Please confirm if this time still works for you.',
        });
      }
      for (const b of bills.data ?? []) {
        extras.push({
          name: 'Payment · ' + b.listing + ' · ' + b.due,
          subject: 'Installment reminder',
          body:
            greeting +
            'installment ' +
            b.seq +
            ' for ' +
            b.listing +
            ' has an outstanding balance of ' +
            b.currency +
            ' ' +
            Number(b.balance).toLocaleString('en-US', { minimumFractionDigits: 2 }) +
            '. The due date is ' +
            b.due +
            '. Please contact me if you have any questions.',
        });
      }
      for (const l of links.data ?? []) {
        extras.push({
          name: 'Brochure · ' + l.title + ' · ' + l.token.slice(-5),
          subject: l.title,
          body:
            greeting +
            'here is your property shortlist and printable brochure for ' +
            l.title +
            ': ' +
            location.origin +
            '/share/' +
            l.token + workspaceQuery() +
            '\nThis link expires on ' +
            new Date(l.expires_at).toLocaleDateString() +
            '.',
        });
      }
      setTemplates((prev) => [...prev.slice(0, 4), ...extras]);
    }
    void load();
    return () => controller.abort();
  }, [lead.id, greeting]);
  const digits = lead.phone
    .replace(/\D/g, '')
    .replace(/^00/, '')
    .replace(/^0(?=3\d{9}$)/, '92');
  const mail = channel === 'Email';
  const href = mail
    ? 'https://mail.google.com/mail/?' +
      new URLSearchParams({ view: 'cm', fs: '1', to: lead.email || '', su: subject, body })
    : 'https://wa.me/' + digits + '?text=' + encodeURIComponent(body);
  const valid = !!body.trim() && !busy;
  async function record(delivery: string) {
    setBusy(true);
    const result = await db.rpc('log_message', {
      target: lead.id,
      channel,
      body,
      subject_line: mail ? subject : '',
      delivery,
    });
    setBusy(false);
    if (result.error) {
      toast.error('Could not save this message to activity history.');
      return;
    }
    refresh();
    if (delivery !== 'draft opened') {
      toast.success('Message recorded');
      close();
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>
          {channel} · {lead.first_name} {lead.last_name}
        </DialogTitle>
        <DialogDescription>{mail ? lead.email : '+' + digits}</DialogDescription>
        <div className="flex gap-2">
          {['Compose', 'Log reply'].map((t, i) => (
            <Button
              key={t}
              size="sm"
              variant={incoming === !!i ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => {
                if (incoming === !!i) return;
                setIncoming(!!i);
                setOpened(false);
                choose(3);
                setBody('');
                setSubject('');
              }}
            >
              {t}
            </Button>
          ))}
        </div>
        {!incoming && (
          <label className="font-medium">
            Template
            <select
              className={field}
              value={choice}
              disabled={busy}
              onChange={(e) => {
                const i = Number(e.target.value);
                choose(i);
                setBody(templates[i].body);
                setSubject(templates[i].subject.slice(0, 120));
                setOpened(false);
              }}
            >
              {templates.map((t, i) => (
                <option key={i} value={i}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {warning && (
          <p role="alert" className="text-xs text-muted-foreground">
            {warning}
          </p>
        )}
        {mail && (
          <label className="font-medium">
            Subject
            <input
              className={field}
              maxLength={120}
              disabled={busy}
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
                setOpened(false);
              }}
            />
          </label>
        )}
        <label className="font-medium">
          Message
          <textarea
            className={field + ' resize-y'}
            rows={6}
            maxLength={1500}
            disabled={busy}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              setOpened(false);
            }}
          />
        </label>
        {incoming ? (
          <Button disabled={!valid} onClick={() => record('received')}>
            Save reply
          </Button>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              Check the recipient and any shared links. Send in {mail ? 'Gmail' : 'WhatsApp'}, then
              return to mark it sent. Drafts and replies are saved in activity history.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {opened && (
                <Button variant="outline" disabled={!valid} onClick={() => record('marked sent')}>
                  Mark as sent
                </Button>
              )}
              <a
                className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground aria-disabled:opacity-50"
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!valid}
                href={valid ? href : undefined}
                onClick={() => {
                  if (valid) {
                    setOpened(true);
                    void record('draft opened');
                  }
                }}
              >
                Open {mail ? 'Gmail' : 'WhatsApp'}
              </a>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
