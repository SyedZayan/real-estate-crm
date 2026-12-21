create table if not exists public.crm_branches (
 code text primary key check(code ~ '^[a-z][a-z0-9-]{2,31}$'),
 company text not null,
 branch text not null,
 headquarters text not null references public.crm_branches(code),
 database_id uuid unique,
 created_at timestamptz not null default now(),
 check ((code='main') = (database_id is null))
);
revoke all on public.crm_branches from public,anon,authenticated;
insert into public.crm_branches(code,company,branch,headquarters) values ('main','NestCRM','Head office','main') on conflict do nothing;
create index if not exists crm_branches_hq on public.crm_branches(headquarters);
