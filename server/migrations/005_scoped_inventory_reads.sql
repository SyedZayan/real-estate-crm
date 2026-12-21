-- This workspace uses explicit project membership for authenticated reads.
-- No anonymous access. This intentionally limits team directory visibility.
begin;
create policy map_profile_scope on public.profiles as restrictive for select to authenticated
  using (id=(select auth.uid()) and exists(select 1 from public.map_project_access));
create policy map_project_scope on public.projects as restrictive for select to authenticated
  using (id in (select project_id from public.map_project_access));
create policy map_building_scope on public.buildings as restrictive for select to authenticated
  using (project_id in (select project_id from public.map_project_access));
create policy map_unit_scope on public.units as restrictive for select to authenticated
  using (building_id in (select id from public.buildings));
grant select on public.profiles,public.projects,public.buildings,public.units to authenticated;
commit;
