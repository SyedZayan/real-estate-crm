'use client';
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { toast } from 'sonner';

type Row = { token: string; title: string; opens: number; expires_at: string };
export default function SharePanel({
  ids,
  clear,
  close,
}: {
  ids: string[];
  clear: () => void;
  close: () => void;
}) {
  const [links, setLinks] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [version, refresh] = useState(0);
  const [latest, setLatest] = useState('');
  const [page, setPage] = useState(0);
  const url = (key: string) => location.origin + '/share/' + key;
  useEffect(() => {
    if (isNodeApiMode()) {
      nodeApi.team
        .listShares()
        .then((rows) => {
          const active = (rows as Array<Row & { revoked_at: string | null }>).filter(
            (r) => !r.revoked_at && new Date(r.expires_at).getTime() > Date.now(),
          );
          setLinks(active);
        })
        .catch(() => setError('Unable to load links. Check sharing access.'));
      return;
    }
    const client = createClient();
    if (!client) return;
    const controller = new AbortController();
    client
      .from('client_shares')
      .select('token,title,opens,expires_at')
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .range(page * 8, page * 8 + 8)
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) setError('Unable to load links. Check sharing access.');
        else setLinks(data);
      });
    return () => controller.abort();
  }, [version, page]);
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !ids.length) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    if (isNodeApiMode()) {
      try {
        const res = (await nodeApi.team.createShare({
          units: ids,
          title: String(f.get('caption') || 'Property Shortlist'),
          contact: String(f.get('phone') || '').replace(/\D/g, '') || 'N/A',
          days: (Number(f.get('days')) as 1 | 3 | 7) || 3,
        })) as { share: { token: string } };
        setLatest(res.share.token);
        setPage(0);
        clear();
        refresh((n) => n + 1);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create link.');
      } finally {
        setBusy(false);
      }
      return;
    }
    const result = await createClient()?.rpc('make_share', {
      selection: ids,
      caption: f.get('caption'),
      days: Number(f.get('days')),
      contact_number: String(f.get('phone')).replace(/\D/g, '') || null,
    });
    setBusy(false);
    if (!result?.data)
      return setError(
        result?.error?.code === 'P0001'
          ? result.error.message
          : 'Unable to create link. Check access and try again.',
      );
    setLatest(result.data);
    setPage(0);
    clear();
    refresh((n) => n + 1);
  }
  async function revoke(token: string) {
    setBusy(true);
    if (isNodeApiMode()) {
      try {
        await nodeApi.team.revokeShare(token);
        if (token === latest) setLatest('');
        refresh((n) => n + 1);
        toast.success('Access revoked');
      } catch {
        setError('Could not revoke the link.');
      } finally {
        setBusy(false);
      }
      return;
    }
    const r = await createClient()
      ?.from('client_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('token', token)
      .select('token')
      .single();
    setBusy(false);
    if (!r?.data) return setError('Could not revoke the link.');
    if (token === latest) setLatest('');
    refresh((n) => n + 1);
    toast.success('Access revoked');
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>Client links</DialogTitle>
        <DialogDescription>
          Anyone with a link can view available listings and download a NestCRM brochure. Revocation
          cannot recall downloaded copies.
        </DialogDescription>
        {ids.length ? (
          <form onSubmit={create} className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <strong>{ids.length} of 10 units selected</strong>
              <Button disabled={busy} type="button" variant="ghost" onClick={clear}>
                Clear selection
              </Button>
            </div>
            <label className="block">
              Client-facing title
              <Input name="caption" defaultValue="Your property shortlist" maxLength={80} required />
            </label>
            <label className="block">
              Public WhatsApp number (optional)
              <Input name="phone" type="tel" placeholder="Include country code" />
            </label>
            <p className="text-muted-foreground">
              Shows your profile name, public listing photos and approximate locations. Private uploads
              and CRM notes stay private.
            </p>
            <div className="flex gap-2">
              <select
                className="rounded-lg border bg-card px-3"
                name="days"
                aria-label="Expiry"
                defaultValue="3"
              >
                {[1, 3, 7].map((n) => (
                  <option value={n} key={n}>
                    {n} day{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
              <Button type="submit" disabled={busy} className="flex-1">
                Generate link
              </Button>
            </div>
          </form>
        ) : (
          <p className="rounded-xl bg-muted p-3 text-xs">
            {latest
              ? 'Your link is ready. Open Preview to download the PDF.'
              : 'Select up to 10 available units in Inventory to create a shortlist.'}
          </p>
        )}
        {location.hostname === 'localhost' && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Local preview only. Copy client links from your deployed site.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {latest && <Input readOnly value={url(latest)} onFocus={(e) => e.target.select()} />}
        <h3 className="text-sm font-semibold">Active links</h3>
        <div className="divide-y">
          {links.slice(0, 8).map((l) => (
            <div className="py-3" key={l.token}>
              <strong className="block truncate">{l.title}</strong>
              <p className="text-xs text-muted-foreground">
                {l.opens} opens · Expires {new Date(l.expires_at).toLocaleString()}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(url(l.token));
                      toast.success('Link copied');
                    } catch {
                      setLatest(l.token);
                    }
                  }}
                >
                  Copy link
                </Button>
                <a
                  className="font-medium text-primary"
                  href={url(l.token)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Preview
                </a>
                <button
                  className="ml-auto text-destructive"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('Revoke access to this shortlist?')) void revoke(l.token);
                  }}
                >
                  Revoke
                </button>
              </div>
            </div>
          ))}
        </div>
        {(page > 0 || links.length > 8) && (
          <div className="flex gap-2">
            <Button disabled={!page} variant="outline" onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button disabled={links.length <= 8} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
