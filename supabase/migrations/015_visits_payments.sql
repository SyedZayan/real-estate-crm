-- Requires 013. Sharing (014) is independent.
begin;
create table public.site_visits(
 id uuid primary key default gen_random_uuid(),
 lead_id uuid not null references public.leads,
 unit_id uuid not null references public.units,
 agent uuid not null references public.profiles,
 agent_name text not null,
 starts timestamptz not null, minutes int not null check(minutes in (30,60,90,120)),
 location text not null check(length(trim(location)) between 1 and 180),
 status text not null check(status in ('Scheduled','Completed','Cancelled','No show')),
 outcome text check(length(outcome)<=800),
 revision int not null default 1
);
create index visits_schedule on public.site_visits(starts,id);
create index visits_agent_time on public.site_visits(agent,starts) where status='Scheduled';
alter table public.site_visits enable row level security;
create policy visible_visits on public.site_visits for select to authenticated using(
 (agent=auth.uid() or public.team_director())
 and exists(select from public.leads l where l.id=lead_id)
 and exists(select from public.units u where u.id=unit_id));
revoke all on public.site_visits from public,anon,authenticated;
grant select on public.site_visits to authenticated;
create view public.visit_calendar with(security_invoker=true) as
 select v.*,concat_ws(' ',l.first_name,l.last_name) person,coalesce(u.listing_name,u.unit_number) listing
 from public.site_visits v join public.leads l on l.id=v.lead_id join public.units u on u.id=v.unit_id;
revoke all on public.visit_calendar from public,anon;
grant select on public.visit_calendar to authenticated;

create function public.save_visit(buyer uuid,property_id uuid,host uuid,appointment timestamptz,
 duration_minutes int,meeting_point text,visit_status text,result text,visit_id uuid,expected int)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v public.site_visits; caller uuid:=auth.uid(); director boolean:=public.team_director();
 owner_id uuid; unit_owner uuid; project uuid; available boolean; archived boolean;
 host_name text; actor text; event_name text; unit_name text;
begin
 select full_name into actor from public.profiles where id=caller;
 if visit_id is not null then
  select * into strict v from public.site_visits where id=visit_id for update;
  if v.revision is distinct from expected or v.status<>'Scheduled' or
    (v.lead_id,v.unit_id) is distinct from (buyer,property_id) or
    (not director and caller is distinct from v.agent) then raise exception 'Visit changed or inaccessible'; end if;
  if visit_status<>'Scheduled' and (host,appointment,duration_minutes,meeting_point) is distinct from
    (v.agent,v.starts,v.minutes,v.location) then raise exception 'Save schedule changes separately'; end if;
 elsif visit_status is distinct from 'Scheduled' then raise exception 'Schedule a visit first';
 end if;
 -- Serialize competing appointments even when they have different hosts.
 perform pg_advisory_xact_lock(hashtextextended(buyer::text,16));
 perform pg_advisory_xact_lock(hashtextextended(property_id::text,17));
 select assigned_to,archived_at is not null into strict owner_id,archived from public.leads where id=buyer for share;
 select u.assigned_to,b.project_id,u.status='Available',coalesce(u.listing_name,u.unit_number)
 into strict unit_owner,project,available,unit_name from public.units u join public.buildings b on b.id=u.building_id
 where u.id=property_id for share of u;
 if not public.can_work_lead(owner_id) or not exists(select from public.map_project_access
  where project_id=project and user_id=caller and (director or (caller=unit_owner and caller=host)))
 then raise exception 'Visit access denied'; end if;
 select full_name into strict host_name from public.profiles p where p.id=host and
 (visit_status<>'Scheduled' or (director and host=caller) or
 (p.role='sales_rep' and host=owner_id and host=unit_owner and
 exists(select from public.map_project_access where user_id=host and project_id=project)));
 if visit_status='Scheduled' then
  if archived or not available or appointment<=now() or not isfinite(appointment) then raise exception 'Choose an active lead, available unit and future time'; end if;
  perform pg_advisory_xact_lock(hashtextextended(host::text,15));
  if exists(select from public.site_visits s where s.id is distinct from visit_id and s.status='Scheduled'
    and (s.agent=host or s.unit_id=property_id or s.lead_id=buyer)
    and s.starts>appointment-interval '2 hours' and s.starts<appointment+make_interval(mins=>duration_minutes)
    and s.starts+make_interval(mins=>s.minutes)>appointment)
  then raise exception 'Time conflict for this agent, property or lead'; end if;
 elsif nullif(trim(result),'') is null or (visit_status<>'Cancelled' and appointment>now()) then
  raise exception 'Enter an outcome after the visit starts or cancel with a reason';
 end if;
 if visit_id is null then
  insert into public.site_visits(lead_id,unit_id,agent,agent_name,starts,minutes,location,status)
  values(buyer,property_id,host,host_name,appointment,duration_minutes,meeting_point,visit_status) returning id into visit_id;
  event_name:='Site visit scheduled';
 else
  update public.site_visits set agent=host,agent_name=host_name,starts=appointment,minutes=duration_minutes,
   location=meeting_point,status=visit_status,outcome=case when visit_status<>'Scheduled' then result end,revision=revision+1
   where id=visit_id;
  event_name:=case when visit_status='Scheduled' then 'Site visit rescheduled' else 'Site visit · '||visit_status end;
 end if;
 insert into public.lead_activity(lead_id,actor_id,actor_name,event,changes)
 values(buyer,caller,actor,event_name,jsonb_build_object('task',unit_name||' · '||host_name,'due',appointment)
 ||case when visit_status='Scheduled' then '{}'::jsonb else jsonb_build_object('visit_outcome',result) end);
 return visit_id;
