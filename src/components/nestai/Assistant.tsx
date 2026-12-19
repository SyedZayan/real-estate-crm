'use client';
import { useState, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import {
  Sparkles,
  Search,
  MessageCircle,
  ChartColumn,
  Sun,
  Building2,
  Lightbulb,
  Copy,
  LoaderCircle,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { toast } from 'sonner';
import type { Listing } from '@/components/properties/map/data';

const Details = dynamic(
  () => import('@/components/properties/map/PropertyCard').then((m) => m.Details),
  { ssr: false },
);
const modes = [
  ['search', 'Find property', Search],
  ['message', 'WhatsApp draft', MessageCircle],
  ['listing', 'Listing copy', Building2],
  ['insights', 'Lead insights', Lightbulb],
  ['briefing', 'Daily briefing', Sun],
  ['ask', 'Ask dashboard', ChartColumn],
] as const;
type Mode = (typeof modes)[number][0];
type Option = { id: string; label: string };
type Result = { text?: string; filters?: Record<string, string | number | null>; rows?: Listing[] };

function Picker({ unit, id, choose }: { unit: boolean; id: string; choose: (s: string) => void }) {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<Option[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (isNodeApiMode()) {
        try {
          if (unit) {
            const units = await nodeApi.projects.listUnits();
            const filtered = units
              .filter((u) => u.status === 'Available')
              .slice(0, 20)
              .map((u) => ({ id: u.id, label: u.listing_name ?? u.unit_number }));
            if (!controller.signal.aborted) setOptions(filtered);
          } else {
            const leads = await nodeApi.leads.list();
            if (!controller.signal.aborted) {
              setOptions(
                leads.slice(0, 20).map((l) => ({
                  id: l.id,
                  label: `${l.first_name} ${l.last_name}`.trim(),
                })),
              );
            }
          }
          setFailed(false);
        } catch {
          if (!controller.signal.aborted) setFailed(true);
        }
        return;
      }
      const db = createClient();
      if (!db) return;
      const term = query
        .trim()
        .replace(/[^\p{L}\p{N} .-]/gu, '')
        .slice(0, 60);
      let q = unit
        ? db
            .from('mapped_units')
            .select('unit_id,listing_name,unit_number,project')
            .eq('status', 'Available')
            .order('unit_number')
        : db
            .from('leads')
            .select('id,first_name,last_name')
            .is('archived_at', null)
            .order('created_at', { ascending: false });
      if (term)
        q = q.or(
          (unit ? ['listing_name', 'unit_number', 'project'] : ['first_name', 'last_name'])
            .map((k) => k + '.ilike.%' + term + '%')
            .join(','),
        );
      const { data, error } = await q.limit(20).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      setFailed(!!error);
      setOptions(
        (data ?? []).map((row) =>
          'unit_id' in row
            ? { id: row.unit_id, label: row.project + ' · ' + (row.listing_name || row.unit_number) }
            : { id: row.id, label: row.first_name + ' ' + row.last_name },
        ),
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [unit, query]);
  return (
    <div className="space-y-2">
      <Input
        aria-label="Search records"
        placeholder={unit ? 'Search project or unit number' : 'Search first or last name'}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          choose('');
        }}
      />
      <select
        aria-label={unit ? 'Choose unit' : 'Choose lead'}
        className="w-full min-w-0 truncate rounded-xl border bg-background p-2 text-sm"
        value={id}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">
          {failed
            ? 'Unable to load records'
            : !options
              ? 'Loading…'
              : !options.length
                ? 'No records found'
                : unit
                  ? 'Choose available mapped unit'
                  : 'Choose lead'}
        </option>
        {options?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function Assistant({ close, current }: { close: () => void; current?: string }) {
  const [mode, setMode] = useState<Mode>(current ? 'insights' : 'search');
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="left-auto right-0 top-0 flex h-dvh max-h-dvh w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-l bg-card p-0 sm:max-w-[475px] sm:p-0">
        <header className="border-b bg-primary/5 p-5">
          <DialogTitle className="flex items-center gap-2 text-xl">
            <Sparkles className="text-primary" />
            NestAI
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            Staff only · Nothing is sent to clients automatically
          </DialogDescription>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="mb-5 grid grid-cols-2 gap-2">
            {modes.map(([key, label, Icon]) => (
              <button
                key={key}
                aria-pressed={key === mode}
                className="flex items-center gap-2 rounded-xl border px-3 py-3 text-left text-xs font-medium hover:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                onClick={() => setMode(key)}
              >
                <Icon className="size-4 shrink-0" />
                {label}
              </button>
            ))}
          </div>
          <Tool key={mode} mode={mode} current={current} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
function Tool({ mode, current }: { mode: Mode; current?: string }) {
  const lead = mode === 'insights' || mode === 'message';
  const record = lead || mode === 'listing';
  const [here, setHere] = useState(Boolean(current && lead));
  const [id, choose] = useState('');
  const [language, setLanguage] = useState('English');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result>();
  const [detail, show] = useState<Listing>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const target = here ? current : id;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    setResult(undefined);
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(start.getDate() + 1);
    try {
      if (isNodeApiMode()) {
        const res = (await nodeApi.team.nestAi({
          action: mode,
          prompt,
          language: language as 'English' | 'Urdu' | 'Roman Urdu',
          id: target || undefined,
          start: start.toISOString(),
          end: end.toISOString(),
        })) as { reply?: string; filters?: Record<string, string | number | null> };
        setResult({
          text: res.reply,
          filters: res.filters,
        });
        return;
      }
      const r = await fetch('/api/nestai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: mode,
          language,
          prompt,
          id: target || undefined,
          start: start.toISOString(),
          end: end.toISOString(),
        }),
      });
      const data = await r.json();
      if (!r.ok) setError(data.error || 'Request failed.');
      else setResult(data);
    } catch {
      if (!controller.signal.aborted) setError('Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }
  async function details(row: Listing) {
    const { data } = await createClient()!
      .from('mapped_units')
      .select('*')
      .eq('unit_id', row.unit_id)
      .eq('status', 'Available')
      .single();
    if (data) show(data);
    else toast.error('This listing is no longer available.');
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {record &&
          (here ? (
            <div className="flex items-center justify-between rounded-xl bg-muted p-3 text-xs">
              Current lead
              <button
                type="button"
                onClick={() => setHere(false)}
                className="font-semibold text-primary"
              >
                Change
              </button>
            </div>
          ) : (
            <Picker
              unit={!lead}
              id={id}
              choose={(v) => {
                choose(v);
                setResult(undefined);
              }}
            />
          ))}
        {mode !== 'search' && (
          <label className="flex items-center justify-between text-sm">
            Response language
            <select
              className="rounded-lg border bg-background p-2"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              {['English', 'Urdu', 'Roman Urdu'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        )}
        <textarea
          className="min-h-24 w-full resize-y rounded-xl border bg-background p-3 text-sm outline-primary"
          maxLength={700}
          aria-label="Instructions"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === 'search'
              ? 'Example: 3 bedroom flat in DHA Phase 6 Karachi under 4 crore PKR'
              : mode === 'ask'
                ? 'How many active leads and available units do I have?'
                : 'Optional instructions, such as a shorter or more formal tone'
          }
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Groq receives your prompt
          {lead
            ? mode === 'message' ? ' and lead preferences' : ' and lead preferences, stage and priority'
            : mode === 'listing'
              ? ' and unit specifications'
              : mode === 'search'
                ? ' only'
                : ' and dashboard totals'}
          . Leave out personal contact details. Review drafts before sharing.
        </p>
        <Button
          type="submit"
          className="w-full rounded-xl"
          disabled={
            busy || (record && !target) || ((mode === 'search' || mode === 'ask') && !prompt.trim())
          }
        >
          {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
          {busy ? 'Working…' : mode === 'search' ? 'Search inventory' : 'Generate'}
        </Button>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {result?.text !== undefined && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">
            {mode === 'message' || mode === 'listing'
              ? 'Client draft · Review before sharing'
              : 'Internal guidance · For staff only'}
          </p>
          <textarea
            aria-label="Editable answer"
            className="min-h-64 w-full rounded-xl border bg-muted/40 p-3 text-sm leading-relaxed"
            dir="auto"
            value={result.text}
            onChange={(e) => setResult({ text: e.target.value })}
          />
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(result.text || '');
                toast.success('Copied');
              } catch {
                toast.error('Select and copy the text manually.');
              }
            }}
          >
            <Copy />
            Copy text
          </Button>
        </div>
      )}
      {result?.rows && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            {Object.entries(result.filters ?? {})
              .filter(([, v]) => v != null)
              .map(([k, v]) => (
                <span key={k} className="rounded-full bg-primary/10 px-2 py-1 text-xs">
                  {k} · {String(v)}
                </span>
              ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {result.rows.length
              ? 'Available mapped units · up to 8 results'
              : 'No accessible units match. Try broader criteria.'}
          </p>
          {result.rows.map((row) => (
            <button
              key={row.unit_id}
              type="button"
              onClick={() => details(row)}
              className="block w-full rounded-xl border p-3 text-left text-sm hover:border-primary"
            >
              <strong>{row.listing_name || row.unit_number}</strong>
              <p className="text-xs text-muted-foreground">
                {row.project} · {row.neighborhood} · {row.type}
              </p>
              {row.currency} {row.price.toLocaleString()} · {row.purpose}
            </button>
          ))}
        </div>
      )}
      {detail && <Details row={detail} close={() => show(undefined)} />}
    </form>
  );
}
