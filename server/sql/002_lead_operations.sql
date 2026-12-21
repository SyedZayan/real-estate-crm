-- Apply transactionally to the standalone Node database.
create table if not exists public.lead_rotation (
 director uuid primary key references public.profiles on delete cascade, last_rep uuid
);
revoke all on public.lead_rotation from public,anon,authenticated;

create or replace function public.rotate_lead() returns uuid
language plpgsql security definer set search_path='' as $$
declare previous uuid; chosen uuid;
begin
 if not public.team_director() then raise exception 'Director required'; end if;
 insert into public.lead_rotation(director) values(auth.uid()) on conflict do nothing;
 select last_rep into previous from public.lead_rotation where director=auth.uid() for update;
 select id into chosen from public.team_members()
 where role='sales_rep' and verified and cardinality(projects)>0
 order by (id>previous) desc,id limit 1;
 if chosen is null then raise exception 'No eligible reps. Choose a manual owner.'; end if;
 update public.lead_rotation set last_rep=chosen where director=auth.uid();
 return chosen;
end $$;
revoke all on function public.rotate_lead() from public,anon;
grant execute on function public.rotate_lead() to authenticated;

alter table public.lead_notes add column if not exists automatic boolean not null default false;
create unique index if not exists one_open_auto_call on public.lead_notes(lead_id)
 where automatic and is_completed is not true;
create or replace function public.lead_next_call() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.stage in ('Lost','Booked') or new.archived_at is not null then
  update public.lead_notes set is_completed=true,follow_up_date=null
   where lead_id=new.id and automatic and is_completed is not true;
 elsif auth.uid() is not null and (tg_op='INSERT' or old.stage in ('Lost','Booked') or old.archived_at is not null) then
  insert into public.lead_notes(lead_id,author_id,note,task_type,follow_up_date,automatic)
  values(new.id,auth.uid(),case when tg_op='INSERT' then 'Call to confirm property requirements' else 'Reconnect and confirm interest' end,
   'Call',now()+interval '24 hours',true) on conflict do nothing;
 end if;
 return new;
end $$;
drop trigger if exists schedule_lead_call on public.leads;
create trigger schedule_lead_call after insert or update of stage,archived_at on public.leads
 for each row execute function public.lead_next_call();

create or replace view public.lead_signals with(security_invoker=true) as
 select l.id,l.first_name,l.last_name,l.phone,l.email,l.source,l.stage,l.assigned_to,l.lost_reason,l.updated_at,
 l.budget_min,l.budget_max,l.budget_currency,l.preferred_type,l.desired_city,l.locality,
 a.last_touch,
 (l.stage not in ('Lost','Booked') and a.last_touch<=now()-interval '7 days') inactive,
 case when l.stage='Lost' or a.last_touch<=now()-interval '7 days' then 'Cold'
 when l.stage in ('Site Visit','Negotiation','Booked') or (l.stage='Interested' and l.budget_max>0) then 'Hot'
 else 'Warm' end score, l.stage not in ('Lost','Booked') is_open
 from public.leads l cross join lateral (
 select coalesce((select happened_at from public.lead_activity where lead_id=l.id
 and event not like '%draft opened' order by id desc limit 1),l.created_at) last_touch
 ) a where l.archived_at is null;
create or replace view public.lead_sources with(security_invoker=true) as
 select source,count(*) total,count(*) filter(where stage='Booked') booked,
 count(*) filter(where stage='Lost') lost from public.leads where archived_at is null group by source;

create or replace view public.payment_alerts with(security_invoker=true) as
 select b.lead_id,b.id booking_id,i.seq,i.due,b.currency,i.amount-i.token_credit-p.paid balance,
 coalesce(u.listing_name,u.unit_number) listing
 from public.installments i join public.bookings b on b.id=i.booking_id join public.units u on u.id=b.unit_id
 cross join lateral (select coalesce(sum(amount),0) paid from public.receipts
 where booking_id=i.booking_id and seq=i.seq) p
 where b.status='Confirmed' and i.amount>i.token_credit+p.paid;
create index if not exists installments_due on public.installments(due);
revoke all on public.lead_signals,public.lead_sources,public.payment_alerts from public,anon;
grant select on public.lead_signals,public.lead_sources,public.payment_alerts to authenticated;

do $$ begin
 if to_regclass('public.pre_sales_inbox') is null then alter view public.inbox rename to pre_sales_inbox; end if;
end $$;
create or replace view public.inbox with(security_invoker=true) as
 select * from public.pre_sales_inbox union all
 select n.*,r.notice is null from (
 select 'idle-'||s.id||'-'||extract(epoch from s.last_touch) notice,s.id lead_id,
 concat_ws(' ',s.first_name,s.last_name) person,'No activity for 7 days' title,s.last_touch+interval '7 days' at_time
 from public.lead_signals s where s.inactive
 union all
 select 'payment-'||p.booking_id||'-'||p.seq||case when p.due<current_date then '-late' else '-due' end,
 l.id,concat_ws(' ',l.first_name,l.last_name),
 case when p.due<current_date then 'Overdue' else 'Payment due' end||' · '||p.currency||' '||p.balance,
 p.due::timestamptz
 from public.payment_alerts p join public.leads l on l.id=p.lead_id
 where p.due<=current_date+3 and l.archived_at is null
 ) n left join public.notice_reads r on r.user_id=auth.uid() and r.notice=n.notice;
revoke all on public.inbox from public,anon;
grant select on public.inbox to authenticated;

create or replace function public.log_message(target uuid,channel text,body text,subject_line text,delivery text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.leads where id=target and archived_at is null and public.can_work_lead(assigned_to) for share;
 if not found or coalesce(channel,'') not in ('Email','WhatsApp') or coalesce(delivery,'') not in ('draft opened','marked sent','received')
 or coalesce(length(trim(body)),0) not between 1 and 1500 or length(subject_line)>120 then raise exception 'Check message and lead access.'; end if;
 perform public.record_lead_event(target,channel||' '||delivery,
 jsonb_strip_nulls(jsonb_build_object('subject',nullif(subject_line,''),'message',body)));
end $$;
revoke all on function public.log_message(uuid,text,text,text,text) from public,anon;
grant execute on function public.log_message(uuid,text,text,text,text) to authenticated;
