import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import type { Profile, UnitStatus } from '@/lib/types/crm';

export type Member = Profile & { projects: string[]; verified: boolean; invited: boolean };
export type Project = { id: string; name: string };
export type Unit = {
  id: string;
  unit_number: string;
  listing_name: string | null;
  assigned_to: string | null;
  updated_at: string;
  status: UnitStatus;
  building: { name: string; project_id: string };
};
export type Directory = { people: Member[]; projects: Project[]; units: Unit[] };
export function database() {
  const db = createClient();
  if (!db) throw Error('Team management needs a connected workspace.');
  return db;
}
export function stateOf(m: Member) {
  if (m.role === 'admin') return 'Director';
  if (m.role === 'inactive') return 'Inactive';
  if (m.role === 'sales_rep') return 'Active';
  return m.verified ? 'Pending' : m.invited ? 'Invited' : 'Unverified';
}
export async function loadDirectory(signal: AbortSignal): Promise<Directory> {
  if (isNodeApiMode()) {
    const [membersRaw, projectsRaw, buildingsRaw, unitsRaw] = await Promise.all([
      nodeApi.team.listMembers(),
      nodeApi.projects.listProjects(),
      nodeApi.projects.listBuildings(),
      nodeApi.projects.listUnits(),
    ]);
    const people = (membersRaw as Array<
      Profile & { project_access: Array<{ project_id: string; can_edit: boolean }> }
    >).map((m) => ({
      ...m,
      projects: m.project_access.map((a) => a.project_id),
      verified: m.role !== 'pending',
      invited: m.role === 'pending',
    }));
    const buildingById = new Map(buildingsRaw.map((b) => [b.id, b]));
    const units: Unit[] = unitsRaw.map((u) => {
      const b = buildingById.get(u.building_id);
      return {
        id: u.id,
        unit_number: u.unit_number,
        listing_name: u.listing_name ?? null,
        assigned_to: u.assigned_to ?? null,
        updated_at: u.updated_at,
        status: u.status,
        building: { name: b?.name ?? 'Building', project_id: b?.project_id ?? '' },
      };
    });
    return {
      people,
      projects: projectsRaw.map((p) => ({ id: p.id, name: p.name })),
      units,
    };
  }
  const db = database();
  const [members, projects] = await Promise.all([
    db.rpc('team_members').abortSignal(signal),
    db
      .from('map_project_access')
      .select('project:projects(id,name)')
      .eq('can_edit', true)
      .abortSignal(signal),
  ]);
  if (members.error?.code === 'PGRST202')
    throw Error('Team Management needs database migration 007. Apply it in Supabase, then retry.');
  if (members.error || projects.error)
    throw Error('Unable to load the team. Check your connection and team permissions.');
  if (!members.data?.length) throw Error('You need director access to an editable project.');
  const units: Unit[] = [];
  for (;;) {
    const { data, error } = await db
      .from('units')
      .select(
        'id,unit_number,listing_name,assigned_to,updated_at,status,building:buildings!inner(name,project_id)',
      )
      .order('id')
      .range(units.length, units.length + 499)
      .abortSignal(signal)
      .returns<Unit[]>();
    if (error) throw Error('Could not load current assignments.');
    units.push(...data);
    if (data.length < 500) break;
  }
  const managed = (projects.data as unknown as { project: Project }[])
    .map((x) => x.project)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  const scope = new Set(managed.map((p) => p.id));
  return {
    people: members.data,
    projects: managed,
    units: units.filter((u) => scope.has(u.building.project_id)),
  };
}
export async function updateTeam(action: 'team_access' | 'team_assign', args: Record<string, unknown>) {
  if (isNodeApiMode()) {
    if (action === 'team_access') {
      await nodeApi.team.setProjectAccess({
        user_id: String(args.member ?? args.user_id),
        project_id: String(args.project ?? args.project_id),
        grant: Boolean(args.grant ?? true),
        can_edit: Boolean(args.can_edit ?? false),
      });
    } else {
      await nodeApi.team.assignUnit(
        String(args.unit ?? args.unit_id),
        (args.rep ?? args.assigned_to ?? null) as string | null,
      );
    }
    return;
  }
  const { error } = await database().rpc(action, args);
  if (error)
    throw Error(
      error.code === 'P0001' ? error.message : 'Could not save changes. Refresh the team and try again.',
    );
}
