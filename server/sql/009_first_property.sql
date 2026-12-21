-- Install in each Node office database. No grants or sample inventory are created.
-- The security definer checks the whole office, including projects hidden by RLS.
create or replace function public.team_director() returns boolean
language sql stable security definer set search_path='' as $$
  select public.is_admin() and (
    exists (select 1 from public.map_project_access where user_id=auth.uid() and can_edit)
    or not exists (select 1 from public.projects)
  )
$$;
revoke all on function public.team_director() from public, anon;
grant execute on function public.team_director() to authenticated;
