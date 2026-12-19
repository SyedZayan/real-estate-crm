-- 011 | Lead management and activity history. Apply after 010.
begin;
alter table public.leads
 add column priority text not null default 'Warm' check(priority in ('Hot','Warm','Cold')),
 add column lost_reason text check(length(lost_reason)<=300),
 add column archived_at timestamptz;
create index lead_notes_page on public.lead_notes(lead_id,created_at desc,id desc);
create index leads_pipeline on public.leads(archived_at,created_at desc,id desc);
create index leads_owner_pipeline on public.leads(assigned_to,created_at desc) where archived_at is null;
grant insert(priority,lost_reason), update(first_name,last_name,phone,email,budget_min,budget_max,
 preferred_type,source,priority,lost_reason,archived_at) on public.leads to authenticated;

create table public.lead_activity(
 id bigint generated always as identity primary key,
 lead_id uuid not null references public.leads(id) on delete cascade,
 actor_id uuid, actor_name text, happened_at timestamptz not null default clock_timestamp(),
 event text not null, changes jsonb not null default '{}'
);
create index lead_activity_page on public.lead_activity(lead_id,id desc);
alter table public.lead_activity enable row level security;
revoke all on public.lead_activity from public,anon,authenticated;
grant select on public.lead_activity to authenticated;
create policy read_lead_history on public.lead_activity for select to authenticated
 using(exists(select 1 from public.leads l where l.id=lead_id));

-- Canonical contact keys. Preserve pre-existing duplicates without discarding records.
create function public.lead_phone(raw text) returns text immutable language sql set search_path='' as $$
 with n as (select regexp_replace(regexp_replace(raw,'[^0-9]','','g'),'^00','') d)
 select case when d ~ '^03[0-9]{9}$' then '92'||substr(d,2) else d end from n
$$;
create index lead_contact_phone on public.leads(public.lead_phone(phone));
create index lead_contact_email on public.leads(lower(trim(email)));

create function public.guard_lead() returns trigger language plpgsql security definer set search_path='' as $$
declare digits text; mail text; check_phone boolean; check_mail boolean;
begin
 if tg_op='UPDATE' then
  if old.archived_at is distinct from new.archived_at then
   if not public.team_director() then raise exception 'Director access required.'; end if;
   if new.archived_at is not null then new.archived_at:=clock_timestamp(); end if;
  elsif old.archived_at is not null then raise exception 'Restore the lead before making changes.';
  end if;
  if new.stage is distinct from old.stage and new.stage<>'Booked'
    and exists(select 1 from public.bookings where lead_id=new.id and status='Confirmed')
    then raise exception 'Resolve the confirmed booking before changing the stage.'; end if;
 end if;
 if new.stage='Lost' then
  new.lost_reason:=nullif(trim(new.lost_reason),'');
  if new.lost_reason is null and (tg_op='INSERT' or old.stage is distinct from 'Lost' or old.lost_reason is not null)
   then raise exception 'Enter a reason for losing this lead.'; end if;
 else new.lost_reason:=null; end if;
 if tg_op='INSERT' or (new.budget_min,new.budget_max) is distinct from (old.budget_min,old.budget_max) then
  if new.budget_min<0 or new.budget_max<0 or (new.budget_max>0 and new.budget_max<new.budget_min)
   then raise exception 'Check the budget range.'; end if;
 end if;
 digits:=public.lead_phone(new.phone); mail:=nullif(lower(trim(new.email)),'');
 check_phone:=tg_op='INSERT' or digits is distinct from public.lead_phone(old.phone);
 check_mail:=mail is not null and (tg_op='INSERT' or mail is distinct from lower(trim(old.email)));
 if check_phone and length(digits) not between 7 and 15 then raise exception 'Enter a valid phone number.'; end if;
 -- Serialize competing writes by normalized key, including records the caller cannot view.
 if check_phone then perform pg_advisory_xact_lock(11,hashtext(digits)); end if;
 if check_mail then perform pg_advisory_xact_lock(12,hashtext(mail)); end if;
 if (check_phone and exists(select 1 from public.leads where public.lead_phone(phone)=digits and id<>new.id))
 or (check_mail and exists(select 1 from public.leads where lower(trim(email))=mail and id<>new.id))
 then raise exception 'This phone or email already belongs to a lead. Check archived leads or contact a director.' using errcode='23505'; end if;
 new.updated_at:=clock_timestamp();
 return new;
