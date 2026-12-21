-- Standalone Node PostgreSQL. Apply once in a transaction after 002.
alter table public.installments add column down_payment boolean not null default false;
create table public.refunds (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings,
 seq int, amount numeric(14,2) not null check(amount>=0), reference text not null,
 reason text not null, actor uuid not null references public.profiles,
 recorded_at timestamptz not null default clock_timestamp(),
 foreign key(booking_id,seq) references public.installments
);
create unique index refund_reference on public.refunds(lower(reference));
create index refund_schedule on public.refunds(booking_id,seq);
create unique index cancel_once on public.refunds(booking_id) where seq is null;
alter table public.refunds enable row level security;
create policy own_refunds on public.refunds for select to authenticated using
 (exists(select from public.bookings b where b.id=booking_id));

create table public.commissions (
 booking_id uuid primary key references public.bookings,
 rate numeric(6,3) not null check(rate>0 and rate<=100),
 amount numeric(14,2) not null check(amount>0),
 status text not null default 'Pending' check(status in ('Pending','Approved','Paid','Voided')),
 requested_by uuid not null references public.profiles, requested_at timestamptz default now(),
 approved_by uuid references public.profiles, approved_at timestamptz,
 paid_by uuid references public.profiles, paid_at timestamptz, payout_ref text
);
create unique index payout_reference on public.commissions(lower(payout_ref));
alter table public.commissions enable row level security;
create policy own_commission on public.commissions for select to authenticated using
 (exists(select from public.bookings b where b.id=booking_id));
create table public.sales_goals (
 month_start date not null, currency text not null, member uuid references public.profiles,
 amount numeric(14,2) not null check(amount>0), changed_by uuid not null references public.profiles,
 changed_at timestamptz not null default now(), unique nulls not distinct(month_start,currency,member)
);
alter table public.sales_goals enable row level security;
create policy own_goals on public.sales_goals for select to authenticated using
 (member=auth.uid() or public.team_director());
revoke all on public.refunds,public.commissions,public.sales_goals from public,anon,authenticated;
grant select on public.refunds,public.commissions,public.sales_goals to authenticated;

create view public.installment_balances with(security_invoker=true) as
 select i.booking_id,i.seq,i.due,i.amount,i.token_credit,i.down_payment,
 coalesce((select sum(r.amount) from public.receipts r where r.booking_id=i.booking_id and r.seq=i.seq),0)
 -coalesce((select sum(f.amount) from public.refunds f where f.booking_id=i.booking_id and f.seq=i.seq),0) paid
 from public.installments i;
create or replace view public.payment_alerts with(security_invoker=true) as
 select b.lead_id,b.id booking_id,i.seq,i.due,b.currency,i.amount-i.paid balance,
 coalesce(u.listing_name,u.unit_number) listing
 from public.installment_balances i join public.bookings b on b.id=i.booking_id join public.units u on u.id=b.unit_id
 where b.status='Confirmed' and i.amount>i.paid;
create or replace view public.payment_accounts with(security_invoker=true) as
 select b.id,b.booking_date,b.currency,b.reserved_price,b.booking_amount,b.estimated,
 concat_ws(' ',l.first_name,l.last_name) person,coalesce(u.listing_name,u.unit_number) listing,
 s.next_due,s.planned,coalesce(s.collected,b.booking_amount) collected,
 b.status,b.agent_name,b.booked_by,c.rate,c.amount commission_amount,c.status commission_status,c.payout_ref,c.paid_at,
 coalesce(s.credit,b.booking_amount) credit, coalesce(s.collected,b.booking_amount)=b.reserved_price settled
 from public.bookings b join public.units u on u.id=b.unit_id join public.leads l on l.id=b.lead_id
 left join public.commissions c on c.booking_id=b.id
 cross join lateral (
  select min(i.due) filter(where i.amount>i.paid) next_due,count(*) planned,sum(i.token_credit+i.paid) collected,
  sum(i.token_credit) credit from public.installment_balances i where i.booking_id=b.id
 ) s where b.status='Confirmed';

create view public.cancelled_accounts with(security_invoker=true) as
 select b.id,b.booking_date,b.currency,b.reserved_price,b.booking_amount,b.estimated,
 concat_ws(' ',l.first_name,l.last_name) person,coalesce(u.listing_name,u.unit_number) listing,
 b.status,b.agent_name,b.booked_by,f.reference,f.amount refunded,f.reason,f.recorded_at,
 coalesce((select sum(token_credit) from public.installments where booking_id=b.id),b.booking_amount) credit
 from public.bookings b join public.units u on u.id=b.unit_id join public.leads l on l.id=b.lead_id
 left join public.refunds f on f.booking_id=b.id and f.seq is null where b.status='Cancelled';

create view public.finance_forecast with(security_invoker=true) as
 select currency,case when due<current_date then 'Overdue' else to_char(due,'YYYY-MM') end period,
 sum(balance) amount,count(*) items from public.payment_alerts group by 1,2;

