'use client';
import {can} from '@/lib/permissions';
import { Suspense, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FileText, Upload, ChevronRight, ShieldCheck } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { field, panel, searchText, useRows } from '@/components/operations/queries';
const Editor = dynamic(() => import('./Editor'));
export type DocumentRow = {
  id: string;
  title: string;
  mime: string;
  bytes: number;
  kind: string;
  label: string;
  category: string;
  status: string;
  expires: string | null;
  expiry: string | null;
  uploader: string;
  created_at: string;
  reviewer: string | null;
  reviewed_at: string;
  reason: string | null;
  archived_at: string | null;
};
function Library() {
  const params = useSearchParams();
  const kind = ['Lead', 'Booking', 'Unit'].find((k) => params.get('kind') === k) || '';
  const target = kind ? params.get('target') || '' : '',
    doc = params.get('doc');
  const [status, setStatus] = useState('All'),
    [type, setType] = useState('All records'),
    [search, setSearch] = useState('');
  const [page, setPage] = useState(0),
    [version, refresh] = useState(0),
    [editor, edit] = useState<DocumentRow | 'new'>();
  const term = searchText(search);
  const role = useRows<boolean>('director', async (db) => {
    const r = await db.rpc('team_director');
    return { data: [r.data === true], error: r.error };
  });
  const director = !!role?.[0];
  const rows = useRows<DocumentRow>(
    [term, status, type, page, version, doc, target, kind].join('/'),
    (db) => {
      const q = db.from('document_index').select();
      if (doc) q.eq('id', doc);
      if (target) q.eq('target', target).eq('kind', kind);
      else if (type !== 'All records') q.eq('kind', type);
      if (status === 'Archived') q.not('archived_at', 'is', null);
      else q.is('archived_at', null);
      if (['Expired', 'Expiring'].includes(status)) q.eq('expiry', status);
      else if (!['All', 'Archived'].includes(status)) q.eq('status', status);
      if (term) q.or('title.ilike.*' + term + '*,label.ilike.*' + term + '*');
      return q
        .order('created_at', { ascending: false })
        .order('id')
        .range(page * 15, page * 15 + 15);
    },
    term ? 230 : 0,
  );
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {doc ? 'Document reminder' : target ? kind + ' documents' : 'Document library'}
          </h2>
          {doc || target ? (
            <Link href="/documents" className="text-sm font-medium text-primary">
              View all documents
            </Link>
          ) : (
            <p className="text-sm text-muted-foreground">
              Identity records, agreements and proof of ownership
            </p>
          )}
        </div>
        {can('upload')&&!doc && (
          <Button onClick={() => edit('new')}>
            <Upload />
            Upload document
          </Button>
        )}
      </header>
      <div className={panel + ' space-y-4'}>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Search documents"
            className={field + ' sm:flex-1'}
            placeholder="Search title or linked record"
            value={search}
            onChange={(e) => {
              setPage(0);
              setSearch(e.target.value);
            }}
          />
          {!target && (
            <select
              className={field + ' sm:max-w-44'}
              value={type}
              aria-label="Record type filter"
              onChange={(e) => {
                setPage(0);
                setType(e.target.value);
              }}
            >
              {['All records', 'Lead', 'Booking', 'Unit'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {[
            'All',
            'Pending',
            'Verified',
            'Rejected',
            'Expiring',
            'Expired',
            ...(director ? ['Archived'] : []),
          ].map((s) => (
            <Button
              size="sm"
              aria-pressed={status === s}
              variant={status === s ? 'default' : 'ghost'}
              key={s}
              onClick={() => {
                setPage(0);
                setStatus(s);
              }}
            >
              {s === 'Expiring' ? 'Due in 30 days' : s}
            </Button>
          ))}
        </div>
        <div className="divide-y border-t">
          {rows === null ? (
            <Button className="mt-4" variant="outline" onClick={() => refresh((n) => n + 1)}>
              Retry loading documents
            </Button>
          ) : !rows ? (
            <p className="py-8 text-center">Loading documents…</p>
          ) : !rows.length ? (
            <div className="space-y-2 py-12 text-center text-muted-foreground">
              <ShieldCheck className="mx-auto" />
              <p>No documents in this view.</p>
            </div>
          ) : (
            rows.slice(0, 15).map((r) => (
              <button
                key={r.id}
                onClick={() => edit(r)}
                className="grid w-full items-center gap-3 rounded-lg px-2 py-4 text-left text-sm hover:bg-muted/60 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_8rem_10rem_auto]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="rounded-xl bg-primary/10 p-3 text-primary">
                    <FileText size={19} />
                  </span>
                  <span className="min-w-0">
                    <strong className="block truncate">{r.title}</strong>
                    <span className="text-xs text-muted-foreground">
                      {r.category} · {Math.ceil(r.bytes / 1024)} KB
                    </span>
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="block truncate">{r.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.kind} · {new Date(r.created_at).toLocaleDateString()}
                  </span>
                </span>
                <span
                  className={
                    'w-fit rounded-full px-3 py-1 text-xs font-semibold ' +
                    (r.status === 'Rejected'
                      ? 'bg-destructive/10 text-destructive'
                      : r.status === 'Verified'
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted')
                  }
                >
                  {r.status}
                </span>
                <span
                  className={
                    'text-xs ' +
                    (r.expiry === 'Expired'
                      ? 'text-destructive'
                      : r.expiry
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-muted-foreground')
                  }
                >
                  {r.expires ? (r.expiry || 'Expires') + ' · ' + r.expires : 'No expiry'}
                </span>
                <ChevronRight className="hidden xl:block" size={16} />
              </button>
            ))
          )}
        </div>
        {(page > 0 || (rows && rows.length > 15)) && (
          <div className="flex items-center justify-between">
            <Button disabled={!page} variant="outline" onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <span>{page + 1}</span>
            <Button
              disabled={!rows || rows.length <= 15}
              variant="outline"
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
      {editor && (
        <Editor
          director={director}
          row={editor === 'new' ? undefined : editor}
          kind={kind}
          target={target}
          close={(changed) => {
            edit(undefined);
            if (changed) {
              window.dispatchEvent(new Event('crm-reminders'));
              refresh((n) => n + 1);
              setPage(0);
              if (editor === 'new') {
                setStatus('All');
                setType('All records');
                setSearch('');
              }
            }
          }}
        />
      )}
    </div>
  );
}
export default function Documents() {
  return (
    <DashboardShell
      title="Documents"
      subtitle="Manage private records, verification and expiry dates."
    >
      <Suspense fallback="Loading documents…">
        <Library />
      </Suspense>
    </DashboardShell>
  );
}
