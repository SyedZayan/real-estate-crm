'use client';
import {workspaceQuery} from '@/lib/api/client';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api/client';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import type { Lead } from '@/lib/types/crm';
type Access = {
  state: string;
  expires?: string;
  available: { id: string; title: string; unit: string }[];
  selected: string[] | null;
  invitation?: string;
};
const manage = (target: string, operation: string, selected: string[] = [], signal?: AbortSignal) =>
  apiRequest<Access>('/portal/manage', {
    method: 'POST',
    body: JSON.stringify({ target, operation, selected }),
    signal,
  });
export default function PortalAccess({
  lead,
  close,
  refresh,
}: {
  lead: Lead;
  close: () => void;
  refresh: () => void;
}) {
  const [access, set] = useState<Access>(),
    [files, choose] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  useEffect(() => {
    const c = new AbortController();
    manage(lead.id, 'read', [], c.signal)
      .then((info) => {
        set(info);
        choose(info.available.filter((d) => info.selected?.includes(d.id)).map((d) => d.id));
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [lead.id]);
  async function update(operation: string) {
    wait(true);
    fail('');
    try {
      const info = await manage(lead.id, operation, files);
      set(info);
      refresh();
      toast.success(operation === 'issue' ? 'Invitation created' : 'Customer access revoked');
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const link = access?.invitation ? location.origin + '/portal'+workspaceQuery()+'#invite=' + access.invitation : '';
  const live = access && ['Active', 'Invited'].includes(access.state);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>Customer portal</DialogTitle>
        <DialogDescription>
          {lead.first_name} {lead.last_name} · {lead.email || lead.phone}
        </DialogDescription>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {access ? (
          <>
            <div className="rounded-xl bg-muted p-3 text-sm">
              <strong>{access.state}</strong>
              {live && access.expires && ' · Expires ' + new Date(access.expires).toLocaleString()}
            </div>
            {link ? (
              <>
                <label>
                  Single-use link
                  <input
                    readOnly
                    aria-label="Single-use link"
                    className="mt-1 w-full rounded-lg border p-2 text-xs"
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                </label>
                <p className="text-xs text-muted-foreground">
                  Copy before closing. Share privately with the verified customer. Anyone with the
                  link can activate access once within 24 hours.
                </p>
                {/^localhost$|^127\./.test(location.hostname) && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Local preview only. External customers need a deployed portal and API.
                  </p>
                )}
                <Button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      toast.success('Link copied');
                    } catch {
                      fail('Select the link and copy it manually.');
                    }
                  }}
                >
                  Copy invitation
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm">
                  Access includes all confirmed bookings for this customer, payments, upcoming
                  visits and the agreements you select. The link works once within 24 hours. The
                  session lasts seven days.
                </p>
                {access.available.length > 0 && (
                  <fieldset className="space-y-2">
                    <legend className="font-medium">Verified agreements</legend>
                    {access.available.map((f) => (
                      <label key={f.id} className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={files.includes(f.id)}
                          onChange={(e) =>
                            choose(
                              e.target.checked ? [...files, f.id] : files.filter((x) => x !== f.id),
                            )
                          }
                        />
                        {f.unit} · {f.title}
                      </label>
                    ))}
                  </fieldset>
                )}
                {live && (
                  <p className="text-xs text-muted-foreground">
                    Replacing access immediately invalidates the previous link and session.
                  </p>
                )}
                <Button disabled={busy} onClick={() => update('issue')}>
                  {live ? 'Replace access and create link' : 'Create portal link'}
                </Button>
              </>
            )}
            {live && (
              <Button
                disabled={busy}
                variant="outline"
                className="text-destructive"
                onClick={() => update('revoke')}
              >
                Revoke access
              </Button>
            )}
          </>
        ) : (
          !error && 'Checking customer access…'
        )}
      </DialogContent>
    </Dialog>
  );
}