create view public.finance_ledger with(security_invoker=true) as
 select i.*,
 (select coalesce(jsonb_agg(jsonb_build_object('reference',t.reference,'amount',t.amount,
 'recorded_at',t.recorded_at,'reason',t.reason) order by t.recorded_at),'[]') from (
  select reference,amount,recorded_at,null::text reason from public.receipts where booking_id=i.booking_id and seq=i.seq
  union all select reference,-amount,recorded_at,reason from public.refunds where booking_id=i.booking_id and seq=i.seq
 ) t) receipts from public.installment_balances i;
grant select on public.installment_balances,public.finance_ledger,public.cancelled_accounts,public.finance_forecast to authenticated;
revoke all on public.installment_balances,public.finance_ledger,public.cancelled_accounts,public.finance_forecast from public,anon;

-- All mutations serialize on the same booking. Lock inventory before the booking on cancellation.
create function public.finance_lock(target uuid) returns public.bookings
language plpgsql security definer set search_path='' as $$
declare b public.bookings;
begin
 if not public.team_director() then raise exception 'Director required'; end if;
 select x.* into b from public.bookings x join public.units u on u.id=x.unit_id
 join public.buildings h on h.id=u.building_id join public.map_project_access a on a.project_id=h.project_id
 where x.id=target and x.status='Confirmed' and a.user_id=auth.uid() and a.can_edit for update of x;
 if not found then raise exception 'Booking unavailable or read only'; end if;
 return b;
end $$;
revoke all on function public.finance_lock(uuid) from public,anon,authenticated;

create function public.custom_plan(target uuid,schedule jsonb,down_first boolean)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings; x jsonb; d date; prev date; n int:=0; total numeric:=0; part numeric;
begin
 b:=public.finance_lock(target);
 if exists(select from public.installments where booking_id=target) then raise exception 'Plan already exists'; end if;
 if schedule is null or jsonb_typeof(schedule)<>'array' or jsonb_array_length(schedule) not between 1 and 120
 then raise exception 'Choose 1 to 120 payments'; end if;
 for x in select value from jsonb_array_elements(schedule) loop
  d:=(x->>'due')::date; part:=(x->>'amount')::numeric;
  if d is null or not isfinite(d) or d<prev or part is null or part not between 0.01 and b.reserved_price or part<>round(part,2)
  then raise exception 'Check amounts and date order'; end if;
  n:=n+1; prev:=d; total:=total+part;
  insert into public.installments(booking_id,seq,due,amount,token_credit,created_by,down_payment)
  values(target,n,d,part,case when n=1 then b.booking_amount else 0 end,auth.uid(),n=1 and coalesce(down_first,false));
 end loop;
 if total+b.booking_amount<>b.reserved_price then raise exception 'Schedule must match balance after booking token'; end if;
end $$;

create or replace function public.record_payment(target uuid,item int,paid numeric,receipt text)
returns void language plpgsql security definer set search_path='' as $$
declare remaining numeric;
begin
 perform public.finance_lock(target);
 select i.amount-i.paid into remaining from public.installment_balances i where i.booking_id=target and i.seq=item;
 if remaining is null or paid is null or paid<=0 or paid<>round(paid,2) or paid>remaining
 then raise exception 'Check amount and outstanding balance'; end if;
 insert into public.receipts(booking_id,seq,amount,reference,recorded_by) values(target,item,paid,trim(receipt),auth.uid());
end $$;

create function public.refund_payment(target uuid,item int,refund numeric,ref text,why text,cancel_booking boolean)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings; available numeric;
begin
 if not public.team_director() then raise exception 'Director required'; end if;
 if cancel_booking then
  perform 1 from public.units u join public.bookings x on x.unit_id=u.id where x.id=target for update of u;
 end if;
 b:=public.finance_lock(target);
 if coalesce(length(trim(ref)),0) not between 1 and 80 or coalesce(length(trim(why)),0) not between 1 and 300
 or refund is null or refund<>round(refund,2) or cancel_booking is null then raise exception 'Enter a valid refund, reference and reason'; end if;
 if cancel_booking then
  if exists(select from public.commissions where booking_id=target and status='Paid') then raise exception 'Cannot cancel after commission payout'; end if;
  select collected into available from public.payment_accounts where id=target;
  if available is null or refund<>available or item is not null then raise exception 'Refresh the booking and confirm the full refund'; end if;
  update public.bookings set status='Cancelled',updated_at=now() where id=target;
  update public.units set status='Available',updated_at=now() where id=b.unit_id and status='Booked';
  if not found then raise exception 'Unit no longer booked'; end if;
  update public.commissions set status='Voided' where booking_id=target;
  update public.leads set stage='Interested' where id=b.lead_id and archived_at is null and stage='Booked'
   and not exists(select from public.bookings where lead_id=b.lead_id and status='Confirmed');
 else
  select paid into available from public.installment_balances where booking_id=target and seq=item;
  if available is null or refund<=0 or refund>available then raise exception 'Refund exceeds net receipts'; end if;
 end if;
 insert into public.refunds(booking_id,seq,amount,reference,reason,actor)
 values(target,item,refund,trim(ref),trim(why),auth.uid());
 perform public.record_lead_event(b.lead_id,case when cancel_booking then 'Booking cancelled' else 'Payment refunded' end,
 jsonb_build_object('task',b.currency||' '||refund||' · '||trim(ref)));
