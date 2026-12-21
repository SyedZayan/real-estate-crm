-- Standalone PostgreSQL after 003. File content never enters the workspace query allowlist.
create table public.documents (
 id uuid primary key default gen_random_uuid(),
 lead_id uuid references public.leads, booking_id uuid references public.bookings, unit_id uuid references public.units,
 check(num_nonnulls(lead_id,booking_id,unit_id)=1),
 category text not null check(category in ('Identity','Agreement','Ownership','Other')),
 check((category<>'Identity' or lead_id is not null) and (category<>'Agreement' or booking_id is not null) and (category<>'Ownership' or unit_id is not null)),
 title text not null check(length(trim(title)) between 1 and 120),
 mime text not null, bytes integer not null check(bytes between 1 and 8388608),
 uploaded_by uuid not null default auth.uid() references public.profiles,
 uploader text not null, created_at timestamptz not null default now(), expires date,
 status text not null default 'Pending' check(status in ('Pending','Verified','Rejected')),
 reviewer text, reviewed_by uuid references public.profiles,reviewed_at timestamptz,reason text,
 archived_at timestamptz, archived_by uuid references public.profiles
);
create index docs_lead on public.documents(lead_id) where lead_id is not null;
create index docs_booking on public.documents(booking_id) where booking_id is not null;
create index docs_unit on public.documents(unit_id) where unit_id is not null;
create index docs_expiry on public.documents(expires) where archived_at is null and status<>'Rejected';
create index docs_recent on public.documents(created_at desc,id);
create table public.document_files(document_id uuid primary key references public.documents on delete cascade, content bytea not null);
alter table public.documents enable row level security;
alter table public.document_files enable row level security;
revoke all on public.documents,public.document_files from public,anon,authenticated;
grant select,insert on public.documents,public.document_files to authenticated;
grant update(status,reviewer,reviewed_by,reviewed_at,reason,archived_at,archived_by) on public.documents to authenticated;

create policy visible_document on public.documents as restrictive for all to authenticated using (
 (lead_id is not null and exists(select from public.leads l where l.id=lead_id))
 or (booking_id is not null and exists(select from public.bookings b where b.id=booking_id))
 or (unit_id is not null and exists(select from public.units u where u.id=unit_id))
);
create policy document_read on public.documents for select to authenticated using(archived_at is null or public.team_director());
create policy document_upload on public.documents for insert to authenticated with check(uploaded_by=auth.uid() and status='Pending');
create policy director_review on public.documents for update to authenticated using(public.team_director());
create policy file_read on public.document_files for select to authenticated using(exists(select from public.documents d where d.id=document_id));
create policy file_upload on public.document_files for insert to authenticated with check(exists(select from public.documents d where d.id=document_id and d.uploaded_by=auth.uid() and d.bytes=octet_length(content)));

create view public.document_index with(security_invoker=true) as
 select d.*,coalesce(d.lead_id,d.booking_id,d.unit_id) target,
 case when d.lead_id is not null then 'Lead' when d.unit_id is not null then 'Unit' else 'Booking' end kind,
 case when d.lead_id is not null then concat_ws(' ',l.first_name,l.last_name)
 when d.unit_id is not null then concat_ws(' · ',u.unit_number,u.listing_name)
 else concat_ws(' · ',b.person,b.listing,left(d.booking_id::text,8)) end label,
 case when d.expires<current_date then 'Expired' when d.expires<=current_date+30 then 'Expiring' end expiry
 from public.documents d left join public.leads l on d.lead_id=l.id left join public.units u on d.unit_id=u.id
 left join lateral (select concat_ws(' ',p.first_name,p.last_name) person,coalesce(v.listing_name,v.unit_number) listing
 from public.bookings x join public.leads p on p.id=x.lead_id join public.units v on v.id=x.unit_id where x.id=d.booking_id) b on true;
revoke all on public.document_index from public,anon;
grant select on public.document_index to authenticated;

-- Keep the permission checks for document expiry out of the main inbox query plan.
alter view public.inbox rename to pre_documents_inbox;
create function public.document_notices() returns setof public.pre_documents_inbox
language plpgsql stable security invoker set search_path='' rows 20 as $$
begin
 return query select n.*,r.notice is null from (
 select 'doc-'||id||case when expires<current_date then '-expired' else '-due' end notice,lead_id,
 title person,category||case when expires<current_date then ' expired' else ' expires soon' end title,expires::timestamptz at_time
 from public.documents where archived_at is null and status<>'Rejected' and expires<=current_date+30
 ) n left join public.notice_reads r on r.user_id=auth.uid() and r.notice=n.notice;
end
$$;
revoke all on function public.document_notices() from public,anon;
grant execute on function public.document_notices() to authenticated;
create view public.inbox with(security_invoker=true) as
 select * from public.pre_documents_inbox union all select * from public.document_notices();
