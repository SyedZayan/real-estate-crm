-- Requires 007. Leads belong to the workspace, not to individual projects.
begin;
revoke all on public.leads, public.lead_notes from public, anon, authenticated;
grant select, insert(first_name,last_name,email,phone,budget_min,budget_max,preferred_type,source,stage,assigned_to,created_by),
 update(stage,assigned_to,updated_at) on public.leads to authenticated;
grant select, insert(lead_id,author_id,note,follow_up_date) on public.lead_notes to authenticated;

create function public.can_work_lead(owner_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.team_director() or exists (
  select 1 from public.profiles p join public.map_project_access a on a.user_id=p.id
  where p.id=auth.uid() and p.role='sales_rep' and owner_id=p.id
 )
$$;
revoke all on function public.can_work_lead(uuid) from public,anon;
grant execute on function public.can_work_lead(uuid) to authenticated;

-- Restrict the original permissive policies on every read and write.
create policy lead_scope on public.leads as restrictive for all to authenticated
 using (public.can_work_lead(assigned_to)) with check (public.can_work_lead(assigned_to));
create policy lead_creator on public.leads as restrictive for insert to authenticated
 with check (created_by=auth.uid());
create policy note_scope on public.lead_notes as restrictive for all to authenticated
 using (exists(select 1 from public.leads l where l.id=lead_id))
 with check (author_id=auth.uid() and exists(select 1 from public.leads l where l.id=lead_id));

create function public.check_lead_owner() returns trigger language plpgsql set search_path='' as $$
begin
 if new.assigned_to is not null and new.assigned_to is distinct from auth.uid()
 and not exists(select 1 from public.team_members() m where m.id=new.assigned_to
 and m.role='sales_rep' and cardinality(m.projects)>0) then
  raise exception 'Select an active team member.' using errcode='42501';
 end if;
 return new;
end $$;
create trigger check_lead_owner before insert or update of assigned_to on public.leads
 for each row when (current_user='authenticated') execute function public.check_lead_owner();

-- The booking RPC bypasses RLS. Lock and authorize the lead before modifying it.
create or replace function public.book_property_unit(p_lead_id uuid,p_unit_id uuid,p_booked_by uuid,p_amount numeric,p_notes text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.units u join public.buildings b on b.id=u.building_id
 join public.map_project_access a on a.project_id=b.project_id
 where u.id=p_unit_id and a.user_id=auth.uid() and p_booked_by=auth.uid()
 and (public.is_admin() or u.assigned_to=auth.uid()) for update of u;
 if not found then raise exception 'Listing is unavailable or access was removed.'; end if;
 perform 1 from public.leads l where l.id=p_lead_id and public.can_work_lead(l.assigned_to) for update;
 if not found then raise exception 'Lead unavailable or access removed.'; end if;
 return public.book_unit_internal(p_lead_id,p_unit_id,p_booked_by,p_amount,p_notes);
end $$;
revoke all on function public.book_property_unit(uuid,uuid,uuid,numeric,text) from public,anon;
grant execute on function public.book_property_unit(uuid,uuid,uuid,numeric,text) to authenticated;
notify pgrst,'reload schema';
commit;

