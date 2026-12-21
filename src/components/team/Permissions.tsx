'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { database, type Member } from './team';
const actions = {
  create: 'Create leads',
  edit: 'Edit leads and stages',
  tasks: 'Log contacts, notes and follow-ups',
  visits: 'Schedule and update visits',
  book: 'Reserve units',
  share: 'Manage client shortlists',
  documents: 'View documents',
  upload: 'Upload documents',
  ledger: 'View payment accounts and schedules',
  reports: 'View advanced reports',
  assistant: 'Use NestAI',
};
const presets: Record<string, string[]> = {
  'Sales rep': [],
  Coordinator: ['book', 'share', 'ledger', 'assistant'],
  'Read only': ['create', 'edit', 'tasks', 'visits', 'book', 'share', 'upload', 'assistant'],
};
type Policy = {
  disabled: string[];
  version: number;
  history: { version: number; changed_at: string; full_name: string; disabled: string[] }[];
};
export default function Permissions({ person, close }: { person: Member; close: () => void }) {
  const [current, set] = useState<Policy>(),
    [disabled, block] = useState<string[]>([]),
    [busy, saving] = useState(false),
    [error, fail] = useState('');
  useEffect(() => {
    const c = new AbortController();
    database()
      .rpc('rep_permissions', { member_id: person.id })
      .abortSignal(c.signal)
      .then(({ data, error }) => {
        if (c.signal.aborted) return;
        if (error) return fail(error.message);
        set(data);
        block(data.disabled);
      });
    return () => c.abort();
  }, [person.id]);
  const selected = Object.keys(presets).find(
    (k) => presets[k].length === disabled.length && disabled.every((d) => presets[k].includes(d)),
  );
  async function save() {
    if (!current || busy) return;
    saving(true);
    const { error } = await database().rpc('rep_permissions', {
      member_id: person.id,
      expected: current.version,
      disabled,
    });
    saving(false);
    if (error) return fail(error.message);
    toast.success('Permissions updated');
    close();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogTitle>Permissions · {person.full_name}</DialogTitle>
        <DialogDescription>
          Choose a preset or customize actions. Project access and record assignments still apply.
          Overview and basic record access stay enabled.
        </DialogDescription>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {current ? (
          <>
            <div className="flex flex-wrap gap-2">
              {Object.keys(presets).map((k) => (
                <Button
                  key={k}
                  aria-pressed={selected === k}
                  variant={selected === k ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => block(presets[k])}
                >
                  {k}
                </Button>
              ))}
              {!selected && <span className="text-xs self-center">Custom</span>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(actions).map(([k, label]) => (
                <label
                  key={k}
                  className="flex items-center gap-3 rounded-xl border p-3 text-xs font-medium has-checked:bg-primary/5"
                >
                  <input
                    className="size-4 shrink-0 accent-primary"
                    type="checkbox"
                    checked={!disabled.includes(k)}
                    disabled={busy || (k === 'upload' && disabled.includes('documents'))}
                    onChange={(e) =>
                      block(
                        e.target.checked
                          ? disabled.filter((d) => d !== k)
                          : Array.from(
                              new Set([...disabled, k, ...(k === 'documents' ? ['upload'] : [])]),
                            ),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Server checks apply immediately. Refresh an open rep workspace to update its menus.
            </p>
            {current.history.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer font-medium">Change history</summary>
                {current.history.map((h) => (
                  <p key={h.version} className="mt-2">
                    {new Date(h.changed_at).toLocaleString()} · {h.full_name} · Disabled{' '}
                    {h.disabled.map((k) => actions[k as keyof typeof actions]).join(', ') || 'none'}
                  </p>
                ))}
              </details>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={close} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={save} disabled={busy}>
                Save permissions
              </Button>
            </DialogFooter>
          </>
        ) : (
          !error && 'Loading permissions…'
        )}
      </DialogContent>
    </Dialog>
  );
}
