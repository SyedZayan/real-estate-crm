'use client';
import { useLive } from '@/lib/live';
import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock3,
  Layers3,
  RefreshCw,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type Directory, type Member, loadDirectory, stateOf } from './team';
import { AccessDialog } from './AccessDialog';
import { Assignments } from './Assignments';
import dynamic from 'next/dynamic';
import { Invite } from './Invite';

const Branches=dynamic(()=>import('./Branches'));
const Permissions=dynamic(()=>import('./Permissions'));
export function Team({ direct }: { direct: boolean }) {
  return (
    <DashboardShell
      title="Team Management"
      subtitle="Manage representatives, project access and listing assignments."
    >
      <Roster direct={direct} />
    </DashboardShell>
  );
}
type Modal = { kind: 'invite' } | { kind: 'access' | 'listings' | 'permissions'; person: Member };
function Roster({ direct }: { direct: boolean }) {
  const live = useLive('team');
  const [team, setTeam] = useState<Directory>();
  const [revision, refresh] = useState(0);
  const [error, fail] = useState('');
  const [search, query] = useState('');
  const [filter, choose] = useState('All');
  const [modal, open] = useState<Modal>();
  const [page, paginate] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadDirectory(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setTeam(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [revision, live]);
  function reload() {
    setTeam(undefined);
    fail('');
    paginate(0);
    refresh((v) => v + 1);
  }
  function close() {
    open(undefined);
  }
  function saved() {
    toast.success(
      modal?.kind === 'invite'
        ? 'Invitation link created. Share it privately with the representative.'
        : modal?.kind === 'access'
          ? 'Project access updated.'
          : 'Assignments updated.',
    );
    close();
    reload();
  }
  const counts = useMemo(() => {
    const values = new Map<string | null, number>();
    for (const unit of team?.units ?? [])
      values.set(unit.assigned_to, (values.get(unit.assigned_to) ?? 0) + 1);
    return values;
  }, [team]);
  const people = team?.people ?? [];
  const reviewing = modal?.kind === 'access' ? people.find(p => p.id === modal.person.id) : undefined;
  const rows = people.filter(
    (m) =>
      (filter === 'All' || (filter === 'Pending' ? m.role === 'pending' : stateOf(m) === filter)) &&
      [m.full_name, m.email].join(' ').toLowerCase().includes(search.toLowerCase().trim()),
  );
  const stats = [
    { label: 'Active reps', value: people.filter((m) => m.role === 'sales_rep').length, icon: Users },
    {
      label: 'Awaiting approval',
      value: people.filter((m) => stateOf(m) === 'Pending').length,
      icon: Clock3,
    },
    {
      label: 'Assigned listings',
      value: (team?.units.length ?? 0) - (counts.get(null) ?? 0),
      icon: CheckCircle2,
    },
    { label: 'Unassigned listings', value: counts.get(null) ?? 0, icon: Layers3 },
  ];
  return (
    <div className="space-y-5">
      <Branches/>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Sales team</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {team
              ? team.projects.length + ' managed projects · ' + team.units.length + ' property units'
              : 'Workspace directory'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="icon"
            aria-label="Refresh team"
            variant="outline"
            className="rounded-full"
            onClick={reload}
          >
            <RefreshCw className={!team && !error ? 'animate-spin' : ''} />
          </Button>
          <Button className="rounded-full" disabled={!team} onClick={() => open({ kind: 'invite' })}>
            <UserPlus />
            Invite member
          </Button>
        </div>
      </header>
      {team && !team.projects.length && (
        <div className="rounded-xl border bg-card p-4 text-sm">
          Invite your team now. To approve a representative and assign listings, first{' '}
          <Link className="font-semibold text-primary underline" href="/properties">add a property</Link>.
        </div>
      )}
      {error ? (
        <div role="alert" className="rounded-xl border bg-card p-6 text-sm">
          {error}{' '}
          <Button variant="outline" onClick={reload}>
            Retry
          </Button>
        </div>
      ) : !team ? (
        <div role="status" className="h-64 animate-pulse rounded-xl bg-muted">
          <span className="sr-only">Loading team</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {stats.map(({ icon: Icon, label, value }) => (
              <div
                key={label}
                className="flex items-center justify-between gap-2 rounded-2xl border bg-card p-4 shadow-xs"
              >
                <div>
                  <p className="text-xs font-medium text-muted-foreground">{label}</p>
                  <strong className="mt-1 block text-2xl tabular-nums">{value}</strong>
                </div>
                <span className="hidden rounded-xl bg-primary/10 p-2.5 text-primary sm:block">
                  <Icon className="size-5" />
                </span>
              </div>
            ))}
          </div>
          <section className="rounded-2xl border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
              <div className="flex flex-wrap gap-1">
                {['All', 'Active', 'Pending', 'Inactive'].map((f) => (
                  <button
                    key={f}
                    className="rounded-full px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    aria-pressed={filter === f}
                    onClick={() => {
                      choose(f);
                      paginate(0);
                    }}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                <Input
                  aria-label="Search team"
                  className="pl-9"
                  placeholder="Search name or email"
                  value={search}
                  onChange={(e) => {
                    query(e.target.value);
                    paginate(0);
                  }}
                />
              </div>
            </div>
            <div className="hidden grid-cols-[1.7fr_.75fr_1fr_1fr] gap-3 bg-muted/40 px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground xl:grid">
              <span>Member</span>
              <span>Status</span>
              <span>Portfolio</span>
              <span className="text-right">Actions</span>
            </div>
            <div className="divide-y">
              {rows.slice(page * 20, page * 20 + 20).map((person) => {
                const state = stateOf(person);
                return (
                  <article
                    key={person.id}
                    className="grid grid-cols-2 items-center gap-3 px-5 py-5 text-xs xl:grid-cols-[1.7fr_.75fr_1fr_1fr]"
                  >
                    <div className="col-span-2 flex min-w-0 items-center gap-3 xl:col-span-1">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                        {person.full_name
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((n) => n[0])
                          .join('')
                          .toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold">{person.full_name}</h3>
                        <p className="mt-1 truncate text-muted-foreground" title={person.email}>
                          {person.email}
                        </p>
                      </div>
                    </div>
                    <span
                      className={
                        'w-fit rounded-full px-2.5 py-1 text-[11px] font-semibold ' +
                        (state === 'Director'
                          ? 'bg-primary/10 text-primary'
                          : state === 'Active'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : state === 'Inactive'
                              ? 'bg-muted text-muted-foreground'
                              : 'bg-amber-500/10 text-amber-800 dark:text-amber-200')
                      }
                    >
                      {state}
                    </span>
                    <div className="text-right text-muted-foreground xl:text-left">
                      <p className="flex items-center justify-end gap-1 xl:justify-start">
                        <Building2 size={14} />
                        {person.projects.length} projects
                      </p>
                      {person.role === 'sales_rep' && (
                        <p className="mt-1">{counts.get(person.id) ?? 0} listings</p>
                      )}
                    </div>
                    <div className="col-span-2 flex flex-wrap justify-end gap-2 xl:col-span-1">
                      {person.role === 'admin' ? (
                        <span className="text-muted-foreground">Your account</span>
                      ) : (
                        <>
                          {person.role==='sales_rep'&&<Button size="sm" variant="outline" onClick={()=>open({kind:'permissions',person})}>Permissions</Button>}
                          {person.role === 'sales_rep' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => open({ kind: 'listings', person })}
                            >
                              Listings
                            </Button>
                          )}
                          <Button
                            variant={state === 'Pending' ? 'default' : 'secondary'}
                            size="sm"
                            onClick={() => open({ kind: 'access', person })}
                          >
                            {person.role === 'inactive'
                              ? 'Reactivate'
                              : person.role === 'pending'
                                ? 'Review'
                                : 'Access'}
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            {!rows.length && (
              <p className="p-8 text-center text-sm text-muted-foreground">
                No team members match this view.
              </p>
            )}
            {people.length === 1 && !search && filter === 'All' && (
              <div className="mx-4 mb-4 rounded-xl border border-dashed bg-muted/30 p-6 text-center">
                <Users className="mx-auto mb-2 size-6 text-primary" />
                <h3 className="text-sm font-semibold">Add your first representative</h3>
                <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                  Invite a member, approve their projects, then assign individual listings. Unassigned
                  units stay visible only to directors.
                </p>
              </div>
            )}
            <footer className="flex items-center justify-between border-t px-5 py-3 text-xs text-muted-foreground">
              {rows.length} members
              {rows.length > 20 && (
                <div>
                  <Button size="sm" variant="ghost" disabled={!page} onClick={() => paginate(page - 1)}>
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={(page + 1) * 20 >= rows.length}
                    onClick={() => paginate(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </footer>
          </section>
          {modal?.kind === 'invite' && <Invite close={close} saved={saved} direct={direct} />}
          {reviewing && (
            <AccessDialog key={reviewing.id + reviewing.updated_at + reviewing.verified} person={reviewing} team={team} close={close} saved={saved} />
          )}
          {modal?.kind==='permissions'&&<Permissions person={modal.person} close={close}/>}
          {modal?.kind === 'listings' && (
            <Assignments person={modal.person} team={team} close={close} saved={saved} />
          )}
        </>
      )}
    </div>
  );
}
