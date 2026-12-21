-- 010. Apply after 008. Preserve the existing booking RPC and its unit/lead locks.
begin;
revoke all on public.bookings from public,anon,authenticated;
grant select on public.bookings to authenticated;
drop policy if exists "Allow anon read bookings" on public.bookings;
drop policy if exists "Allow anon insert bookings" on public.bookings;
create policy booking_scope on public.bookings as restrictive for select to authenticated using (
 exists(select 1 from public.units u where u.id=bookings.unit_id)
 and exists(select 1 from public.leads l where l.id=bookings.lead_id)
 and (public.team_director() or booked_by=auth.uid())
);
create index bookings_by_date on public.bookings(booking_date desc,id desc);
create index bookings_agent on public.bookings(booked_by,unit_id,lead_id);
create index open_follow_ups on public.lead_notes(follow_up_date,id)
 where follow_up_date is not null and is_completed is not true;

-- No historical price or currency was recorded. Flag inferred values explicitly.
alter table public.bookings add column reserved_price numeric(14,2),
 add column currency text check(currency ~ '^[A-Z]{3}$'),
 add column estimated boolean not null default false,
 add column agent_name text;
update public.bookings b set reserved_price=u.price,currency=coalesce(loc.currency,'USD'),
 estimated=true,agent_name=(select full_name from public.profiles where id=b.booked_by)
 from public.units u left join public.unit_locations loc on loc.unit_id=u.id where u.id=b.unit_id;
alter table public.bookings alter column reserved_price set not null, alter column currency set not null;

-- Called only by the authorized book_property_unit wrapper from 008.
create or replace function public.book_unit_internal(p_lead_id uuid,p_unit_id uuid,p_booked_by uuid,
 p_amount numeric,p_notes text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare u public.units%rowtype; code text; ref uuid; buyer text;
begin
 select * into strict u from public.units where id=p_unit_id for update;
 if u.status<>'Available' then raise exception 'UNIT_ALREADY_BOOKED: This unit has already been booked.'; end if;
 if p_amount is null or p_amount not between 0.01 and u.price or round(p_amount,2)<>p_amount
 then raise exception 'Enter a positive token within the unit price, with up to two decimal places.'; end if;
 select currency into code from public.unit_locations where unit_id=u.id for share;
 code:=coalesce(code,'USD');
 select first_name||' '||last_name into strict buyer from public.leads where id=p_lead_id;
 insert into public.bookings(lead_id,unit_id,booked_by,booking_amount,notes,reserved_price,currency,agent_name)
 values(p_lead_id,u.id,p_booked_by,p_amount,p_notes,u.price,code,
 (select full_name from public.profiles where id=p_booked_by)) returning id into ref;
 update public.units set status='Booked',updated_at=now() where id=u.id;
 update public.leads set stage='Booked',updated_at=now() where id=p_lead_id;
 insert into public.lead_notes(lead_id,author_id,note,is_completed)
 values(p_lead_id,p_booked_by,format('Unit %s booked. Token %s %s. Booking ID %s',u.unit_number,code,p_amount,ref),true);
 return jsonb_build_object('success',true,'booking_id',ref,'unit_number',u.unit_number,'lead_name',buyer,
 'message','Unit successfully booked and locked.');
end $$;
revoke all on function public.book_unit_internal(uuid,uuid,uuid,numeric,text) from public,anon,authenticated;

-- Both reports execute as the caller. Aggregate before applying any page limit.
create function public.booking_totals() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(t) order by currency),'[]'::jsonb) from (
  select currency,count(*) as count,sum(booking_amount) tokens,sum(reserved_price) reserved,
   bool_or(estimated) estimated from public.bookings where status='Confirmed' group by currency
 ) t
$$;
create function public.dashboard_summary(day_start timestamptz,day_end timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
 with stages as (select stage,count(*) n from public.leads group by stage)
 select jsonb_build_object(
 'totalLeads',coalesce(sum(n),0),'activeLeads',coalesce(sum(n) filter(where stage not in ('Booked','Lost')),0),
 'bookedLeads',coalesce(sum(n) filter(where stage='Booked'),0),
 'leadsByStage',coalesce(jsonb_object_agg(stage,n),'{}'::jsonb),
 'availableUnits',(select count(*) from public.units where status='Available'),
 'bookedUnits',(select count(*) from public.units where status='Booked'),
 'bookingTotals',public.booking_totals(),
 'followUpsToday',(select count(*) from public.lead_notes where is_completed is not true
 and follow_up_date>=day_start and follow_up_date<day_end)
 ) from stages
$$;
revoke all on function public.booking_totals(),public.dashboard_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.booking_totals(),public.dashboard_summary(timestamptz,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
