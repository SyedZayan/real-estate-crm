// Run after building the server. No network or live records.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-run-only-isolated-postgres-secret';
process.env.DATA_MODE = 'memory';
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
(async () => {
  const db = new PGlite();
  const query = async (q, params) => (params ? db.query(q, params) : (await db.exec(q)).at(-1));
  const pool = { query, connect: async () => ({ query, release() {} }), end: async () => {} };
  const { install } = await import('../dist/schema.js');
  await install(pool);
  const { buildApp } = await import('../dist/app.js');
  const app = await buildApp(pool);
  const api = async (path, body, token, code = 200) => {
    const res = await app.inject({
      method: body ? 'POST' : 'GET',
      url: '/api/v1/' + path,
      headers: token ? { authorization: 'Bearer ' + token } : {},
      payload: body,
    });
    assert.equal(res.statusCode, code, path + ' ' + res.body.slice(0, 200));
    return res.json();
  };
  const user = { email: 'director@example.test', password: crypto.randomUUID() };
  const { user: profile } = await api(
    'auth/signup',
    { ...user, full_name: 'Test Director' },
    null,
    201,
  );
  await api('auth/login', user, null, 403);
  await db.exec(
    "update profiles set role='admin';insert into projects(name,location) values('Karachi','City');insert into map_project_access(user_id,project_id,can_edit) select profiles.id,projects.id,true from profiles cross join projects",
  );
  const { token } = await api('auth/login', user);
  const crm = async (name, body = {}) => (await api('crm/' + name, body, token)).data;
  assert.equal(await crm('team_director'), true);
  console.log('Passed installation, pending signup, login and scoped role.');
  const project = await crm('create_inventory_project', {
    values: {
      title: 'Test tower',
      address: 'Clifton',
      city_name: 'Karachi',
      phase: 'Ready to Move',
      tower: 'A',
      floors: 3,
      files: [],
    },
  });
  const blocks = await crm('buildings', {
    filters: [['eq', 'project_id', project.id]],
    columns: '*,project:projects(*)',
  });
  const unit = await crm('units', {
    action: 'insert',
    data: {
      building_id: blocks[0].id,
      unit_number: '101',
      type: 'Studio',
      floor: 1,
      area_sqft: 500,
      price: 5000,
      media: [],
    },
    one: 'required',
    columns: '*,building:buildings(*,project:projects(*))',
  });
  assert.equal(unit.building.project.name, 'Test tower');
  const mediaPath = project.id + '/' + crypto.randomUUID() + '.webp';
  const image = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../../public/karachi-demo.webp'),
  );
  const uploaded = await app.inject({
    method: 'PUT',
    url: '/api/v1/files/' + mediaPath,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'image/webp' },
    payload: image,
  });
  assert.equal(uploaded.statusCode, 200, uploaded.body);
  const { links } = await api('files/links', { paths: [mediaPath] }, token);
  const read = await app.inject({ method: 'GET', url: '/api/v1' + links[0] });
  assert.equal(read.statusCode,200,read.body.slice(0,120));assert.ok(read.rawPayload.equals(image));
  await api('files/remove', { keys: [mediaPath] }, token);
  console.log('Passed private WebP upload, signed read and cleanup.');
  const lead = await crm('leads', {
    action: 'insert',
    data: { first_name: 'Foo', last_name: 'Bar', phone: '03001234567', created_by: profile.id },
    one: 'required',
  });
  await crm('unit_locations', {
    action: 'upsert',
    data: {
      unit_id: unit.id,
      country: 'PK',
      city: 'Karachi',
      address: 'Street',
      lng: 67,
      lat: 25,
      currency: 'PKR',
      purpose: 'Sale',
      images: [],
    },
  });
  assert.equal((await crm('mapped_units')).length, 1);
  const projects = await crm('projects', { columns: '*,building_count,unit_count' });
  assert.equal(projects.find((p) => p.id === project.id).unit_count, 1);
  assert.equal(
    (
      await crm('search_mapped_units', {
        values: { filters: {}, west: 66, south: 24, east: 68, north: 26, boundary: null },
      })
    ).length,
    1,
  );
  const original = global.fetch;
  process.env.GROQ_API_KEY = 'test-fixture';
  let prompt;
  global.fetch = async (_, opts) => {
    prompt = JSON.parse(opts.body);
    return Response.json({ choices: [{ message: { content: 'Draft for review' } }] });
  };
  try {
    const draft = await api(
      'nestai',
      { action: 'message', id: lead.id, prompt: 'Request meeting' },
      token,
    );
    assert.equal(draft.text, 'Draft for review');
    const context = JSON.parse(prompt.messages[1].content).context;
    assert.ok(!('priority' in context) && !('phone' in context) && !('stage' in context));
  } finally {
    global.fetch = original;
    delete process.env.GROQ_API_KEY;
  }
  const key = await crm('make_share', {
    values: {
      selection: [unit.id],
      caption: 'Test properties',
      days: 1,
      contact_number: '923001234567',
    },
  });
  assert.equal((await api('crm/open_share', { values: { key_id: key } })).data.items.length, 1);
  console.log('Passed projects, units, leads, map, anonymous share.');
  await crm('save_visit', {
    values: {
      buyer: lead.id,
      property_id: unit.id,
      host: profile.id,
      appointment: new Date(Date.now() + 1800000).toISOString(),
      duration_minutes: 60,
      meeting_point: 'Here',
      visit_status: 'Scheduled',
      result: null,
      visit_id: null,
      expected: null,
    },
  });
  assert.equal((await crm('visit_calendar')).length, 1);
  assert.ok((await crm('inbox')).some((n) => n.notice.startsWith('visit-')));
  await crm('book_property_unit', {
    values: {
      p_lead_id: lead.id,
      p_unit_id: unit.id,
      p_booked_by: profile.id,
      p_amount: 200,
      p_notes: null,
    },
  });
  const [booking] = await crm('payment_accounts');
  await crm('plan_payments', {
    values: { target: booking.id, months: 3, first_due: '2027-01-31', credit_token: true },
  });
  await crm('record_payment', {
    values: { target: booking.id, item: 1, paid: 100, receipt: 'TEST-1' },
  });
  const bills = await crm('installments', {
    columns: 'seq,due,amount,token_credit,receipts(amount,reference,recorded_at)',
    sorts: [['seq', true, false]],
  });
  assert.equal(bills[0].receipts[0].amount, 100);
  console.log('Passed calendar, inbox, booking, installments and receipts.');
  const member = { email: 'rep@example.test', password: crypto.randomUUID() };
  const invite = await api('auth/invite', { name: 'Visitor', email: member.email }, token);
  const activate = { token: invite.token, password: member.password };
  await api('auth/activate', activate);
  await api('auth/activate', activate, null, 400);
  const rep = (await crm('team_members')).find((r) => r.email === member.email);
  assert.ok(rep.verified);
  await crm('team_access', {
    values: {
      member: rep.id,
      expected: rep.updated_at,
      selected: [project.id],
      deactivate: false,
      release_ids: [],
    },
  });
  const { token: repToken } = await api('auth/login', member);
  for (const name of ['payments_accounts', 'installments', 'visit_calendar', 'units', 'leads'].map(
    (n) => n.replace('payments_accounts', 'payment_accounts'),
  )) {
    assert.deepEqual((await api('crm/' + name, {}, repToken)).data, [], name);
  }
  assert.equal((await api('crm/team_director', {}, repToken)).data, false);
  await api(
    'crm/record_payment',
    { values: { target: booking.id, item: 1, paid: 10, receipt: 'TEST-2' } },
    repToken,
    400,
  );
  console.log('Passed single-use activation, director approval and representative isolation.');
  if (process.env.BROWSER_TEST) await require('./browser.cjs')(app, user, token);
  await app.close();
  await db.close();
})().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 420));
  process.exitCode = 1;
});
