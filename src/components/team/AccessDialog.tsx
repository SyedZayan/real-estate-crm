import { useState } from 'react';
import { Building2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { type Member, type Directory, updateTeam } from './team';

export function AccessDialog({
  person,
  team: currentTeam,
  close,
  saved,
}: {
  person: Member;
  team: Directory;
  close: () => void;
  saved: () => void;
}) {
  // Keep the release list tied to the version the director reviewed.
  const [team] = useState(currentTeam);
  const [selected, setSelected] = useState(person.projects);
  const [deactivate, disable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [review, setReview] = useState(false);
  const active = person.role === 'sales_rep';
  const release = team.units.filter(
    (u) => u.assigned_to === person.id && (deactivate || !selected.includes(u.building.project_id)),
  );
  const action = deactivate
    ? 'Deactivate account'
    : active
      ? 'Save access'
      : person.role === 'inactive'
        ? 'Reactivate representative'
        : 'Approve representative';
  async function save() {
    if ((release.length || deactivate) && !review) {
      setReview(true);
      return;
    }
    setBusy(true);
    fail('');
    try {
      await updateTeam('team_access', {
        member: person.id,
        expected: person.updated_at,
        selected,
        deactivate,
        release_ids: release.map((u) => u.id),
      });
      saved();
    } catch (e) {
      fail((e as Error).message);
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
        <DialogHeader>
          <DialogTitle>
            {active
              ? 'Project access'
              : person.role === 'inactive'
                ? 'Restore access'
                : 'Review registration'}
          </DialogTitle>
          <DialogDescription>
            {person.full_name} · {person.email}
          </DialogDescription>
        </DialogHeader>
        {!person.verified && (
          <p className="rounded-lg bg-muted p-3 text-sm">
            Share the invitation link with this representative. Project access unlocks here once they set their password.
          </p>
        )}
        {!deactivate && (
          <>
            <p className="text-sm text-muted-foreground">
              Choose where this representative can work. They will only see units you assign to them.
            </p>
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {team.projects.map((p) => {
                const checked = selected.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className={
                      'flex items-center gap-3 rounded-xl border px-3 py-3 text-sm ' +
                      (checked ? 'border-primary/50 bg-primary/5' : '')
                    }
                  >
                    <Building2 className="size-4 text-primary" />
                    <span className="flex-1">{p.name}</span>
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      disabled={busy || review || !person.verified}
                      checked={checked}
                      onChange={() =>
                        setSelected(checked ? selected.filter((id) => id !== p.id) : [...selected, p.id])
                      }
                    />
                  </label>
                );
              })}
            </div>
          </>
        )}
        {active && !review && (
          <button
            className="text-left text-xs font-semibold text-destructive"
            disabled={busy}
            onClick={() => disable(!deactivate)}
          >
            {deactivate ? 'Keep account active' : 'Deactivate account'}
          </button>
        )}
        {(deactivate || release.length > 0) && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <TriangleAlert className="mr-2 inline size-4" />
            {deactivate ? 'Workspace access will be removed. ' : ''}
            {release.length} listings will become unassigned. Existing bookings will stay intact.
            <p className="mt-1 max-h-24 overflow-auto text-xs">
              {release.map((u) => u.unit_number).join(', ')}
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => (review ? setReview(false) : close())}
          >
            {review ? 'Back' : 'Cancel'}
          </Button>
          <Button
            disabled={busy || (!deactivate && (!selected.length || !person.verified))}
            variant={deactivate ? 'destructive' : 'default'}
            onClick={save}
          >
            {busy ? 'Saving…' : review ? 'Confirm changes' : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
