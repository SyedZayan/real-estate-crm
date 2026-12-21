-- Install once after 004. Existing accounts retain their current capabilities.
alter table public.profiles add column disabled_actions text[] not null default '{}',
 add column permission_version int not null default 0;
create table public.permission_history(
 member uuid references public.profiles, version int, changed_by uuid references public.profiles,
 changed_at timestamptz not null default clock_timestamp(), disabled text[] not null,
 primary key(member,version)
);
revoke all on public.permission_history from public,anon,authenticated;

create function public.rep_permissions(member_id uuid,expected int default null,disabled text[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.profiles;
begin
 if not public.team_director() or member_id=auth.uid() then raise exception 'Director required' using errcode='42501'; end if;
 select * into p from public.profiles where id=member_id and role='sales_rep' for update;
 if not found or not exists(select from public.team_members() where id=member_id)
 then raise exception 'Member unavailable' using errcode='42501'; end if;
 if disabled is not null then
  if expected is distinct from p.permission_version then raise exception 'Permissions changed. Reopen this member.'; end if;
  if not(disabled <@ array['create','edit','tasks','visits','book','share','documents','upload','reports','ledger','assistant']::text[])
    or cardinality(disabled)>11 or array_position(disabled,null) is not null
    or ('documents'=any(disabled) and not ('upload'=any(disabled)))
    then raise exception 'Invalid permissions'; end if;
  update public.profiles set disabled_actions=disabled, permission_version=permission_version+1
   where id=member_id returning * into p;
  insert into public.permission_history values(member_id,p.permission_version,auth.uid(),clock_timestamp(),disabled);
 end if;
 return jsonb_build_object('version',p.permission_version,'disabled',p.disabled_actions,'history',(
 select coalesce(jsonb_agg(t order by t.version desc),'[]') from (
 select h.version,h.changed_at,h.disabled,u.full_name from public.permission_history h join public.profiles u on u.id=h.changed_by
 where h.member=member_id order by h.version desc limit 10) t));
end $$;
revoke all on function public.rep_permissions(uuid,int,text[]) from public,anon;
grant execute on function public.rep_permissions(uuid,int,text[]) to authenticated;

-- Restrict file visibility even on secondary paths such as expiry notifications.
create policy document_permission on public.documents as restrictive for all to authenticated
 using((select not ('documents'=any(disabled_actions)) from public.profiles where id=auth.uid()));
create policy upload_permission on public.documents as restrictive for insert to authenticated
 with check((select not ('upload'=any(disabled_actions)) from public.profiles where id=auth.uid()));
alter view public.inbox rename to before_permissions_inbox;
create view public.inbox with(security_invoker=true) as
 select * from public.before_permissions_inbox where notice not like 'payment-%' or
 (select not ('ledger'=any(disabled_actions)) from public.profiles where id=auth.uid());
revoke all on public.inbox from public,anon;
grant select on public.inbox to authenticated;

-- Only Node may exchange invitations and access customer sessions.
create table public.customer_access(
 lead_id uuid primary key references public.leads on delete cascade,
 issued_by uuid not null references public.profiles, issued_at timestamptz not null default now(),
 invitation text unique, expires timestamptz not null, session_digest text unique, opened_at timestamptz,
 agreements uuid[] not null default '{}', revoked_at timestamptz
);
revoke all on public.customer_access from public,anon,authenticated;
create function public.manage_portal(target uuid,operation text,digest text,selected uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare entry public.customer_access; available jsonb;
begin
 if not public.team_director() then raise exception 'Director required' using errcode='42501'; end if;
 perform 1 from public.leads where id=target and archived_at is null for update;
 if not found then raise exception 'Lead unavailable'; end if;
 -- A director must control every project included in the customer's account.
 if operation<>'revoke' and exists(select from public.bookings b join public.units u on u.id=b.unit_id
 join public.buildings h on h.id=u.building_id where b.lead_id=target and b.status='Confirmed'
 and not exists(select from public.map_project_access a where a.user_id=auth.uid() and a.project_id=h.project_id and a.can_edit))
 then raise exception 'Project access required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.title,'unit',u.unit_number)),'[]') into available
 from public.documents d join public.bookings b on b.id=d.booking_id join public.units u on u.id=b.unit_id
 where b.lead_id=target and b.status='Confirmed' and d.category='Agreement' and d.status='Verified'
 and d.archived_at is null and (d.expires is null or d.expires>=current_date);
 if operation='issue' then
  if digest is null or selected is null or exists(select from unnest(selected) s where not exists(
   select from jsonb_array_elements(available) a where (a->>'id')::uuid=s))
  then raise exception 'Check selected agreements'; end if;
  insert into public.customer_access(lead_id,issued_by,invitation,expires,agreements)
   values(target,auth.uid(),digest,now()+interval '24 hours',selected)
   on conflict(lead_id) do update set issued_by=auth.uid(),issued_at=now(),expires=excluded.expires,
    invitation=excluded.invitation,agreements=selected,opened_at=null,session_digest=null,revoked_at=null;
  perform public.record_lead_event(target,'Customer portal invitation created','{}');
 elsif operation='revoke' then
  update public.customer_access set invitation=null,session_digest=null,revoked_at=now() where lead_id=target;
  perform public.record_lead_event(target,'Customer portal access revoked','{}');
 end if;
 select * into entry from public.customer_access where lead_id=target;
 return jsonb_build_object('available',available,'selected',entry.agreements,'expires',entry.expires,
 'state',case when entry.revoked_at is not null then 'Revoked' when entry.expires<now() then 'Expired'
 when entry.session_digest is not null then 'Active' when entry.invitation is not null then 'Invited' else 'Closed' end);
end $$;
revoke all on function public.manage_portal(uuid,text,text,uuid[]) from public,anon;
grant execute on function public.manage_portal(uuid,text,text,uuid[]) to authenticated;

create function public.end_customer_access() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.customer_access set invitation=null,session_digest=null,revoked_at=now() where lead_id=new.id;
 return new;
end $$;
create trigger close_portal after update of archived_at,email,phone on public.leads for each row
 when (new.archived_at is not null or old.email is distinct from new.email or old.phone is distinct from new.phone)
 execute function public.end_customer_access();
create index portal_bookings on public.bookings(lead_id,booking_date desc) where status='Confirmed';
create index portal_visits on public.site_visits(lead_id,starts) where status='Scheduled';