end $$;

-- Extend the existing bell without adding another polling loop.
alter view public.inbox rename to crm_inbox;
create view public.inbox with(security_invoker=true) as
 select * from public.crm_inbox union all
 select 'visit-'||v.id||'-'||v.revision,v.lead_id,v.person,'Site visit · '||v.listing,v.starts,r.notice is null
 from public.visit_calendar v left join public.notice_reads r on r.user_id=auth.uid() and r.notice='visit-'||v.id||'-'||v.revision
 where v.status='Scheduled' and v.starts between now()-interval '1 day' and now()+interval '1 hour';
revoke all on public.inbox from public,anon;
grant select on public.inbox to authenticated;

create table public.installments(
 booking_id uuid references public.bookings, seq int check(seq between 1 and 120),
 due date not null, amount numeric(14,2) not null check(amount>0),
 token_credit numeric(14,2) not null default 0 check(token_credit>=0 and (seq=1 or token_credit=0)),
 created_by uuid not null references public.profiles,created_at timestamptz not null default now(),
 primary key(booking_id,seq)
);
create table public.receipts(
 id uuid primary key default gen_random_uuid(), booking_id uuid not null, seq int not null,
 foreign key(booking_id,seq) references public.installments,
 amount numeric(14,2) not null check(amount>0), reference text not null check(length(trim(reference)) between 1 and 80),
 recorded_by uuid not null references public.profiles, recorded_at timestamptz not null default clock_timestamp()
);
create unique index receipt_reference on public.receipts(lower(trim(reference)));
create index receipt_schedule on public.receipts(booking_id,seq);
alter table public.installments enable row level security;
alter table public.receipts enable row level security;
create policy visible_schedule on public.installments for select to authenticated using(exists(select from public.bookings b where b.id=booking_id));
create policy visible_receipts on public.receipts for select to authenticated using(exists(select from public.bookings b where b.id=booking_id));
revoke all on public.installments,public.receipts from public,anon,authenticated;
grant select on public.installments,public.receipts to authenticated;

