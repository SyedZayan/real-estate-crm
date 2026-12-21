create table if not exists platform_plans(
 name text primary key, price int not null check(price>=0), seats int not null, branches int not null,
 units int not null, storage_mb int not null, ai int not null, analytics boolean not null, branding boolean not null);
insert into platform_plans values
 ('Starter',4999,5,1,100,2048,100,false,false),
 ('Professional',14999,20,5,1000,20480,1000,true,true),
 ('Enterprise',0,100,16,10000,102400,10000,true,true) on conflict do nothing;

create table if not exists platform_accounts(
 hq text primary key references crm_branches(code), tier text references platform_plans(name) not null default 'Professional',
 state text not null default 'trial' check(state in ('trial','active','legacy','pending')),
 suspended boolean not null default false, ends timestamptz default now()+interval '14 days',
 monthly_amount int,grace_days int not null default 3, currency text not null default 'PKR', zone text not null default 'Asia/Karachi',
 address text not null default '', contact text not null default '', logo text not null default '',
 greeting text not null default '', onboarded boolean not null default false,
 created timestamptz not null default now());
insert into platform_accounts(hq,tier,state,ends,onboarded,created)
select code,'Enterprise','legacy',null,true,created_at from crm_branches where headquarters=code on conflict do nothing;
create or replace function platform_enroll() returns trigger language plpgsql as $$
begin
 if new.code=new.headquarters then insert into platform_accounts(hq) values(new.code); end if;
 return new;
end $$;
drop trigger if exists platform_new_office on crm_branches;
create trigger platform_new_office after insert on crm_branches for each row execute function platform_enroll();

create table if not exists platform_invoices(
 id int generated always as identity primary key, hq text not null references platform_accounts, tier text references platform_plans not null,
 amount int not null check(amount>0), status text not null default 'issued' check(status in ('issued','submitted','paid','void')),
 reference text, issued timestamptz default now(), paid timestamptz, submitted_by uuid);
create unique index if not exists platform_unpaid on platform_invoices(hq) where status in ('issued','submitted');
create unique index if not exists platform_paid_reference on platform_invoices(lower(reference)) where status='paid';
create table if not exists platform_audit(id bigint generated always as identity primary key,hq text,actor text not null,event text not null,recorded timestamptz default now());
create table if not exists platform_usage(hq text references platform_accounts, period date, calls int not null,primary key(hq,period));
create table if not exists platform_owner(singleton boolean primary key default true check(singleton),email text unique not null,password_hash text not null,secret text not null,step bigint default 0);
create table if not exists platform_sessions(digest text primary key,expires timestamptz not null);
create table if not exists platform_locks(hq text primary key,holder uuid not null,expires timestamptz not null);
create or replace view platform_access as
select b.code,a.hq,a.tier,a.state,a.suspended,a.ends,a.grace_days,p.analytics,p.branding,p.seats,p.units,p.storage_mb,p.ai,p.branches,
case when a.suspended then 'suspended' when a.state='pending' then 'pending'
 when a.ends is null or a.ends>now() then a.state
 when a.ends+make_interval(days=>a.grace_days)>now() then 'grace' else 'expired' end as phase
from crm_branches b join platform_accounts a on a.hq=b.headquarters join platform_plans p on p.name=a.tier;
revoke all on platform_plans,platform_accounts,platform_invoices,platform_audit,platform_usage,platform_owner,platform_sessions,platform_locks,platform_access from public,anon,authenticated;

create or replace function platform_sync() returns trigger language plpgsql as $$
begin update crm_branches set office_limit=(select branches from platform_plans where name=new.tier),plan=new.tier where code=new.hq;return new;end $$;
drop trigger if exists platform_terms on platform_accounts;
create trigger platform_terms after insert or update of tier on platform_accounts for each row execute function platform_sync();
