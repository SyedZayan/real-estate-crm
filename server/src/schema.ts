import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { createPgPool } from './shared/pg.js';

// Install only into a fresh, dedicated PostgreSQL database. Existing CRM objects abort the install.
export async function install(pool: Pool, directory = true) {
  const conn = await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query(`
 do $$ begin
 if to_regclass('public.profiles') is not null then raise exception 'Use an empty database'; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 end $$;
 do $$ begin
 if exists(select from pg_roles where rolname in ('anon','authenticated') and (rolsuper or rolbypassrls or rolcanlogin)) then raise exception 'Use dedicated non-login database roles'; end if;
 if not pg_has_role(current_user,'authenticated','MEMBER') or not pg_has_role(current_user,'anon','MEMBER') then execute format('grant authenticated,anon to %I',current_user);end if;
 end $$;
 create schema auth;
 create table auth.users(id uuid primary key,email text not null,raw_user_meta_data jsonb default '{}',email_confirmed_at timestamptz,invited_at timestamptz);
 create unique index identity_email on auth.users(lower(email));
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('crm.user_id',true),'')::uuid$$;
 grant usage on schema auth to authenticated;
 create schema storage;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;
 grant select,insert,delete on storage.objects to authenticated;
 `);
    const { readdir } = await import('node:fs/promises');
    const dir = new URL('../migrations/', import.meta.url);
    for (const name of (await readdir(dir)).sort()) {
      if (!/^0(01|0[4-9]|1[0-5])_.*\.sql$/.test(name)) continue;
      const sql = (await readFile(new URL(name, dir), 'utf8'))
        .replace('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";', '')
        .replaceAll('uuid_generate_v4()', 'gen_random_uuid()')
        .replace(/^[ \t]*(?:begin|commit);[ \t]*\r?$/gim, '');
      await conn.query(sql);
    }
    await conn.query(await readFile(new URL('../sql/001_node_auth.sql', import.meta.url), 'utf8'));
    await conn.query(`
 revoke all on all tables in schema public from anon;
 create index if not exists buildings_project_lookup on public.buildings(project_id);
 grant select on public.profiles,public.projects,public.buildings,public.units to authenticated;
 create table public.account_links(user_id uuid primary key references auth.users on delete cascade,digest text unique not null,expires timestamptz not null);
 `);
    await conn.query(
      await readFile(new URL('../sql/002_lead_operations.sql', import.meta.url), 'utf8'),
    );
    await conn.query(await readFile(new URL('../sql/003_finance.sql', import.meta.url), 'utf8'));
    await conn.query(
      await readFile(new URL('../sql/004_documents_reports.sql', import.meta.url), 'utf8'),
    );
    await conn.query(
      await readFile(new URL('../sql/005_permissions_portal.sql', import.meta.url), 'utf8'),
    );
    if (directory)
      await conn.query(await readFile(new URL('../sql/006_branches.sql', import.meta.url), 'utf8'));
    if(directory)await conn.query(await readFile(new URL('../sql/007_security.sql',import.meta.url),'utf8'));
    if(directory)await conn.query(await readFile(new URL('../sql/008_platform.sql',import.meta.url),'utf8'));
    await conn.query(await readFile(new URL('../sql/009_first_property.sql',import.meta.url),'utf8'));
    await conn.query('COMMIT');
  } catch (error) {
    await conn.query('ROLLBACK');
    throw error;
  } finally {
    conn.release();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pool = createPgPool();
  try {
    await install(pool);
  } finally {
    await pool.end();
  }
}
