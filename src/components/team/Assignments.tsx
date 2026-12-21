import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { type Member, type Directory, updateTeam } from './team';

export function Assignments({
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
  // Preserve expected timestamps while other staff update assignments.
  const [team] = useState(currentTeam);
  const [filter, setFilter] = useState(team.units.some(u => u.assigned_to === person.id) ? 'Assigned' : 'Unassigned');
  const [project, choose] = useState('');
  const [search, query] = useState('');
  const [limit, more] = useState(50);
  const [changes, change] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [review, confirm] = useState(false);
  const [error, fail] = useState('');
  const projects = team.projects.filter((p) => person.projects.includes(p.id));
  const names = useMemo(() => new Map(team.people.map((m) => [m.id, m.full_name])), [team.people]);
  const units = team.units.filter((u) => person.projects.includes(u.building.project_id));
  const delta = units.filter((u) => changes.has(u.id));
  const removed = delta.filter((u) => u.assigned_to === person.id).length;
  const transfers = delta.filter((u) => u.assigned_to && u.assigned_to !== person.id).length;
  const visible = review
    ? delta
    : units.filter((u) => {
        if (project && u.building.project_id !== project) return false;
        if (filter === 'Assigned' && u.assigned_to !== person.id) return false;
        if (filter === 'Unassigned' && u.assigned_to) return false;
        if (filter === 'Other reps' && (!u.assigned_to || u.assigned_to === person.id)) return false;
        return [u.unit_number, u.listing_name, u.building.name]
          .join(' ')
          .toLowerCase()
          .includes(search.trim().toLowerCase());
      });
  async function save() {
    if (!review) {
      confirm(true);
      return;
    }
    setBusy(true);
    fail('');
    try {
      await updateTeam('team_assign', {
        member: person.id,
        changes: delta.map((u) => ({
          id: u.id,
          expected: u.updated_at,
          assign: u.assigned_to !== person.id,
        })),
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
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{review ? 'Review changes' : 'Assigned inventory'}</DialogTitle>
          <DialogDescription>
            {person.full_name} · {units.filter((u) => u.assigned_to === person.id).length} current
            listings
          </DialogDescription>
        </DialogHeader>
        {!review && (
          <>
            <div className="flex flex-wrap gap-1 text-xs">
              {['Assigned', 'Unassigned', 'Other reps', 'All'].map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  className="rounded-full px-3 py-2 font-medium hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                aria-label="Find listing"
                placeholder="Search units, names or buildings"
                value={search}
                onChange={(e) => query(e.target.value)}
              />
              <select
                aria-label="Filter by project"
                className="min-w-0 rounded-lg border bg-card p-2 text-xs"
                value={project}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">All assigned projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-muted-foreground">
              Check a unit to assign it. Uncheck it to release it. Review transfers before saving.
            </p>
          </>
        )}
        <div className="max-h-[38dvh] divide-y overflow-auto rounded-xl border">
          {!visible.length && (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {filter === 'Assigned' && !search && !project
                ? 'No assigned units yet. Choose Unassigned to add listings.'
                : 'No matching listings.'}
            </div>
          )}
          {visible.slice(0, review ? 500 : limit).map((u) => {
            const current = u.assigned_to === person.id;
            const checked = changes.has(u.id) ? !current : current;
            return (
              <label
                key={u.id}
                className={
                  'flex items-center gap-3 p-3 text-xs ' +
                  (changes.has(u.id) ? 'bg-primary/5' : 'hover:bg-muted/50')
                }
              >
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  disabled={review || (!changes.has(u.id) && changes.size >= 500)}
                  checked={checked}
                  onChange={() => {
                    const next = new Set(changes);
                    if (!next.delete(u.id)) next.add(u.id);
                    change(next);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <strong className="block break-words">
                    {u.listing_name ? u.listing_name + ' · ' : ''}
                    {u.unit_number}
                  </strong>
                  <span className="text-muted-foreground">
                    {projects.find((p) => p.id === u.building.project_id)?.name} · {u.building.name} ·{' '}
                    {u.status}
                  </span>
                </span>
                <span className="max-w-[35%] text-right">
                  {u.assigned_to ? names.get(u.assigned_to) || 'Another rep' : 'Unassigned'}
                  {changes.has(u.id) && (
                    <strong className="block text-primary">
                      → {checked ? person.full_name : 'Unassigned'}
                    </strong>
                  )}
                </span>
              </label>
            );
          })}
          {!review && visible.length > limit && (
            <Button variant="ghost" className="w-full" onClick={() => more(limit + 50)}>
              Show more
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {delta.length - removed - transfers} new · {transfers} transfers · {removed} released
        </p>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => (review ? confirm(false) : close())}>
            {review ? 'Back' : 'Cancel'}
          </Button>
          <Button disabled={!changes.size || busy} onClick={save}>
            {busy ? 'Saving…' : review ? 'Confirm assignments' : 'Review changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