end $$;

create function public.change_commission(target uuid,step text,percent_rate numeric,ref text)
returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings;
begin
 b:=public.finance_lock(target);
 if step='request' then
  if b.booked_by is null or b.estimated or percent_rate is null or percent_rate not between 0.001 and 100
  or percent_rate<>round(percent_rate,3) then raise exception 'Check booking and percentage'; end if;
  insert into public.commissions(booking_id,rate,amount,requested_by)
  values(target,percent_rate,round(b.reserved_price*percent_rate/100,2),auth.uid());
 elsif step='approve' then
  update public.commissions set status='Approved',approved_at=now(),approved_by=auth.uid()
  where booking_id=target and status='Pending';
 elsif step='pay' and length(trim(ref)) between 1 and 80 then
  update public.commissions set status='Paid',paid_at=now(),paid_by=auth.uid(),payout_ref=trim(ref)
  where booking_id=target and status='Approved';
 else raise exception 'Check commission action and reference'; end if;
 if not found then raise exception 'Commission status changed. Refresh this booking.'; end if;
end $$;

create function public.set_goal(period date,code text,agent uuid,goal numeric)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.team_director() or (agent is not null and not exists(
 select from public.team_members() where id=agent and role in ('sales_rep','admin')))
 then raise exception 'Choose an active team member'; end if;
 if coalesce(code,'') !~ '^[A-Z]{3}$' or period is null or not isfinite(period) or extract(day from period)<>1
 or goal is null or goal not between 0.01 and 999999999999.99 or goal<>round(goal,2)
 then raise exception 'Check month, currency and goal'; end if;
 insert into public.sales_goals(month_start,currency,member,amount,changed_by) values(period,code,agent,goal,auth.uid())
 on conflict(month_start,currency,member) do update set amount=excluded.amount,changed_by=auth.uid(),changed_at=now();
end $$;
create index sales_period on public.bookings(currency,booking_date,booked_by) where status='Confirmed';
create index leads_cohort on public.leads(created_at,assigned_to) where archived_at is null;
create index lead_first_contact on public.lead_activity(lead_id,happened_at)
 where event in ('Call link opened','WhatsApp marked sent','Email marked sent');

create function public.sales_board(period date,code text)
returns table(agent uuid,name text,volume numeric,deals bigint,earned numeric,paid_out numeric,
 goal numeric,leads_count bigint,converted bigint,response_minutes numeric,team_goal numeric)
language sql stable security invoker set search_path='' as $$
 with people as (
  select id,full_name from public.team_members() where role in ('sales_rep','admin')
  union select id,full_name from public.profiles where id=auth.uid() and role='sales_rep'
 ), sales as (
  select b.booked_by,sum(b.reserved_price) volume,count(*) deals,
   sum(c.amount) filter(where c.status in ('Approved','Paid')) earned,
   sum(c.amount) filter(where c.status='Paid') paid_out
  from public.bookings b left join public.commissions c on c.booking_id=b.id
  where b.status='Confirmed' and b.currency=code and b.booking_date>=period and b.booking_date<period+interval '1 month'
  group by b.booked_by
 ), funnel as (
  select l.assigned_to,count(*) n,count(*) filter(where l.stage='Booked') won,
   round(avg(extract(epoch from (a.happened_at-l.created_at))/60),1) minutes
  from public.leads l left join lateral (
   select happened_at from public.lead_activity where lead_id=l.id and event in
   ('Call link opened','WhatsApp marked sent','Email marked sent') and happened_at>=l.created_at order by happened_at limit 1
  ) a on true
  where l.archived_at is null and l.created_at>=period and l.created_at<period+interval '1 month'
  group by l.assigned_to
 )
 select p.id,p.full_name,coalesce(s.volume,0),coalesce(s.deals,0),coalesce(s.earned,0),coalesce(s.paid_out,0),
 g.amount,coalesce(f.n,0),coalesce(f.won,0),f.minutes,
 (select amount from public.sales_goals where member is null and month_start=period and currency=code)
 from people p left join sales s on s.booked_by=p.id left join funnel f on f.assigned_to=p.id
 left join public.sales_goals g on g.member=p.id and g.month_start=period and g.currency=code
 order by 3 desc,4 desc,2
$$;
revoke all on function public.custom_plan(uuid,jsonb,boolean),public.refund_payment(uuid,int,numeric,text,text,boolean),
 public.change_commission(uuid,text,numeric,text),public.set_goal(date,text,uuid,numeric),public.sales_board(date,text)
 from public,anon;
grant execute on function public.custom_plan(uuid,jsonb,boolean),public.refund_payment(uuid,int,numeric,text,text,boolean),
 public.change_commission(uuid,text,numeric,text),public.set_goal(date,text,uuid,numeric),public.sales_board(date,text)
 to authenticated;
