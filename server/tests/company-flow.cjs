// Fresh directory + office. Default is in-memory PGlite. An explicit loopback QA
// database must be empty and owned by the disposable nest_test login.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const real = process.env.NEST_FLOW_DATABASE;
if (real) {
  const u = new URL(real);
  assert.equal(u.hostname, '127.0.0.1');
  assert.equal(u.pathname, '/nestcrm_qa');
  assert.equal(u.username, 'nest_test');
  assert(!u.search);
}
Object.assign(process.env, {
  NODE_ENV: real ? 'development' : 'test',
  DATA_MODE: real ? 'postgres' : 'memory',
  DATABASE_URL: real || 'postgresql://localhost/unused',
  DATABASE_SSL: 'false',
  JWT_SECRET: randomUUID(),
  USE_PREPARED_OFFICES: real ? '1' : '0',
  REQUIRE_COMPANY_APPROVAL: '0',
});
function memory() {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  const query = async (q, p) => (p ? db.query(q, p) : (await db.exec(q)).at(-1));
  return { query, connect: async () => ({ query, release() {} }), end: () => db.close() };
}
(async () => {
  const { install } = await import('../dist/schema.js');
  const { createPgPool } = await import('../dist/shared/pg.js');
  const { buildApp } = await import('../dist/app.js');
  const root = real ? createPgPool() : memory();
  await install(root);
  if (real) await import('../dist/prepare-office.js');
  let verification;
  const app = await buildApp(root, real ? undefined : memory, async (_, purpose, code) => {
    if (purpose === 'company') verification = code;
  });
  try {
    let office = '';
    const api = async (path, body, token, status = 200) => {
      const res = await app.inject({
        method: body ? 'POST' : 'GET',
        url: '/api/v1/' + office + path,
        payload: body,
        headers: token ? { authorization: 'Bearer ' + token } : {},
      });
      assert.equal(
        res.statusCode,
        status,
        path +
          ' expected ' +
          status +
          ' got ' +
          res.statusCode +
          ' ' +
          (res.statusCode >= 400 ? res.body.slice(0, 200) : ''),
      );
      return res.json();
    };
    const credentials = { email: 'director@example.test', password: randomUUID() };
    await api('auth/code', { email: credentials.email, purpose: 'company' });
    const { code } = await api('companies', {
      company: 'Karachi Homes',
      director: 'Office Director',
      ...credentials,
      verification,
    });
    assert.equal(code, 'karachi-homes');
    office = 'w/' + code + '/';
    const admin = (await api('auth/login', credentials)).token;
    const crm = async (name, body = {}, key = admin, status = 200) =>
      (await api('crm/' + name, body, key, status)).data;
    const project = await crm('create_inventory_project', {
      values: {
        title: 'Waterfront',
        address: 'Clifton',
        city_name: 'Karachi',
        phase: 'Ready to Move',
        tower: 'A',
        floors: 4,
        files: [],
      },
    });
    const [building] = await crm('buildings');
    assert.equal(building.project_id, project.id);
    const units = [];
    for (const number of ['101', '102', '103'])
      units.push(
        await crm('units', {
          action: 'insert',
          data: {
            building_id: building.id,
            unit_number: number,
            type: 'Studio',
            floor: 1,
            area_sqft: 500,
            price: 5000000,
            media: [],
          },
          one: 'required',
        }),
      );
    const people = [];
    for (const name of ['Aisha', 'Ali']) {
      const email = name + '@example.test',
        password = randomUUID();
      const invitation = await api('auth/invite', { name, email }, admin);
      await api('auth/activate', { ...invitation, password });
      await api('auth/login', { email, password }, null, 403);
      const rep = (await crm('team_members')).find((r) => r.email === email.toLowerCase());
      assert(rep.verified);
      await crm('team_access', {
        values: {
          member: rep.id,
          expected: rep.updated_at,
          selected: [project.id],
          deactivate: false,
          release_ids: [],
        },
      });
      const token = (await api('auth/login', { email, password })).token;
      assert.deepEqual(await crm('units', {}, token), []);
      people.push({ ...rep, token });
    }
    console.log(
      'Passed signup, initial project, three units, two invite activations and pending access checks',
    );
    const [a, b] = people;
    const assign = (rep, unit, status = 200) =>
      crm(
        'team_assign',
        {
          values: {
            member: rep.id,
            changes: [{ id: unit.id, expected: unit.updated_at, assign: true }],
          },
        },
        admin,
        status,
      );
    await assign(a, units[0]);
    await assign(b, units[1]);
    await assign(b, units[0], 400);
    for (const [i, rep] of people.entries()) {
      assert.deepEqual(
        (await crm('units', {}, rep.token)).map((u) => u.id),
        [units[i].id],
      );
      assert.deepEqual(await crm('team_members', {}, rep.token), []);
      await api('auth/invite', { name: 'Test', email: 'other@example.test' }, rep.token, 403);
      rep.lead = await crm(
        'leads',
        {
          action: 'insert',
          one: 'required',
          data: {
            first_name: 'Buyer',
            last_name: String(i),
            phone: '0300111111' + i,
            assigned_to: rep.id,
            created_by: rep.id,
          },
        },
        rep.token,
      );
    }
    assert.deepEqual(
      (await crm('leads', {}, a.token)).map((l) => l.id),
      [a.lead.id],
    );
    const book = (rep, unit, lead, status = 200) =>
      crm(
        'book_property_unit',
        {
          values: {
            p_lead_id: lead.id,
            p_unit_id: unit.id,
            p_booked_by: rep.id,
            p_amount: 50000,
            p_notes: null,
          },
        },
        rep.token,
        status,
      );
    await book(b, units[0], b.lead, 400);
    await book(a, units[2], a.lead, 400);
    await book(a, units[0], b.lead, 400);
    assert.equal((await crm('bookings')).length, 0);
    assert.deepEqual(await crm('booking_totals'), []);
    console.log('Passed listing and buyer isolation, stale assignments and denied bookings');
    const permissions = (expected, disabled) =>
      crm('rep_permissions', { values: { member_id: a.id, expected, disabled } });
    const session = () => api('auth/me', null, a.token);
    const before = (await session()).changes;
    assert.ok(before.inventory && before.team && before.leads);
    await crm('units', {}, a.token);
    assert.deepEqual((await session()).changes, before);
    await permissions(0, ['book']);
    const blocked = await session();
    assert.deepEqual(blocked.user.disabled_actions, ['book']);
    assert.notEqual(blocked.changes.team, before.team);
    await book(a, units[0], a.lead, 403);
    assert.deepEqual((await session()).changes, blocked.changes);
    await permissions(1, []);
    const restored = await session();
    assert.deepEqual(restored.user.disabled_actions, []);
    await book(a, units[0], a.lead);
    await book(a, units[0], a.lead, 400);
    assert.equal((await crm('units', {}, a.token))[0].status, 'Booked');
    assert.equal((await crm('bookings', {}, a.token)).length, 1);
    assert.equal((await crm('bookings', {}, b.token)).length, 0);
    const after = (await session()).changes;
    assert.notEqual(after.sales, restored.changes.sales);
    assert.equal(after.inventory, before.inventory);
    console.log('Passed office change tracking, unchanged reads and denied writes');
    const totals = await crm('booking_totals');
    assert.equal(totals.length, 1);
    assert.match(totals[0].currency, /^[A-Z]{3}$/);
    assert.equal(totals[0].count, 1);
    assert.equal(totals[0].reserved, 5000000);
    assert.equal(totals[0].tokens, 50000);
    assert.deepEqual(await crm('booking_totals', {}, a.token), totals);
    assert.deepEqual(await crm('booking_totals', {}, b.token), []);
    assert.equal((await crm('payment_accounts', {}, b.token)).length, 0);
    const [sale] = await crm('payment_accounts');
    assert.equal(Number(sale.booking_amount), 50000);
    const schedule = [{ due: '2028-06-30', amount: '4950000.00' }];
    await crm('custom_plan', { values: { target: sale.id, schedule, down_first: false } });
    assert.equal((await crm('installments')).length, 1);
    assert.equal((await crm('bookings')).length, 1);
    console.log('Passed booking, duplicate rejection, ledger and director oversight');
    const changeAccess = async (deactivate) => {
      const member = (await crm('team_members')).find((m) => m.id === b.id);
      await crm('team_access', {
        values: {
          member: b.id,
          expected: member.updated_at,
          selected: deactivate ? [] : [project.id],
          deactivate,
          release_ids: deactivate ? [units[1].id] : [],
        },
      });
    };
    await changeAccess(true);
    await api('auth/me', null, b.token, 401);
    await changeAccess(false);
    await api('auth/me', null, b.token, 401);
    assert.equal((await crm('units')).find((u) => u.id === units[1].id).assigned_to, null);
    console.log('Passed deactivation, released listing and invalidated session after reapproval');
  } finally {
    await app.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
