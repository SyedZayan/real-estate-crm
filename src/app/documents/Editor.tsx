'use client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { field, searchText, useRows } from '@/components/operations/queries';
import { apiRequest, getApiBaseUrl, getApiToken } from '@/lib/api/client';
import type { DocumentRow } from './page';

const categories: Record<string, string> = {
  Lead: 'Identity',
  Unit: 'Ownership',
  Booking: 'Agreement',
};
export default function Editor({
  row,
  director,
  close,
  kind: initial,
  target,
}: {
  row?: DocumentRow;
  director: boolean;
  close: (changed?: boolean) => void;
  kind: string;
  target: string;
}) {
  const [kind, setKind] = useState(initial || 'Lead'),
    [search, setSearch] = useState(''),
    [id, setId] = useState(target);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [decision, decide] = useState(''),
    [preview, setPreview] = useState('');
  const term = searchText(search);
  const options = useRows<{ id: string; label: string }>(
    [kind, term, target].join('/'),
    (db) => {
      if (row) return Promise.resolve({ data: [], error: null });
      const q = db.from('document_targets').select('id,label').eq('kind', kind);
      if (target) q.eq('id', target);
      if (term) q.ilike('label', '%' + term + '%');
      return q.order('label').limit(51);
    },
    180,
  );
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  async function file(show: boolean) {
    if (!row || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(getApiBaseUrl() + '/documents/' + row.id, {
        headers: { Authorization: 'Bearer ' + getApiToken() },
        cache: 'no-store',
      });
      if (!response.ok) throw Error('File unavailable. Refresh and check access.');
      const url = URL.createObjectURL(await response.blob());
      if (show) {
        setPreview(url);
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.download =
        row.title.replace(/[^a-zA-Z0-9 _-]/g, '_') +
        '.' +
        (row.mime === 'application/pdf' ? 'pdf' : row.mime.split('/')[1]);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      setError('Download failed. Refresh and check access.');
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (row) {
        await apiRequest('/documents/' + row.id + '/review', {
          method: 'POST',
          body: JSON.stringify({
            expected: row.status,
            decision,
            reason: f.get('reason') || undefined,
          }),
        });
      } else {
        const upload = f.get('upload') as File;
        if (!upload?.size || upload.size > 8388608)
          throw Error('Select a nonempty file up to 8 MB.');
        if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(upload.type))
          throw Error('Choose PDF, PNG, JPEG or WebP.');
        const meta = {
          title: f.get('title'),
          expires: f.get('expires') || null,
          category: f.get('category'),
          kind,
          target: id,
        };
        await apiRequest('/documents', {
          method: 'POST',
          headers: {
            'Content-Type': upload.type,
            'X-Document': encodeURIComponent(JSON.stringify(meta)),
          },
          body: upload,
        });
      }
      toast.success(row ? 'Document updated' : 'Uploaded for verification');
      close(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setBusy(false);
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
        <DialogTitle className="pr-6">{row?.title || 'Upload document'}</DialogTitle>
        <DialogDescription>
          {row
            ? row.kind + ' · ' + row.label
            : 'Anyone with access to the linked record can view this file.'}
        </DialogDescription>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {row ? (
          <>
            <div className="rounded-xl bg-muted p-4 space-y-2 text-sm">
              <strong>
                {row.category} · {row.status}
              </strong>
              <p>
                Uploaded by {row.uploader} · {new Date(row.created_at).toLocaleString()}
              </p>
              {row.reviewer && (
                <p>
                  Reviewed by {row.reviewer} · {new Date(row.reviewed_at).toLocaleString()}
                </p>
              )}
              {row.reason && <p>Reason · {row.reason}</p>}
              <p>
                {row.expires ? 'Expiry · ' + row.expires : 'No expiry date'}{' '}
                {row.archived_at && ' · Archived'}
              </p>
            </div>
            {preview && (
              <div
                className="h-64 rounded-xl bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: 'url(' + preview + ')' }}
                role="img"
                aria-label={row.title}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => file(false)}>
                Download
              </Button>
              {!preview && row.mime.startsWith('image/') && (
                <Button variant="outline" disabled={busy} onClick={() => file(true)}>
                  Preview
                </Button>
              )}
              {director && !row.archived_at && (
                <Button variant="outline" disabled={busy} onClick={() => decide('Archive')}>
                  Archive
                </Button>
              )}
            </div>
            {director && !row.archived_at && row.status === 'Pending' && !decision && (
              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button
                  disabled={busy || row.expiry === 'Expired'}
                  onClick={() => decide('Verified')}
                >
                  Verify
                </Button>
                <Button disabled={busy} variant="outline" onClick={() => decide('Rejected')}>
                  Reject
                </Button>
              </div>
            )}
            {decision && (
              <form onSubmit={submit} className="grid gap-3">
                {decision === 'Rejected' ? (
                  <label>
                    Rejection reason
                    <textarea className={field} name="reason" maxLength={300} required />
                  </label>
                ) : (
                  <p>
                    {decision === 'Archive'
                      ? 'Move to director-only archives and stop reminders?'
                      : 'Confirm that you checked the file and its validity.'}
                  </p>
                )}
                <Button type="submit" disabled={busy}>
                  {decision === 'Archive'
                    ? 'Confirm archive'
                    : decision === 'Verified'
                      ? 'Confirm verification'
                      : 'Confirm rejection'}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => decide('')}>
                  Back
                </Button>
              </form>
            )}
          </>
        ) : (
          <form className="grid gap-3" onSubmit={submit}>
            <label>
              Record type
              <select
                className={field}
                disabled={!!target}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setId('');
                  setSearch('');
                }}
              >
                {Object.keys(categories).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {!target && (
              <input
                aria-label="Search records"
                className={field}
                placeholder="Search records"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setId('');
                }}
              />
            )}
            <label>
              Linked record
              <select
                className={field}
                required
                value={id}
                onChange={(e) => setId(e.target.value)}
                disabled={!!target}
              >
                <option value="">
                  {options === null
                    ? 'Records unavailable'
                    : !options
                      ? 'Loading…'
                      : !options.length
                        ? 'No matching records'
                        : 'Choose a record'}
                </option>
                {options?.slice(0, 50).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {options && options.length > 50 && (
              <p className="text-xs">Showing 50 results. Narrow your search to find more.</p>
            )}
            <label>
              Document title
              <input name="title" required maxLength={120} className={field} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Category
                <select key={kind} name="category" className={field}>
                  <option>{categories[kind]}</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                Expiry (optional)
                <input name="expires" type="date" className={field} />
              </label>
            </div>
            <label className="rounded-xl border border-dashed p-4">
              PDF, JPEG, WebP or PNG · 8 MB max
              <input
                className="mt-2 block w-full text-xs file:mr-2 file:rounded-lg file:bg-muted file:p-2"
                name="upload"
                type="file"
                required
                accept="application/pdf,image/jpeg,image/webp,image/png"
              />
            </label>
            <Button type="submit" disabled={busy || !options?.some((o) => o.id === id)}>
              {busy ? 'Uploading…' : 'Upload for review'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