end $$;
create trigger lead_validation before insert or update on public.leads for each row execute function public.guard_lead();

create function public.record_lead_event(target uuid,kind text,details jsonb) returns void
language sql security definer set search_path='' as $$
 insert into public.lead_activity(lead_id,actor_id,actor_name,event,changes)
 values(target,auth.uid(),(select full_name from public.profiles where id=auth.uid()),kind,details)
$$;
revoke all on function public.record_lead_event(uuid,text,jsonb) from public,anon,authenticated;

create function public.audit_lead() returns trigger language plpgsql security definer set search_path='' as $$
declare delta jsonb:='{}'; key text; kind text:='Lead updated'; before_row jsonb; after_row jsonb;
begin
 if tg_table_name='lead_notes' then
  if not exists(select 1 from public.leads where id=new.lead_id and archived_at is null for share)
   then raise exception 'Restore the lead before adding notes.'; end if;
  perform public.record_lead_event(new.lead_id,case when new.follow_up_date is null then 'Note added' else 'Follow-up scheduled' end,
   jsonb_strip_nulls(jsonb_build_object('due',new.follow_up_date)));
  return new;
 end if;
 if tg_op='INSERT' then kind:='Lead created'; before_row:='{}';
 else
  before_row:=to_jsonb(old);
  if new.archived_at is distinct from old.archived_at then
   kind:=case when new.archived_at is null then 'Lead restored' else 'Lead archived' end;
  end if;
 end if;
 after_row:=to_jsonb(new);
 foreach key in array array['stage','priority','source','preferred_type','budget_min','budget_max','lost_reason','assigned_to','first_name','last_name','phone','email'] loop
  if (before_row->>key) is distinct from (after_row->>key) then
   if key='assigned_to' then
    delta:=delta||jsonb_build_object(key,jsonb_build_array(
     (select full_name from public.profiles where id=(before_row->>key)::uuid),
     (select full_name from public.profiles where id=new.assigned_to)));
   elsif key in ('phone','email','first_name','last_name') then
    if tg_op='UPDATE' then delta:=delta||jsonb_build_object(key,'Changed'); end if;
   elsif tg_op='UPDATE' or key in ('stage','priority','lost_reason') then
    delta:=delta||jsonb_build_object(key,jsonb_build_array(before_row->>key,after_row->>key));
   end if;
  end if;
 end loop;
 if delta<>'{}' or kind<>'Lead updated' then perform public.record_lead_event(new.id,kind,delta); end if;
 return new;
end $$;
create trigger lead_audit after insert or update on public.leads for each row execute function public.audit_lead();
create trigger lead_note_audit after insert on public.lead_notes for each row execute function public.audit_lead();

create function public.log_lead_contact(target uuid,channel text) returns void language plpgsql security definer set search_path='' as $$
begin
 if channel is null or channel not in ('Call','WhatsApp','Email') or not exists(
  select 1 from public.leads where id=target and public.can_work_lead(assigned_to) and archived_at is null for share)
 then raise exception 'Contact action unavailable.'; end if;
 perform public.record_lead_event(target,channel||' link opened','{}');
end $$;
revoke all on function public.log_lead_contact(uuid,text) from public,anon;
grant execute on function public.log_lead_contact(uuid,text) to authenticated;

create or replace function public.dashboard_summary(day_start timestamptz,day_end timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
 with stages as (select stage,count(*) n from public.leads where archived_at is null group by stage)
 select jsonb_build_object(
 'totalLeads',coalesce(sum(n),0),'activeLeads',coalesce(sum(n) filter(where stage not in ('Booked','Lost')),0),
 'bookedLeads',coalesce(sum(n) filter(where stage='Booked'),0),
 'leadsByStage',coalesce(jsonb_object_agg(stage,n),'{}'::jsonb),
 'availableUnits',(select count(*) from public.units where status='Available'),
 'bookedUnits',(select count(*) from public.units where status='Booked'),
 'bookingTotals',public.booking_totals(),
 'followUpsToday',(select count(*) from public.lead_notes where exists(select 1 from public.leads l where l.id=lead_id and l.archived_at is null) and is_completed is not true
 and follow_up_date>=day_start and follow_up_date<day_end)
 ) from stages
$$;
revoke all on function public.booking_totals(),public.dashboard_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.booking_totals(),public.dashboard_summary(timestamptz,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;


