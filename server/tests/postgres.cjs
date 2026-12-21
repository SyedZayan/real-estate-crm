// Run after building the server. No network or live records.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = require('node:crypto').randomBytes(32).toString('hex');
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
  let delivered;
  const app = await buildApp(
    pool,
    () => {
      const isolated = new PGlite();
      const query = async (q, p) => (p ? isolated.query(q, p) : (await isolated.exec(q)).at(-1));
      return { query, connect: async () => ({ query, release() {} }), end: () => isolated.close() };
    },
    async (email, purpose, code) => {
      delivered = code;
    },
  );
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
  const challenge = async (purpose, token, path = '') => {
    await api(path + 'auth/code', { email: user.email, purpose }, token);
    return delivered;
  };
  const staffCode = await challenge('staff');
  await api('auth/signup', { ...user, full_name: 'Test Director', code: '00000000' }, null, 400);
  const { user: profile } = await api(
    'auth/signup',
    { ...user, full_name: 'Test Director', code: staffCode },
    null,
    201,
  );
  await api('auth/login', user, null, 403);
  await db.exec(
    "update profiles set role='admin';insert into projects(name,location) values('Karachi','City');insert into map_project_access(user_id,project_id,can_edit) select profiles.id,projects.id,true from profiles cross join projects",
  );
  const { token } = await api('auth/login', user);
  const other = (await api('auth/login', user)).token;
  await api('auth/logout', {}, other);
  await api('auth/me', null, other, 401);
  const { TOTP, Secret } = await import('otpauth');
  const setup = await api('auth/security', { action: 'begin', password: user.password }, token);
  const otp = new TOTP({ secret: Secret.fromBase32(setup.secret) });
  const factor = otp.generate();
  const { recovery } = await api(
    'auth/security',
    { action: 'enable', password: user.password, code: factor },
    token,
  );
  await api('auth/login', user, null, 403);
  await api('auth/login', { ...user, factor }, null, 403);
  const recovered = await api('auth/login', { ...user, factor: recovery });
  assert.ok((await api('auth/security', null, recovered.token)).recovered);
  await api('auth/login', { ...user, factor: recovery }, null, 403);
  await db.exec('update crm_memberships set last_step=null');
  await api(
    'auth/security',
    { action: 'disable', password: user.password, code: otp.generate() },
    token,
  );
  assert.equal((await api('auth/security', null, token)).sessions, 1);
  console.log('Passed verification, logout, MFA, replay prevention and recovery');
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
  assert.equal(read.statusCode, 200, read.body.slice(0, 120));
  assert.ok(read.rawPayload.equals(image));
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
  assert.match((await api('nestai', { action: 'priorities' }, token)).text, /Confirm visit/);
  const originalFetch = global.fetch;
  const originalKey = process.env.GROQ_API_KEY;
  const originalVisit = (await db.query('select starts from site_visits')).rows[0].starts;
  try {
    await db.exec("update site_visits set starts=now()-interval '1 day'");
    process.env.GROQ_API_KEY = 'isolated';
    global.fetch = async (_, init) => {
      const message = JSON.parse(JSON.parse(init.body).messages[1].content);
      assert.deepEqual(message.context, [{ status: 'Scheduled', visits: 1 }]);
      return Response.json({ choices: [{ message: { content: 'Review past visits' } }] });
    };
    assert.equal((await api('nestai', { action: 'coaching' }, token)).text, 'Review past visits');
  } finally {
    await db.query('update site_visits set starts=$1', [originalVisit]);
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalKey;
  }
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
  await db.exec('update installments set due=current_date where seq=1');
  assert.ok((await crm('inbox')).some((n) => n.notice.startsWith('payment-')));
  const rep2 = crypto.randomUUID();
  await query(
    "insert into auth.users(id,email,email_confirmed_at) values($1,'second@example.test',now())",
    [rep2],
  );
  await query("update profiles set role='sales_rep' where id=$1", [rep2]);
  await query('insert into map_project_access(user_id,project_id,can_edit) values($1,$2,false)', [
    rep2,
    project.id,
  ]);
  const batch = [1, 2, 3].map((i) => ({
    first_name: 'Test',
    last_name: 'Lead',
    phone: '0300800000' + i,
    created_by: profile.id,
    assigned_to: 'Round robin',
  }));
  const imported = await crm('leads', { action: 'insert', data: batch });
  assert.equal(imported[0].assigned_to, imported[2].assigned_to);
  assert.notEqual(imported[0].assigned_to, imported[1].assigned_to);
  await api(
    'crm/leads',
    { action: 'insert', data: [{ ...batch[0], phone: '03008000004' }, batch[0]] },
    token,
    409,
  );
  assert.equal((await crm('lead_signals')).length, 4);
  assert.equal((await crm('follow_up_queue')).length, 3);
  const bulk = { values: { rows: imported.slice(0, 2), stage: 'Lost', reason: 'Timing' } };
  await api('crm/bulk_leads', bulk, repToken, 403);
  assert.equal(await crm('bulk_leads', bulk), 2);
  await api('crm/bulk_leads', bulk, token, 400);
  assert.equal((await crm('follow_up_queue')).length, 1);
  assert.ok((await crm('lead_sources')).some((s) => s.lost === 2));
  const lost = (await crm('lead_signals')).filter((l) => l.stage === 'Lost');
  await crm('bulk_leads', { values: { rows: lost, stage: 'Contacted' } });
  assert.equal((await crm('follow_up_queue')).length, 3);
  const ownerRows = (await crm('lead_signals')).filter((l) => l.stage === 'Contacted');
  await crm('bulk_leads', { values: { rows: ownerRows, owner: rep.id } });
  const message = {
    values: {
      target: lead.id,
      body: 'Private',
      subject_line: '',
      channel: 'WhatsApp',
      delivery: 'marked sent',
    },
  };
  await api('crm/log_message', message, repToken, 400);
  message.values.target = imported[0].id;
  await api('crm/log_message', message, repToken);
  assert.ok((await crm('lead_activity')).some((x) => x.changes.message === 'Private'));
  await query("update lead_activity set happened_at=now()-interval '8 days' where lead_id=$1", [
    imported[0].id,
  ]);
  assert.ok((await crm('inbox')).some((n) => n.notice.startsWith('idle-')));
  console.log(
    'Passed rotation, import rollback, assignment, recovery, alerts and scoped messages.',
  );
  const target = booking.id;
  const refund = {
    target,
    item: 1,
    refund: 40,
    ref: 'R-1',
    why: 'Adjustment',
    cancel_booking: false,
  };
  const reject = (name, values, actor = token, code = 400) =>
    api('crm/' + name, { values }, actor, code);
  await reject('refund_payment', refund, repToken);
  await reject('refund_payment', { ...refund, refund: 101 });
  await crm('refund_payment', { values: refund });
  await reject('refund_payment', refund, token, 409);
  assert.equal((await crm('payment_accounts'))[0].collected, 260);
  assert.equal((await crm('finance_ledger', { sorts: [['seq', true, false]] }))[0].paid, 60);
  assert.equal(
    (await crm('finance_forecast')).reduce((a, x) => a + x.amount, 0),
    4740,
  );
  assert.deepEqual((await api('crm/finance_ledger', {}, repToken)).data, []);
  const cancel = { ...refund, ref: 'Cancel-1', item: null, refund: 260, cancel_booking: true };
  await reject('refund_payment', { ...cancel, refund: 300 });
  await crm('refund_payment', { values: cancel });
  assert.equal((await crm('cancelled_accounts'))[0].refunded, 260);
  assert.equal((await crm('payment_alerts')).length, 0);
  assert.equal((await crm('units'))[0].status, 'Available');
  const newSale = await crm('book_property_unit', {
    values: {
      p_lead_id: lead.id,
      p_unit_id: unit.id,
      p_booked_by: profile.id,
      p_amount: 200,
      p_notes: null,
    },
  });
  const sale = newSale.booking_id;
  const schedule = [
    { due: '2027-04-01', amount: '800.00' },
    { due: '2027-07-01', amount: '4000.00' },
  ];
  const plan = { target: sale, schedule: JSON.stringify(schedule), down_first: true };
  await reject('custom_plan', plan, repToken);
  await reject('custom_plan', { ...plan, schedule: JSON.stringify(schedule.slice(0, 1)) });
  await crm('custom_plan', { values: plan });
  await reject('custom_plan', plan);
  await crm('record_payment', {
    values: { target: sale, item: 1, paid: 800, receipt: 'TEST-123' },
  });
  await reject('record_payment', { target: sale, item: 1, paid: 1, receipt: 'extra' });
  const details = { target: sale, step: 'request', percent_rate: 2.5, ref: null };
  await reject('change_commission', details, repToken);
  await crm('change_commission', { values: details });
  const pay = { ...details, step: 'pay', ref: 'BANK-1' };
  await reject('change_commission', pay);
  await crm('change_commission', { values: { ...details, step: 'approve' } });
  await crm('change_commission', { values: pay });
  await reject('change_commission', pay);
  await reject('refund_payment', { ...cancel, target: sale, refund: 1000, ref: 'C2' });
  const period = (await query("select date_trunc('month',current_date)::date::text period")).rows[0]
    .period;
  const goal = { period, code: booking.currency, agent: profile.id, goal: 50000 };
  await reject('set_goal', goal, repToken);
  await crm('set_goal', { values: goal });
  await crm('set_goal', { values: { ...goal, agent: null, goal: 250000 } });
  const values = { period, code: booking.currency };
  const agent = (await crm('sales_board', { values })).find((x) => x.agent === profile.id);
  assert.equal(agent.volume, 5000);
  assert.equal(agent.paid_out, 125);
  assert.equal(agent.goal, 50000);
  assert.equal(agent.team_goal, 250000);
  const own = (await api('crm/sales_board', { values }, repToken)).data;
  assert.equal(own.length, 1);
  assert.equal(own[0].agent, rep.id);
  console.log(
    'Passed custom plans, accounting, refunds, cancellation, commissions and monthly goals.',
  );
  const uploadDoc = (actor, kind, target, category, expires, body = image) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers: {
        authorization: 'Bearer ' + actor,
        'content-type': 'image/webp',
        'x-document': encodeURIComponent(
          JSON.stringify({ title: 'Test ' + category, kind, target, category, expires }),
        ),
      },
      payload: body,
    });
  const readDoc = (actor, id) =>
    app.inject({
      method: 'GET',
      url: '/api/v1/documents/' + id,
      headers: { authorization: 'Bearer ' + actor },
    });
  const soon = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const identity = await uploadDoc(repToken, 'Lead', imported[0].id, 'Identity', soon);
  assert.equal(identity.statusCode, 200, identity.body.slice(0, 140));
  const doc = identity.json().id;
  const idRequest = await app.inject({ method: 'GET', url: '/api/v1/documents/' + doc });
  assert.equal(idRequest.statusCode, 401);
  assert.equal((await readDoc(token, doc)).headers['cache-control'], 'private, no-store');
  await reject('document_files', {}, token);
  assert.equal('content' in (await crm('document_index'))[0], false);
  assert.deepEqual((await readDoc(token, doc)).rawPayload, image);
  assert.ok((await crm('inbox')).some((n) => n.notice.startsWith('doc-')));
  await api(
    'documents/' + doc + '/review',
    { decision: 'Verified', expected: 'Pending' },
    repToken,
    403,
  );
  await api('documents/' + doc + '/review', { decision: 'Verified', expected: 'Pending' }, token);
  await api(
    'documents/' + doc + '/review',
    { decision: 'Rejected', expected: 'Pending', reason: 'Stale' },
    token,
    409,
  );
  const agreement = await uploadDoc(token, 'Booking', sale, 'Agreement', null);
  assert.equal(agreement.statusCode, 200);
  assert.equal((await readDoc(repToken, agreement.json().id)).statusCode, 404);
  assert.equal((await uploadDoc(repToken, 'Unit', unit.id, 'Ownership', null)).statusCode, 403);
  assert.equal(
    (await uploadDoc(token, 'Unit', unit.id, 'Ownership', null, Buffer.from('invalid image')))
      .statusCode,
    400,
  );
  const expired = await uploadDoc(token, 'Unit', unit.id, 'Ownership', '2020-01-01');
  assert.equal(expired.statusCode, 200);
  await api(
    'documents/' + expired.json().id + '/review',
    { decision: 'Verified', expected: 'Pending' },
    token,
    409,
  );
  await api(
    'documents/' + expired.json().id + '/review',
    { decision: 'Rejected', expected: 'Pending', reason: 'Expired' },
    token,
  );
  assert.equal((await crm('document_index')).length, 3);
  await api('documents/' + doc + '/review', { decision: 'Archive', expected: 'Verified' }, token);
  assert.equal((await readDoc(repToken, doc)).statusCode, 404);
  const range = {
    start_on: period,
    end_on: (await query('select current_date::text d')).rows[0].d,
    code: booking.currency,
  };
  const report = await crm('analytics', { values: range });
  const sum = (k) => report.series.slice(1).reduce((n, r) => n + r[k], 0);
  assert.equal(sum('volume'), 5000);
  assert.equal(sum('sales'), 1);
  assert.equal(sum('net'), 1000);
  assert.equal((await api('crm/analytics', { values: range }, repToken)).data.inventory.length, 0);
  await reject('analytics', { ...range, start_on: '2020-01-01' });
  console.log(
    'Passed document access, upload, review, expiry, archive, scoped analytics and reconciliation.',
  );
  const access = {
    member_id: rep.id,
    expected: 0,
    disabled: [
      'create',
      'edit',
      'tasks',
      'visits',
      'book',
      'share',
      'documents',
      'upload',
      'reports',
      'ledger',
      'assistant',
    ],
  };
  await reject('rep_permissions', access, repToken, 403);
  assert.equal((await crm('rep_permissions', { values: access })).version, 1);
  await reject('rep_permissions', access);
  assert.equal((await api('auth/me', null, repToken)).user.disabled_actions.length, 11);
  for (const name of [
    'document_index',
    'payment_accounts',
    'analytics',
    'save_visit',
    'make_share',
    'book_property_unit',
    'log_message',
  ])
    await api('crm/' + name, {}, repToken, 403);
  await api('crm/leads', { action: 'insert', data: {} }, repToken, 403);
  await api('crm/leads', { action: 'update', data: {} }, repToken, 403);
  assert.equal(
    (await uploadDoc(repToken, 'Lead', imported[0].id, 'Identity', soon)).statusCode,
    403,
  );
  await api('nestai', { action: 'priorities' }, repToken, 403);
  await api('branches', null, repToken, 403);
  const restored = await crm('rep_permissions', {
    values: { ...access, disabled: [], expected: 1 },
  });
  assert.equal(restored.history.length, 2);
  await api('crm/payment_accounts', {}, repToken);
  const manage = (target, operation, selected = []) =>
    api('portal/manage', { target, operation, selected }, token);
  const issue = { target: lead.id, operation: 'issue', selected: [agreement.json().id] };
  await api('portal/manage', issue, repToken, 403);
  await api('portal/manage', issue, token, 400);
  await api(
    'documents/' + agreement.json().id + '/review',
    { decision: 'Verified', expected: 'Pending' },
    token,
  );
  await api('portal/manage', { ...issue, target: imported[0].id }, token, 400);
  const { invitation } = await api('portal/manage', issue, token);
  const portalKey = (await api('portal/activate', { invitation })).token;
  await api('portal/activate', { invitation }, null, 401);
  const overview = await api('portal/overview', null, portalKey);
  assert.equal(overview.bookings.length, 1);
  assert.equal(overview.files.length, 1);
  assert.ok(
    !JSON.stringify(overview).match(/commission|agent_name|lead_id|notes|email|phone|assigned_to/),
  );
  const billsPortal = await api('portal/schedule/' + sale, null, portalKey);
  assert.equal(billsPortal.rows[0].paid, 800);
  assert.ok(!JSON.stringify(billsPortal).includes('TEST-123'));
  const getFile = (key) =>
    app.inject({
      method: 'GET',
      url: '/api/v1/portal/agreement/' + agreement.json().id,
      headers: { authorization: 'Bearer ' + key },
    });
  assert.equal((await getFile(portalKey)).statusCode, 200);
  const otherInvite = await manage(imported[1].id, 'issue');
  const otherKey = (await api('portal/activate', otherInvite)).token;
  assert.equal((await api('portal/overview', null, otherKey)).bookings.length, 0);
  await api('portal/schedule/' + sale, null, otherKey, 404);
  assert.equal((await getFile(otherKey)).statusCode, 404);
  await api('crm/leads', {}, portalKey, 401);
  await manage(lead.id, 'revoke');
  await api('portal/overview', null, portalKey, 401);
  await api('portal/logout', {}, otherKey);
  await api('portal/overview', null, otherKey, 401);
  console.log(
    'Passed granular permissions, single-use activation, cross-customer isolation, logout and revocation.',
  );
  let ownerTest;
  const director = {
    ...user,
    password: crypto.randomUUID(),
    branch: 'Central',
    director: 'Branch Director',
    code: 'city-hq',
  };
  const verification = await challenge('company');
  await api('companies', { ...director, company: 'New Homes', verification });
  await api('companies', { ...director, company: 'New Homes', verification }, null, 400);
  const login = async (code) =>
    (await api('w/' + code + '/auth/login', { email: user.email, password: director.password }))
      .token;
  const hq = await login('city-hq');
  assert.equal((await api('w/city-hq/crm/team_director', {}, hq)).data, true);
  const hqRoster = (await api('w/city-hq/crm/team_members', {}, hq)).data;
  assert.equal(hqRoster.length, 1);
  assert.equal(hqRoster[0].role, 'admin');
  assert.notEqual(hqRoster[0].id, profile.id);
  await api('w/city-hq/crm/team_members', {}, token, 401);
  await api('crm/team_members', {}, hq, 401);
  await api('w/city-hq/crm/leads', {
    action: 'insert',
    data: { first_name: 'Test', last_name: 'Isolation', phone: '03001231234',
      created_by: hqRoster[0].id, assigned_to: rep.id },
  }, hq, 403);
  assert.equal((await api('w/city-hq/crm/leads', {}, hq)).data.length, 0);
  console.log('Passed separate company rosters, session boundaries and denied foreign lead owner');
  const freshInvite = await api('w/city-hq/auth/invite', {name:'Early member',email:'early@example.test'},hq);
  assert.ok(freshInvite.token);
  console.log('Passed director access and invitations before first property');
  await api('w/city-hq/auth/login', user, null, 401);
  await api(
    'w/city-hq/branches',
    {
      ...director,

      code: 'coast',
      branch: 'Clifton',
    },
    hq,
  );
  await api('w/coast/auth/login', { email: user.email, password: director.password }, null, 401);
  await api('w/coast/auth/reset', {
    email: user.email,
    password: director.password,
    code: await challenge('reset', null, 'w/coast/'),
  });
  const coast = await login('coast');
  const coastRoster = (await api('w/coast/crm/team_members', {}, coast)).data;
  assert.equal(coastRoster.length, 1);
  assert.notEqual(coastRoster[0].id, hqRoster[0].id);
  await api('w/city-hq/crm/team_members', {}, coast, 401);
  await api('w/coast/crm/team_members', {}, hq, 401);
  await db.exec("update crm_branches set office_limit=2 where code='city-hq'");
  await api('w/city-hq/branches', { ...director, code: 'beyond-limit' }, hq, 409);
  await db.exec("update crm_branches set office_limit=3 where code='city-hq'");
  assert.equal((await api('w/city-hq/branches', null, hq)).items.length, 2);
  assert.equal((await api('w/coast/branches', null, coast)).items.length, 1);
  await api('w/coast/branches', null, hq, 401);
  assert.equal(
    (await app.inject({ method: 'GET', url: '/api/v1/w/coast' + links[0] })).statusCode,
    403,
  );
  await api('w/coast/branches', { ...director, code: 'side' }, coast, 409);
  await api(
    'companies',
    { ...director, verification: await challenge('company'), company: 'Another firm' },
    null,
    409,
  );
  await api('w/city-hq/branches', null, token, 401);
  await api('branches', null, hq, 401);
  await api('w/unknown/branches', null, token, 404);
  assert.equal((await api('w/coast/crm/projects', {}, coast)).data.length, 0);
  assert.match(
    (await api('w/coast/nestai', { action: 'priorities' }, coast)).text,
    /No outstanding/,
  );
  assert.match((await api('w/coast/nestai', { action: 'coaching' }, coast)).text, /No visits/);
  console.log('Passed company onboarding, branch boundaries and private NestAI actions.');
  const reset = await challenge('reset', null, 'w/coast/');
  await api('w/coast/auth/reset', { email: user.email, password: director.password, code: reset });
  await api('w/coast/auth/me', null, coast, 401);
  await api(
    'w/coast/auth/reset',
    { email: user.email, password: director.password, code: reset },
    null,
    400,
  );
  {
    const coast = await login('coast');
    const { encrypt } = await import('../dist/modules/security.js');
    const { hashPassword } = await import('../dist/modules/auth/auth.memory.js');
    const owner = { email: 'platform@example.test', password: crypto.randomUUID() };
    const seed = new Secret({ size: 20 });
    await db.query('insert into platform_owner(email,password_hash,secret) values($1,$2,$3)', [
      owner.email,
      hashPassword(owner.password),
      encrypt(seed.base32, 'platform'),
    ]);
    ownerTest = () => ({ ...owner, otp: new TOTP({ secret: seed }).generate() });
    const ownerLogin = { ...owner, otp: new TOTP({ secret: seed }).generate() };
    await api('platform', null, token, 401);
    const access = (await api('platform/login', ownerLogin)).token;
    await api('platform/login', ownerLogin, null, 401);
    await api('crm/projects', {}, access, 401);
    await api('subscription', null, repToken, 403);
    const consoleData = await api('platform', null, access);
    assert.equal(consoleData.companies.length, 2);
    assert.equal(consoleData.companies.find((c) => c.hq === 'city-hq').usage.offices, 2);
    const managePlan = (body, code = 200) => api('platform', body, access, code);
    const initial = await api('w/city-hq/subscription', null, hq);
    assert.equal(initial.account.phase, 'trial');
    await api(
      'w/city-hq/subscription/settings',
      {
        company: 'New Homes',
        currency: 'PKR',
        zone: 'Asia/Karachi',
        contact: 'Public contact',
        address: 'Karachi',
        logo: '',
        greeting: 'Welcome',
        onboarded: true,
      },
      hq,
    );
    assert.equal((await api('w/coast/brand')).company, 'New Homes');
    await api('w/coast/subscription/invoice', { tier: 'Starter' }, coast, 403);
    await api('w/city-hq/subscription/invoice', { tier: 'Professional' }, hq);
    await api('w/city-hq/subscription/invoice', { tier: 'Professional' }, hq, 409);
    const invoice = (await api('w/city-hq/subscription', null, hq)).invoices[0].id;
    await managePlan({ action: 'review', invoice, accept: true }, 409);
    await api('subscription/payment', { invoice, reference: 'TX101' }, token, 409);
    await api('w/city-hq/subscription/payment', { invoice, reference: 'TX101' }, hq);
    await managePlan({ action: 'review', invoice, accept: true });
    await managePlan({ action: 'review', invoice, accept: true }, 409);
    assert.equal((await api('w/city-hq/subscription', null, hq)).account.phase, 'active');
    const terms = {
      action: 'terms',
      hq: 'city-hq',
      tier: 'Starter',
      ends: new Date(Date.now() - 86400000).toISOString(),
      grace_days: 3,
    };
    await managePlan(terms);
    assert.equal((await api('w/city-hq/subscription', null, hq)).account.phase, 'grace');
    await api('w/coast/crm/analytics', {}, coast, 403);
    assert.equal((await api('w/coast/brand')).company, 'NestCRM');
    const starter = consoleData.plans.find((p) => p.name === 'Starter');
    await managePlan({ action: 'plan', plan: { ...starter, seats: 1 } });
    await api('w/city-hq/branches', { ...director, code: 'limit-reached' }, hq, 403);
    await managePlan({ action: 'plan', plan: starter });
    const enterprise = consoleData.plans.find((p) => p.name === 'Enterprise');
    await managePlan({ action: 'plan', plan: { ...enterprise, units: 1, ai: 1 } });
    await api('crm/units', { action: 'insert', data: {} }, token, 403);
    await managePlan({ action: 'plan', plan: enterprise });
    await db.exec("update platform_accounts set state='pending' where hq='city-hq'");
    await api('w/coast/crm/projects', {}, coast, 403);
    await managePlan(terms,409);
    await managePlan({action:'invoice',hq:'city-hq',tier:'Starter',amount:1000},409);
    await managePlan({ action: 'status', hq: 'city-hq', status: 'approve' });
    await managePlan({ action: 'status', hq: 'city-hq', status: 'approve' },409);
    assert.equal((await api('w/city-hq/subscription', null, hq)).account.phase, 'trial');
    await managePlan({ ...terms, grace_days: 0 });
    await api('w/coast/crm/leads', { action: 'insert', data: {} }, coast, 403);
    await api('w/coast/crm/projects', {}, coast);
    await managePlan({ action: 'status', hq: 'city-hq', status: 'suspend' });
    await api('w/coast/brand', null, null, 403);
    await api('w/coast/auth/me', null, coast, 401);
    await managePlan({ action: 'status', hq: 'city-hq', status: 'resume' });
    await managePlan({
      ...terms,
      tier: 'Professional',
      ends: new Date(Date.now() + 86400000).toISOString(),
    });
    await api('platform/logout', {}, access);
    await db.exec('update platform_owner set step=0');
    await api('platform', null, access, 401);
    console.log('Passed owner MFA, billing, approval, expiry, branding and branch suspension');
  }
  if (process.env.BROWSER_TEST) {
    const extra = await crm('units', {
      action: 'insert',
      data: {
        building_id: blocks[0].id,
        unit_number: '102',
        type: 'Studio',
        floor: 1,
        area_sqft: 490,
        price: 2200,
        media: [],
      },
      one: 'required',
    });
    await crm('book_property_unit', {
      values: {
        p_lead_id: lead.id,
        p_unit_id: extra.id,
        p_booked_by: profile.id,
        p_amount: 200,
        p_notes: null,
      },
    });
  }
  if (process.env.BROWSER_TEST)
    await require('./browser.cjs')(app, user, lead.id, director, () => delivered, ownerTest);
  await app.close();
  await db.close();
})().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 420));
  process.exitCode = 1;
});