revoke all on public.inbox from public,anon;
grant select on public.inbox to authenticated;

create index if not exists report_receipt_period on public.receipts(recorded_at,booking_id);
create index if not exists report_refund_period on public.refunds(recorded_at,booking_id);
create index if not exists report_sales_period on public.bookings(currency,booking_date);

-- One scoped snapshot, with zero-filled time buckets and a preceding period of equal length.
create function public.analytics(start_on date,end_on date,code text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare days int:=end_on-start_on+1; span int; result jsonb;
begin
 if days is null or days not between 1 and 366 or coalesce(code,'') !~ '^[A-Z]{3}$'
 then raise exception 'Select 1 to 366 days and a currency'; end if;
 span:=case when days<=31 then 1 when days<=126 then 7 else 30 end;
 with prospects as materialized (
 select stage,coalesce(source,'Unknown') source,created_at::date dt
 from public.leads where archived_at is null and created_at>=start_on-days and created_at<end_on+1
 ), deals as materialized (
 select b.id,b.booking_date::date dt,b.reserved_price value,b.status,
 coalesce((select i.token_credit from public.installments i where i.booking_id=b.id and i.seq=1),b.booking_amount) token
 from public.bookings b where b.currency=code and b.booking_date>=start_on-days and b.booking_date<end_on+1
 ), cash as (
 select dt,token amount from deals
 union all select r.recorded_at::date,r.amount from public.receipts r join public.bookings b on b.id=r.booking_id
 where b.currency=code and r.recorded_at>=start_on-days and r.recorded_at<end_on+1
 union all select f.recorded_at::date,-f.amount from public.refunds f join public.bookings b on b.id=f.booking_id
 where b.currency=code and f.recorded_at>=start_on-days and f.recorded_at<end_on+1
 ), activity as (
 select dt,1 leads,(stage='Booked')::int won,0 sales,0::numeric volume,0::numeric net from prospects
 union all select dt,0,0,1,value,0 from deals where status='Confirmed'
 union all select dt,0,0,0,0,amount from cash
 ), buckets as (
 select case when dt<start_on then -1 else (dt-start_on)/span end bucket,sum(leads) leads,sum(won) won,sum(sales) sales,
 sum(volume) volume,sum(net) net from activity group by 1
 ), series as (
 select i,start_on+i*span dt,coalesce(leads,0) leads,coalesce(won,0) won,coalesce(sales,0) sales,
 coalesce(volume,0) volume,coalesce(net,0) net from generate_series(-1,(days-1)/span) i left join buckets on bucket=i
 ), sources as (
 select source label,count(*) value,count(*) filter(where stage='Booked') won from prospects where dt>=start_on group by 1
 ), stages as (
 select stage label,count(*) value from prospects where dt>=start_on group by 1
 ), inventory as (
 select status label,count(*) value from public.units group by 1
 ), visits as (
 select status label,count(*) value from public.site_visits where starts>=start_on and starts<end_on+1 group by 1
 ), projects as (
 select p.name label,count(*) value,count(*) filter(where u.status='Booked') won
 from public.units u join public.buildings b on b.id=u.building_id join public.projects p on p.id=b.project_id
 group by p.id,p.name order by count(*) desc,p.name limit 10
 )
 select jsonb_build_object('span',span,'series',(select jsonb_agg(s order by i) from series s),
 'sources',coalesce((select jsonb_agg(s order by value desc,label) from sources s),'[]'),
 'stages',coalesce((select jsonb_agg(s order by label) from stages s),'[]'),
 'inventory',coalesce((select jsonb_agg(s order by label) from inventory s),'[]'),
 'visits',coalesce((select jsonb_agg(s order by value desc,label) from visits s),'[]'),
 'projects',coalesce((select jsonb_agg(s order by value desc,label) from projects s),'[]')) into result;
 return result;
end $$;
revoke all on function public.analytics(date,date,text) from public,anon;
grant execute on function public.analytics(date,date,text) to authenticated;

create view public.document_targets with(security_invoker=true) as
 select id,'Lead'::text kind,concat_ws(' ',first_name,last_name,phone) label from public.leads where archived_at is null
 union all select id,'Unit',concat_ws(' · ',unit_number,listing_name) from public.units
 union all select b.id,'Booking',concat_ws(' · ',concat_ws(' ',l.first_name,l.last_name),coalesce(u.listing_name,u.unit_number),left(b.id::text,8))
 from public.bookings b join public.leads l on l.id=b.lead_id join public.units u on u.id=b.unit_id where b.status='Confirmed';
revoke all on public.document_targets from public,anon;
grant select on public.document_targets to authenticated;