create function public.plan_payments(target uuid,months int,first_due date,credit_token boolean)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings; credit numeric; balance numeric; portion numeric;
begin
 if not public.team_director() then raise exception 'Director required'; end if;
 select * into strict b from public.bookings where id=target and status='Confirmed' for update;
 if not exists(select from public.units u join public.buildings h on h.id=u.building_id
 join public.map_project_access a on a.project_id=h.project_id where u.id=b.unit_id and a.user_id=auth.uid())
 or months not between 1 and 120 or months is null or not isfinite(first_due) or first_due is null
 then raise exception 'Invalid plan or access'; end if;
 credit:=case when credit_token then b.booking_amount else 0 end;
 balance:=b.reserved_price-credit;
 if balance<0 or balance='NaN'::numeric or credit<0 or (balance=0 and months<>1) then raise exception 'Invalid token credit'; end if;
 portion:=trunc(balance/months,2);
 if portion=0 and balance>0 then raise exception 'Reduce installment count'; end if;
 insert into public.installments(booking_id,seq,due,amount,token_credit,created_by)
 select target,i,(first_due+make_interval(months=>i-1))::date,
 case when i=months then balance-portion*(months-1) else portion end,
 case when i=1 then credit else 0 end,auth.uid() from generate_series(1,months) i where balance>0;
 if balance=0 then raise exception 'Token covers the full price. No installment plan needed'; end if;
end $$;

create function public.record_payment(target uuid,item int,paid numeric,receipt text)
returns void language plpgsql security definer set search_path='' as $$
declare remaining numeric;
begin
 if not public.team_director() then raise exception 'Director required'; end if;
 perform 1 from public.bookings b join public.units u on u.id=b.unit_id join public.buildings h on h.id=u.building_id
 join public.map_project_access a on a.project_id=h.project_id
 where b.id=target and b.status='Confirmed' and a.user_id=auth.uid() for update of b;
 if not found then raise exception 'Booking unavailable'; end if;
 select i.amount-coalesce((select sum(r.amount) from public.receipts r where r.booking_id=target and r.seq=item),0)
 into strict remaining from public.installments i where i.booking_id=target and i.seq=item;
 if paid<=0 or paid<>round(paid,2) or paid>remaining then raise exception 'Check amount and outstanding balance'; end if;
 insert into public.receipts(booking_id,seq,amount,reference,recorded_by) values(target,item,paid,trim(receipt),auth.uid());
end $$;
revoke all on function public.save_visit(uuid,uuid,uuid,timestamptz,int,text,text,text,uuid,int),
 public.plan_payments(uuid,int,date,boolean),public.record_payment(uuid,int,numeric,text) from public,anon;
grant execute on function public.save_visit(uuid,uuid,uuid,timestamptz,int,text,text,text,uuid,int),
 public.plan_payments(uuid,int,date,boolean),public.record_payment(uuid,int,numeric,text) to authenticated;
create function public.visit_counts(first_day date,zone text)
returns table(day date,total bigint) language sql stable security invoker set search_path='' as $$
 select (starts at time zone zone)::date,count(*) from public.site_visits
 where starts>=first_day::timestamp at time zone zone and starts<(first_day+31)::timestamp at time zone zone
 and status<>'Cancelled' group by 1
$$;
revoke all on function public.visit_counts(date,text) from public,anon;
grant execute on function public.visit_counts(date,text) to authenticated;

create view public.payment_accounts with(security_invoker=true) as
 select b.id,b.booking_date,b.currency,b.reserved_price,b.booking_amount,b.estimated,
 concat_ws(' ',l.first_name,l.last_name) person,coalesce(u.listing_name,u.unit_number) listing,
 s.next_due,s.planned,s.collected
 from public.bookings b join public.units u on u.id=b.unit_id join public.leads l on l.id=b.lead_id
 cross join lateral (
  select min(i.due) filter(where i.amount>p.paid) next_due,count(*) planned,sum(i.token_credit+p.paid) collected
  from public.installments i cross join lateral (
    select coalesce(sum(r.amount),0) paid from public.receipts r where r.booking_id=i.booking_id and r.seq=i.seq
  ) p where i.booking_id=b.id
 ) s where b.status='Confirmed';
revoke all on public.payment_accounts from public,anon;
grant select on public.payment_accounts to authenticated;
notify pgrst,'reload schema';
commit;
