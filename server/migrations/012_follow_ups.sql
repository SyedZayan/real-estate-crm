-- 012 | Follow-up work queue and in-app reminders. Requires 011.
begin;
alter table public.lead_notes add column task_type text not null default 'Follow-up'
 check(task_type in ('Follow-up','Call','Meeting','Site visit')),
 add column completed_at timestamptz, add column completed_by uuid references public.profiles(id);
grant insert(task_type) on public.lead_notes to authenticated;
create index task_completed on public.lead_notes(completed_at desc) where completed_at is not null;

create function public.change_follow_up(task uuid,expected timestamptz,next_due timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare item public.lead_notes%rowtype;
begin
 select n.* into item from public.lead_notes n join public.leads l on l.id=n.lead_id
 where n.id=task and n.follow_up_date is not null and n.is_completed is not true
 and l.archived_at is null and public.can_work_lead(l.assigned_to)
 for update of l,n;
 if not found or expected is distinct from item.follow_up_date then
 raise exception 'Task changed or access was removed. Refresh and try again.'; end if;
 if next_due is not null and (not isfinite(next_due) or next_due<=now() or next_due=expected)
 then raise exception 'Choose a different time in the future.'; end if;
 update public.lead_notes set follow_up_date=coalesce(next_due,expected),
 is_completed=(next_due is null),completed_at=case when next_due is null then now() end,
 completed_by=case when next_due is null then auth.uid() end where id=task;
 perform public.record_lead_event(item.lead_id,case when next_due is null then 'Follow-up completed' else 'Follow-up rescheduled' end,
 jsonb_build_object('due',expected,'task',item.task_type)||case when next_due is null then '{}'::jsonb else jsonb_build_object('next_due',next_due) end);
end $$;
revoke all on function public.change_follow_up(uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.change_follow_up(uuid,timestamptz,timestamptz) to authenticated;

-- The work queue follows current lead access. History and tasks stay on archived records.
create view public.follow_up_queue with(security_invoker=true) as
 select n.id,n.lead_id,n.note,n.task_type,n.follow_up_date,n.completed_at,l.first_name,l.last_name,l.assigned_to
 from public.lead_notes n join public.leads l on l.id=n.lead_id
 where n.follow_up_date is not null and l.archived_at is null
 and (n.is_completed is not true or n.completed_at is not null);
grant select on public.follow_up_queue to authenticated;
create table public.notice_reads(
 user_id uuid default auth.uid() references auth.users on delete cascade,
 notice text check(length(notice)<=120),primary key(user_id,notice)
);
alter table public.notice_reads enable row level security;
revoke all on public.notice_reads from public,anon,authenticated;
grant select,insert on public.notice_reads to authenticated;
create policy personal_reads on public.notice_reads for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create index lead_owner_activity on public.lead_activity(lead_id,id desc) where changes ? 'assigned_to';

-- Derive reminders from open tasks so completed or moved reminders disappear immediately.
create view public.inbox with(security_invoker=true) as
 select notices.*,r.notice is null unread from (
 select 'task-'||q.id||'-'||extract(epoch from q.follow_up_date) notice,q.lead_id,
 q.first_name||' '||q.last_name person,q.task_type||' due' title,q.follow_up_date at_time
 from public.follow_up_queue q where q.completed_at is null and q.follow_up_date<=now()+interval '15 minutes'
 union all
 select 'owner-'||a.id,l.id,l.first_name||' '||l.last_name,'Lead assigned to you',a.happened_at
 from public.leads l cross join lateral (
  select id,actor_id,happened_at from public.lead_activity where lead_id=l.id and changes ? 'assigned_to' order by id desc limit 1
 ) a where l.assigned_to=auth.uid() and l.archived_at is null and a.actor_id is distinct from auth.uid()
 union all
 select 'booking-'||b.id,l.id,l.first_name||' '||l.last_name,'Booking confirmed',b.booking_date
 from public.bookings b join public.leads l on l.id=b.lead_id where b.status='Confirmed' and l.archived_at is null
 ) notices left join public.notice_reads r on r.notice=notices.notice and r.user_id=auth.uid()
 where notices.at_time>=now()-interval '30 days' or notices.notice like 'task-%';
revoke all on public.inbox, public.follow_up_queue from public,anon,authenticated;
grant select on public.inbox,public.follow_up_queue to authenticated;
notify pgrst,'reload schema';
commit;
