/* Run with @electric-sql/pglite installed in a temporary NODE_PATH. No network or live CRM data. */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite');
async function main() {
  const db = new PGlite();
  const migration = (name) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');
  await db.exec(`
 create role authenticated;create role anon;
 create schema auth;
 create table auth.users(id uuid primary key,email text, raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
 grant usage on schema auth to authenticated;
 `);
  await db.exec(
    migration('001_initial_schema')
      .replace('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";', '')
      .replaceAll('uuid_generate_v4()', 'gen_random_uuid()'),
  );
  await db.exec('grant select on all tables in schema public to authenticated');
  await db.exec(migration('004_unit_map'));
  await db.exec(migration('005_scoped_inventory_reads'));
  await db.exec(migration('006_listing_assignments'));
  const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  const [admin, rep, project, other, building] = ids;
  await db.exec(`
 insert into auth.users values ('${admin}','a','{"role":"admin"}'),('${rep}','b','{}');
 insert into projects(id,name,location) values ('${project}','A','A'),('${other}','B','B');
 insert into buildings(id,project_id,name) values ('${building}','${project}','A'),(gen_random_uuid(),'${other}','B');
 insert into units(building_id,unit_number,type,floor,area_sqft,price)
 select b.id,i::text,'Studio',1,500,i*100 from buildings b cross join generate_series(1,2500) i;
 insert into map_project_access values ('${admin}','${project}',true),('${rep}','${other}',false);
 insert into unit_locations(unit_id,country,city,address,lng,lat,purpose,bedrooms,bathrooms)
 select id,'X','X','X',unit_number::float8/100,1,'Sale',0,1 from units;
 set role authenticated;set test.uid='${admin}';
 `);
  const count = async (args) =>
    (await db.query('select count(*)::int n from search_mapped_units(' + args + ')')).rows[0].n;
  assert.equal(await count(''), 2500);
  assert.equal(
    await count(
      "filters=>'" +
        JSON.stringify({
          min: 200,
          max: 400,
          baths: 1,
          type: 'Studio',
          purpose: 'Sale',
          area: 500,
          status: 'Available',
        }) +
        "'",
    ),
    3,
  );
  assert.equal(await count('west=>1,south=>0,east=>2,north=>2'), 101);
  assert.equal(await count("boundary=>'((0,0),(1,0),(1,2),(0,2))'"), 100);
  assert.equal(await count('center_lat=>1,center_lng=>1,radius_km=>1'), 1);
  const unit = (await db.query('select unit_id from mapped_units limit 1')).rows[0].unit_id;
  await assert.rejects(db.exec('update unit_locations set lat=100'));
  await db.exec(`delete from unit_locations where unit_id='${unit}';
 insert into unit_locations(unit_id,country,city,address,lng,lat,purpose) values ('${unit}','X','X','Y',0,0,'Rent');
 update unit_locations set city='Edited' where unit_id='${unit}';`);
  assert.equal(await count(`filters=>'{"purpose":"Rent"}'`), 1);
  const second = crypto.randomUUID();
  const lead = crypto.randomUUID();
  await db.exec(`reset role;
    insert into auth.users values ('${second}','c','{}');
    insert into leads(id,first_name,last_name,phone) values ('${lead}','A','Buyer','000');
    insert into map_project_access values ('${second}','${project}',false);
    set role authenticated;`);
  const edit = (id, status = 'Available') =>
    db.exec(`select edit_listing('${unit}',
    (select updated_at from units where id='${unit}'),'Garden apartment',4350000,'${status}',
    ${id ? "'" + id + "'" : 'null'})`);
  await assert.rejects(edit(rep), /representative/);
  await db.exec(
    `reset role;insert into map_project_access values ('${rep}','${project}',false);set role authenticated;`,
  );
  await edit(rep, 'Booked');
  await db.exec(`set test.uid='${rep}'`);
  assert.equal(await count(''), 1);
  assert.equal(await count('filters=>\'{"status":"Booked"}\''), 1);
  assert.equal(
    (await db.query('select listing_name from units')).rows[0].listing_name,
    'Garden apartment',
  );
  await assert.rejects(edit(second), /unavailable/);
  await assert.rejects(db.exec('update units set price=3'));
  await db.exec(`set test.uid='${admin}'`);
  await edit(null);
  await edit(second);
  await db.exec(`set test.uid='${rep}'`);
  assert.equal(await count(''), 0);
  assert.equal((await db.query('select id from units')).rows.length, 0);
  await assert.rejects(
    db.exec(`select book_property_unit('${lead}','${unit}','${rep}',500)`),
    /unavailable/,
  );
  await db.exec(`set test.uid='${second}'`);
  assert.equal(await count(''), 1);
  await db.exec(
    `select book_property_unit('${lead}','${unit}','${second}',500); set test.uid='${admin}'`,
  );
  await assert.rejects(edit(null), /confirmed booking/);
  await db.exec(`set test.uid='${rep}'`);
  assert.equal(await count(`filters=>'{"purpose":"Rent"}'`), 0);
  assert.equal((await db.query('delete from unit_locations returning unit_id')).rows.length, 0);
  await assert.rejects(db.exec('update map_project_access set can_edit=true'));
  await db.exec('reset role;set role anon');
  await assert.rejects(count(''));
  await db.exec(
    'reset role; alter table auth.users add column email_confirmed_at timestamptz, add column invited_at timestamptz',
  );
  await db.exec(migration('007_team_management'));
  const newcomer = crypto.randomUUID();
  await db.exec(`insert into auth.users values ('${newcomer}','new@example.test','{"role":"admin"}');
    set role authenticated; set test.uid='${newcomer}'`);
  const role = async () => (await db.query('select role from profiles')).rows[0].role;
  assert.equal(await role(), 'pending');
  assert.equal((await db.query('select * from team_members()')).rows.length, 0);
  await assert.rejects(db.exec("update profiles set role='admin'"));
  const access = (deactivate = false, release = '', scope = project) =>
    db.exec(`select team_access('${newcomer}',
    (select updated_at from team_members() where id='${newcomer}'),'{${scope}}',${deactivate},'{${release}}')`);
  await assert.rejects(access(), /Director/);
  await db.exec(`set test.uid='${admin}'`);
  await assert.rejects(access(), /Verify/);
  await db.exec(`reset role; update auth.users set email_confirmed_at=now(); set role authenticated`);
  await assert.rejects(access(false, '', other), /outside/);
  await access();
  const assign = () =>
    db.exec(
      `select team_assign('${newcomer}',jsonb_build_array(jsonb_build_object('id',id,'expected',updated_at,'assign',true))) from units where id='${unit}'`,
    );
  await assign();
  await db.exec(`set test.uid='${newcomer}'`);
  assert.equal(await count(''), 1);
  assert.equal(await role(), 'sales_rep');
  await assert.rejects(assign(), /Select/);
  await db.exec(`set test.uid='${admin}'`);
  await assert.rejects(access(true), /Assignments changed/);
  await access(true, unit);
  await db.exec(`set test.uid='${newcomer}'`);
  assert.equal(await count(''), 0);
  assert.equal(await role(), 'inactive');
  await db.exec(`set test.uid='${admin}'`);
  await access();
  await db.exec(`set test.uid='${newcomer}'`);
  assert.equal(await role(), 'sales_rep');
  assert.equal(await count(''), 0);
  console.log(
    'Passed: signup, approval, project boundaries, assignment, deactivation and reactivation.',
  );
  await db.exec('reset role');
  await db.exec(migration('008_lead_access'));
  const asUser = id => db.exec(`set role authenticated; set test.uid='${id}'`);
  const createLead = (owner, creator = 'auth.uid()') => db.query(
    `insert into leads(first_name,last_name,phone,assigned_to,created_by)
     values('Test','Lead','123',$1,${creator}) returning *`, [owner]);
  await asUser(admin);
  const leadId = (await createLead(newcomer)).rows[0].id;
  await createLead(null);
  await asUser(newcomer);
  assert.equal((await db.query('select * from leads')).rows.length, 1);
  await createLead(newcomer);
  await assert.rejects(createLead(null));
  await assert.rejects(createLead(admin));
  await assert.rejects(createLead(newcomer, `'${admin}'`));
  await assert.rejects(db.exec('update leads set assigned_to=null'));
  await db.exec(`update leads set stage='Interested' where id='${leadId}';
    insert into lead_notes(lead_id,author_id,note) values('${leadId}',auth.uid(),'Called')`);
  await asUser(admin);
  await db.exec(`update leads set assigned_to=null where id='${leadId}'`);
  await asUser(newcomer);
  assert.equal((await db.query(`select * from lead_notes where lead_id='${leadId}'`)).rows.length, 0);
  await assert.rejects(db.exec(`insert into lead_notes(lead_id,author_id,note) values('${leadId}',auth.uid(),'Hidden')`));
  await asUser(admin);
  await access(true);
  await assert.rejects(createLead(newcomer));
  await asUser(newcomer);
  await assert.rejects(createLead(newcomer));
  await db.exec('reset role; set role anon');
  await assert.rejects(db.query('select * from leads'));
  console.log('Passed lead access, creation, reassignment and note isolation.');
  // Emulate Storage tables and exercise actual Postgres RLS without a live bucket.
  await db.exec(`reset role; create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert,delete on storage.objects to authenticated;`);
  await db.exec(migration('009_unit_media'));
  await asUser(admin);
  const photo = project + '/' + crypto.randomUUID() + '.webp';
  const clip = project + '/' + crypto.randomUUID() + '.mp4';
  const stage = path => db.exec(`insert into storage.objects values ('unit-media','${path}'),('unit-media','${path}.thumb.webp')`);
  await assert.rejects(stage(other + '/' + crypto.randomUUID() + '.webp'));
  await stage(photo);
  await stage(clip);
  const add = (number, file) => db.query(`insert into units(building_id,unit_number,type,floor,area_sqft,price,media)
    values ('${building}',$1,'Studio',2,500,1234,array[$2]) returning id`,[number,file]);
  await assert.rejects(add('missing',project+'/'+crypto.randomUUID()+'.webp'));
  const mediaId = (await add('media',photo)).rows[0].id;
  const editMedia = paths => db.exec(`select edit_listing_media('${mediaId}',(select updated_at from units where id='${mediaId}'),
    'Media',1234,'Available','${rep}','{${paths}}')`);
  await assert.rejects(editMedia([photo,photo]));
  await editMedia([clip,photo]);
  const files = async () => (await db.query('select name from storage.objects')).rows.length;
  await db.exec('delete from storage.objects');
  assert.equal(await files(),4);
  await asUser(rep);
  assert.equal(await files(),4);
  await assert.rejects(stage(project + '/' + crypto.randomUUID() + '.webp'));
  await assert.rejects(add('denied',photo));
  await assert.rejects(editMedia([]));
  await asUser(second);
  assert.equal(await files(),0);
  await asUser(admin);
  await editMedia([photo]);
  await db.exec('delete from storage.objects');
  assert.equal(await files(),2);
  console.log('Passed private media upload, assignment, validation, edit and cleanup.');
  const cover = admin + '/' + crypto.randomUUID() + '.webp';
  await stage(cover);
  const makeProject = () => db.query(`select id from create_inventory_project('New','Main','City','Planning','Tower',3,'{${cover}}')`);
  const newProject = (await makeProject()).rows[0].id;
  assert.equal((await db.query(`select * from buildings where project_id='${newProject}'`)).rows.length,1);
  assert.equal(await files(),4);
  await db.exec('delete from storage.objects');
  assert.equal(await files(),4);
  await asUser(rep);
  await assert.rejects(makeProject());
  assert.equal(await files(),2);
  await db.exec(`reset role; insert into map_project_access values ('${rep}','${newProject}',false)`);
  await asUser(rep);
  assert.equal(await files(),4);
  console.log('Passed director project creation and project gallery isolation.');
  await db.exec('reset role');
  await db.exec(migration('010_booking_reporting'));
  await asUser(admin);
  const existing = (await db.query("select * from bookings where status='Confirmed'")).rows;
  assert(existing.length && existing.every(row=>row.estimated));
  await asUser(rep);
  const buyer = (await createLead(rep)).rows[0].id;
  await asUser(admin);
  await db.exec(`insert into unit_locations(unit_id,country,city,address,lng,lat,purpose,currency)
    values('${mediaId}','PK','Karachi','Tower',67,25,'Sale','PKR')`);
  const reserve = amount => db.query(`select book_property_unit('${buyer}','${mediaId}',auth.uid(),${amount})`);
  const summary = async()=> (await db.query("select dashboard_summary(current_date,current_date+1) as data")).rows[0].data;
  await asUser(rep);
  await assert.rejects(reserve(1235), /positive token/);
  await assert.rejects(reserve(0), /positive token/);
  await assert.rejects(reserve(10.005), /positive token/);
  await assert.rejects(db.exec('delete from bookings'));
  await assert.rejects(db.exec('insert into bookings default values'));
  await reserve(200.50);
  await assert.rejects(reserve(1), /UNIT_ALREADY_BOOKED/);
  assert.deepEqual((await summary()).bookingTotals,[{currency:'PKR',tokens:200.5,reserved:1234,count:1,estimated:false}]);
  await asUser(second);
  assert.equal((await summary()).bookingTotals.length,0);
  await asUser(admin);
  assert.equal((await summary()).bookingTotals.length,2);
  await db.exec(`update leads set assigned_to=null where id='${buyer}'`);
  await asUser(rep);
  assert.equal((await summary()).bookingTotals.length,0);
  await db.exec(`reset role; update units set price=9999 where id='${mediaId}';
    update unit_locations set currency='USD' where unit_id='${mediaId}';
    update bookings set status='Cancelled' where estimated`);
  await asUser(admin);
  assert.deepEqual((await summary()).bookingTotals,[{currency:'PKR',tokens:200.5,reserved:1234,count:1,estimated:false}]);
  await db.exec('reset role; set role anon');
  await assert.rejects(db.query('select * from bookings'));
  await assert.rejects(summary());
  console.log('Passed booking access, cancellation, currency and historical prices.');
  await db.exec('reset role');
  await db.exec(migration('011_lead_management'));
  await asUser(admin);
  const contact = (phone,email) => db.query(
    "insert into leads(first_name,last_name,phone,email,created_by,assigned_to) values('Jane','Lee',$1,$2,auth.uid(),auth.uid()) returning id",
    [phone,email]);
  const person = (await contact('0300 1234567','Jane@EXAMPLE.org')).rows[0].id;
  const change = fields=>db.exec(`update leads set ${fields} where id='${person}'`);
  const events = async()=> (await db.query(`select * from lead_activity where lead_id='${person}' order by id`)).rows;
  await assert.rejects(contact('+92 300 1234567','other@example.org'),/already belongs/);
  await assert.rejects(contact('03110000000',' jane@example.org '),/already belongs/);
  await change(`assigned_to='${second}'`);
  await asUser(second);
  await change("priority='Hot',first_name='Jenny'");
  await assert.rejects(change("stage='Lost'"),/reason/);
  await change("stage='Lost',lost_reason='Timing'");
  await change("stage='Interested'");
  await db.exec(`select log_lead_contact('${person}','Call');
    insert into lead_notes(lead_id,author_id,note) values('${person}',auth.uid(),'Test')`);
  assert.equal((await events()).length,7);
  await assert.rejects(change('archived_at=now()'),/Director/);
  await assert.rejects(db.exec("delete from lead_activity"));
  await assert.rejects(change('assigned_to=null'));
  await asUser(rep);
  assert.equal((await events()).length,0);
  await assert.rejects(db.exec(`select log_lead_contact('${person}','Email')`));
  await asUser(admin);
  const activeBefore=(await summary()).totalLeads;
  await change('archived_at=now()');
  assert.equal((await summary()).totalLeads,activeBefore-1);
  await assert.rejects(change("priority='Cold'"),/Restore/);
  await change('archived_at=null');
  assert.equal((await events()).at(-1).event,'Lead restored');
  assert.equal((await summary()).totalLeads,activeBefore);
  console.log('Passed duplicate checks, lead edits, transfers, lost reasons, history isolation and archive.');
  await db.exec('reset role');
  await db.exec(migration('012_follow_ups'));
  await asUser(second);
  const note=(await db.query(`insert into lead_notes(lead_id,author_id,note,task_type,follow_up_date)
    values('${person}',auth.uid(),'Discuss','Call',now()-interval '1 hour') returning id`)).rows[0].id;
  const inbox=async()=> (await db.query("select * from inbox where title='Call due' and unread")).rows;
  assert.equal((await inbox()).length,1);
  await db.exec("insert into notice_reads(notice) select notice from inbox where title='Call due'");
  assert.equal((await inbox()).length,0);
  const updateTask=next=>db.exec(`select change_follow_up('${note}',(select follow_up_date from lead_notes where id='${note}'),${next})`);
  await asUser(rep);
  assert.equal((await inbox()).length,0);
  await assert.rejects(updateTask('null'));
  await asUser(admin);
  assert.equal((await inbox()).length,1);
  await assert.rejects(updateTask('now()'));
  await updateTask("now()+interval '1 day'");
  assert.equal((await inbox()).length,0);
  await asUser(second);
  await assert.rejects(db.exec(`select change_follow_up('${note}',now(),null)`));
  await updateTask('null');
  await assert.rejects(updateTask('null'));
  assert.equal((await events()).at(-1).event,'Follow-up completed');
  console.log('Passed task ownership, reminder isolation, rescheduling, stale updates and completion.');
  await db.exec('reset role');
  await db.exec(migration('013_property_matching'));
  const matches=async()=> (await db.query(`select * from match_properties('${person}')`)).rows;
  await asUser(admin);
  await change("desired_city='Karachi',locality='Clifton',purpose='Sale',budget_currency='PKR',min_beds=2,min_baths=1,min_area=400");
  assert.equal((await events()).at(-1).event,'Preferences updated');
  await db.exec(`reset role;
    update units set assigned_to='${second}' where building_id='${building}' and unit_number in ('211','212','213','214');
    update unit_locations set city='karachi',currency='PKR',purpose='Sale',bedrooms=2,bathrooms=1,
      neighborhood=case when u.unit_number='212' then 'Clifton' else 'Other' end
      from units u where u.id=unit_id and u.building_id='${building}' and u.unit_number in ('211','212','213','214','215');
    update units set status='Booked' where building_id='${building}' and unit_number='214'`);
  await asUser(second);
  assert.deepEqual((await matches()).map(m=>m.unit_number),['212','211','213']);
  await change("budget_max=21100");
  assert.equal((await matches()).length,1);
  await change("min_baths=2");
  assert.equal((await matches()).length,0);
  await change("min_baths=1,budget_currency='USD'");
  assert.equal((await matches()).length,0);
  await change("budget_currency='PKR'");
  await asUser(rep);
  assert.equal((await matches()).length,0);
  console.log('Passed matching, currency, locality ranking, booking and assignment isolation.');
  await db.exec('reset role');
  await db.exec(migration('014_client_sharing'));
  const sampleSql=readFileSync('supabase/karachi_demo.sql','utf8')
    .replace('zayanbricktx@gmail.com','a').replace('c807977c-fc9a-4841-bcbe-424f550c58a0',second);
  await db.exec(sampleSql);
  await asUser(second);
  const demos=(await db.query("select unit_id from mapped_units where project like 'Karachi Demo · %'")).rows;
  assert.equal(demos.length,60);
  assert.equal((await db.query("select id from leads where last_name='Demo KHI'")).rows.length,20);
  const idsToShare=demos.slice(0,2).map(r=>r.unit_id);
  const link=async()=> (await db.query(`select make_share('{${idsToShare}}','Test',3,null) k`)).rows[0].k;
  await asUser(rep);
  await assert.rejects(link());
  await asUser(second);
  const key=await link();
  const openShare=async()=> (await db.query(`select open_share('${key}') data`)).rows[0].data;
  await db.exec('reset role; set role anon');
  assert.equal((await openShare()).items.length,2);
  await assert.rejects(db.query('select * from client_shares'));
  await db.exec(`reset role;update units set status='Booked' where id='${idsToShare[0]}';set role anon`);
  assert.equal((await openShare()).items.length,1);
  await asUser(second);
  await db.exec(`update client_shares set revoked_at=now() where token='${key}'`);
  assert.equal(await openShare(),null);
  console.log('Passed Karachi seed, share permissions, availability and revocation.');
  await db.exec('reset role');
  await db.exec(migration('015_visits_payments'));
  await asUser(second);
  const visitor=(await db.query("select id from leads where last_name='Demo KHI' limit 1")).rows[0].id;
  const visitArgs="'"+visitor+"','"+demos[5].unit_id+"',auth.uid(),date_trunc('minute',now())+interval '30 minutes',60,'Lobby'";
  const schedule="select save_visit("+visitArgs+",'Scheduled',null,null,null)";
  await db.exec(schedule);
  await assert.rejects(db.exec(schedule),/conflict/);
  assert.equal((await db.query("select sum(total)::int as n from visit_counts(current_date,'UTC')")).rows[0].n,1);
  await db.exec("select save_visit("+visitArgs+",'Scheduled',null,id,revision) from site_visits");
  await assert.rejects(db.exec("select save_visit("+visitArgs+",'Cancelled','Changed',id,1) from site_visits"),/changed/);
  assert.equal((await db.query("select * from inbox where notice like 'visit-%'")).rows.length,1);
  await asUser(rep);
  assert.equal((await db.query("select * from visit_calendar")).rows.length,0);
  await asUser(second);
  await db.exec("select save_visit("+visitArgs+",'Cancelled','Client away',id,revision) from site_visits");
  assert.equal((await db.query("select * from inbox where notice like 'visit-%'")).rows.length,0);
  await asUser(admin);
  const bookingKey=(await db.query("select id from bookings where unit_id='"+mediaId+"'")).rows[0].id;
  const planSql="select plan_payments('"+bookingKey+"',3,'2028-01-31',true)";
  await db.exec(planSql);
  await assert.rejects(db.exec(planSql));
  assert.deepEqual((await db.query("select sum(amount)::float total, min(due)::text first from installments")).rows[0],{total:1033.5,first:'2028-01-31'});
  const paySql="select record_payment('"+bookingKey+"',1,100,'Ref-1')";
  await db.exec(paySql);
  assert.deepEqual((await db.query("select collected::float,next_due::text from payment_accounts where id='"+bookingKey+"'")).rows[0],{collected:300.5,next_due:'2028-01-31'});
  await db.exec("select record_payment('"+bookingKey+"',1,244.50,'Ref-rest')");
  assert.equal((await db.query("select next_due::text from payment_accounts where id='"+bookingKey+"'")).rows[0].next_due,'2028-02-29');
  await assert.rejects(db.exec(paySql.replace("1,100,'Ref-1'","2,100,'ref-1'")),/duplicate key/);
  await assert.rejects(db.exec(paySql.replace("100,'Ref-1'","300,'Ref-2'")),/balance/);
  await asUser(second);
  await assert.rejects(db.exec(planSql),/Director/);
  assert.equal((await db.query("select * from receipts")).rows.length,0);
  console.log('Passed visits, conflicts, reminders, plan totals, receipts and role isolation.');
  await db.close();
  console.log(
    'Passed: 5,000 units, filters, viewport, radius, polygon, edits, validation, role and project isolation.',
  );
}
main().catch((e) => {
  console.error(e.message, e.position, e.detail);
  process.exitCode = 1;
});
