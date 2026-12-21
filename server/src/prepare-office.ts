// Run as a separate maintenance job. The web process never needs the provisioner URL.
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {env} from './config/env.js';
import {createPgPool} from './shared/pg.js';
import {install} from './schema.js';

if(!process.env.PROVISION_DATABASE_URL||!env.DATABASE_URL)throw Error('Set the runtime and maintenance URLs');
const runtime=new URL(env.DATABASE_URL), maintenance=new URL(process.env.PROVISION_DATABASE_URL);
if(runtime.host!==maintenance.host||runtime.pathname!==maintenance.pathname)throw Error('Use the same PostgreSQL cluster and directory');
const root=createPgPool();
const admin=new Pool({connectionString:maintenance.href,ssl:env.DATABASE_SSL?{rejectUnauthorized:true}:undefined,max:1});
const id=randomUUID(),database='nest_'+id.replaceAll('-','');
try{
 const {rows}=await root.query("select quote_ident(rolname) as owner from pg_roles where rolname=current_user and not (rolsuper or rolcreatedb or rolcreaterole or rolbypassrls) and pg_has_role(current_user,'authenticated','MEMBER') and pg_has_role(current_user,'anon','MEMBER')");
 if(!rows.length)throw Error('Use an unprivileged application login with membership in anon and authenticated');
 await admin.query('create database "'+database+'" owner '+rows[0].owner+' template template0');
 console.log('Preparing',database);
 await admin.query('revoke connect on database "'+database+'" from public');
 const db=createPgPool(database);
 try{
 if((await db.query('select current_database() as name')).rows[0]?.name!==database)throw Error('Unexpected target');
 await install(db,false);
 await root.query('insert into crm_office_pool(database_id) values($1)',[id]);
 console.log('Office ready');
 }finally{await db.end()}
}finally{await root.end();await admin.end()}
