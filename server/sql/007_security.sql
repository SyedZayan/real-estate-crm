alter table crm_branches add column if not exists office_limit int not null default 3 check(office_limit between 1 and 1000);
alter table crm_branches add column if not exists plan text not null default 'Starter';
create table if not exists crm_memberships(
 office text references crm_branches(code), actor uuid, enabled boolean not null default true,
 factor text, pending text, valid_until timestamptz, last_step bigint, recovery text,
 primary key(office,actor));
create table if not exists crm_sessions(
 digest text primary key, office text not null, actor uuid not null, expires timestamptz not null, created timestamptz default now(),
 foreign key(office,actor) references crm_memberships);
create index if not exists crm_session_owner on crm_sessions(office,actor);
create table if not exists crm_challenges(
 target text primary key, digest text not null, expires timestamptz not null, attempts int default 0);
create table if not exists crm_throttle(
 bucket text primary key, hits int not null, expires timestamptz not null);
create table if not exists crm_security_events(
 id bigint generated always as identity primary key, office text not null, actor uuid, event text not null, recorded_at timestamptz not null default now());
create index if not exists crm_events_owner on crm_security_events(office,actor,id desc);
revoke all on crm_memberships,crm_sessions,crm_challenges,crm_throttle,crm_security_events from public,anon,authenticated;

alter table crm_sessions add column if not exists recovered boolean not null default false;
create table if not exists crm_office_pool(database_id uuid primary key, prepared timestamptz default now(),claimed timestamptz);
revoke all on crm_office_pool from public,anon,authenticated;
