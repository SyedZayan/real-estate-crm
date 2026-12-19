begin;
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check(role in ('admin','sales_rep','pending','inactive'));
alter table public.profiles alter column role set default 'pending';
-- Auth metadata is supplied by the registrant. Never use it for authorization.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,email,full_name,phone,role)
 values(new.id,new.email,coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),split_part(new.email,'@',1)),
 new.raw_user_meta_data->>'phone','pending');
 return new;
end $$;
revoke insert,update,delete on public.profiles from anon,authenticated;
revoke select on public.profiles from anon;
grant update(full_name,phone,avatar_url,updated_at) on public.profiles to authenticated;
alter policy map_profile_scope on public.profiles using(id=(select auth.uid()));

create function public.team_director() returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_admin() and exists(select 1 from public.map_project_access where user_id=auth.uid() and can_edit)
$$;

-- This CRM has one workspace. Directors can manage a member only if they
-- manage every project the member belongs to, including during deactivation.
create function public.team_members() returns table(
 id uuid,full_name text,email text,role text,verified boolean,invited boolean,
 projects uuid[],updated_at timestamptz,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select p.id,p.full_name,u.email::text,p.role,u.email_confirmed_at is not null,u.invited_at is not null,
 array(select a.project_id from public.map_project_access a where a.user_id=p.id order by a.project_id),
 p.updated_at,p.created_at
 from public.profiles p join auth.users u on u.id=p.id
 where public.team_director() and (p.id=auth.uid() or (p.role<>'admin' and not exists(
 select 1 from public.map_project_access a where a.user_id=p.id and not exists(
 select 1 from public.map_project_access mine where mine.user_id=auth.uid() and mine.can_edit and mine.project_id=a.project_id))))
 order by p.created_at desc
$$;

create function public.team_access(member uuid, expected timestamptz, selected uuid[], deactivate boolean, release_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare current_member record; affected uuid[];
begin
 if not public.team_director() or member=auth.uid() or selected is null or deactivate is null then
 raise exception 'Director access required.'; end if;
 perform 1 from public.profiles where id=member for update;
 select * into current_member from public.team_members() t where t.id=member and t.role<>'admin';
 if not found or current_member.updated_at is distinct from expected then
 raise exception 'Access has changed. Refresh the team and try again.'; end if;
 if deactivate then selected:='{}';
 elsif not current_member.verified then raise exception 'Verify the email before approval.';
 elsif cardinality(selected)=0 then raise exception 'Choose at least one project.'; end if;
 if exists(select 1 from unnest(selected) s where not exists(
 select 1 from public.map_project_access a where a.project_id=s and a.user_id=auth.uid() and a.can_edit))
 then raise exception 'A selected project is outside your access.'; end if;

 delete from public.map_project_access where user_id=member and not(project_id=any(selected));
 insert into public.map_project_access(user_id,project_id,can_edit)
 select member,s,false from (select distinct unnest(selected) s) q
 on conflict(user_id,project_id) do update set can_edit=false;
 select array(select u.id from public.units u join public.buildings b on b.id=u.building_id
 where u.assigned_to=member and not(b.project_id=any(selected)) order by u.id for update of u) into affected;
 if affected is distinct from array(select unnest(release_ids) order by 1) then
 raise exception 'Assignments changed. Refresh and review the affected listings.'; end if;
 update public.units set assigned_to=null,updated_at=clock_timestamp() where id=any(affected);
 update public.profiles set role=case when deactivate then 'inactive' else 'sales_rep' end,
 updated_at=clock_timestamp() where id=member;
end $$;

-- Serialize assignment against a simultaneous loss of project access,
-- including edits made through the existing single-listing editor.
create function public.check_listing_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.assigned_to is not null then
 perform 1 from public.map_project_access a join public.buildings b on b.project_id=a.project_id
 join public.profiles p on p.id=a.user_id where b.id=new.building_id and a.user_id=new.assigned_to
 and p.role='sales_rep' for share of a;
 if not found then raise exception 'Representative no longer has project access.'; end if;
 end if;
 return new;
end $$;
create trigger check_listing_member before insert or update of assigned_to,building_id on public.units
 for each row execute function public.check_listing_member();

create function public.team_assign(member uuid, changes jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare item record;
begin
 if not public.team_director() or jsonb_typeof(changes) is distinct from 'array'
 or jsonb_array_length(changes) not between 1 and 500 then raise exception 'Select 1 to 500 listings.'; end if;
 if not exists(select 1 from public.team_members() m where m.id=member and m.role='sales_rep')
 then raise exception 'Choose an active sales representative.'; end if;
 for item in select * from jsonb_to_recordset(changes) x(id uuid,expected timestamptz,assign boolean) order by id loop
 update public.units u set assigned_to=case when item.assign then member else null end,updated_at=clock_timestamp()
 from public.buildings b join public.map_project_access a on a.project_id=b.project_id
 where u.id=item.id and u.updated_at=item.expected and b.id=u.building_id
 and a.user_id=auth.uid() and a.can_edit and (item.assign or (item.assign=false and u.assigned_to=member));
 if not found then raise exception 'A listing changed or is unavailable. Refresh and try again.'; end if;
 end loop;
end $$;
revoke all on function public.team_director(),public.team_members(),public.team_access(uuid,timestamptz,uuid[],boolean,uuid[]),public.team_assign(uuid,jsonb),public.check_listing_member() from public,anon;
grant execute on function public.team_director(),public.team_members(),public.team_access(uuid,timestamptz,uuid[],boolean,uuid[]),public.team_assign(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
