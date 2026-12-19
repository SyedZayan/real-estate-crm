import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { buildApp } from '../src/app.js';
import { LEAD_1_ID, UNIT_1_ID, UNIT_2_ID } from '../src/shared/memory-db.js';

describe('NestCRM Full API Suite (v1)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let directorToken = '';
  let repToken = '';

  before(async () => {
    app = await buildApp();

    const dirRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'director@nestcrm.local', password: 'Director123!' },
    });
    directorToken = dirRes.json().token;

    const repRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'rep@nestcrm.local', password: 'SalesRep123!' },
    });
    repToken = repRes.json().token;
  });

  after(async () => {
    await app.close();
  });

  it('Team: director lists members, sales_rep is forbidden', async () => {
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/team/members',
      headers: { authorization: `Bearer ${repToken}` },
    });
    assert.equal(forbidden.statusCode, 403);

    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/team/members',
      headers: { authorization: `Bearer ${directorToken}` },
    });
    assert.equal(ok.statusCode, 200);
    assert.ok(ok.json().members.length >= 2);
  });

  it('Projects & Map: rep sees assigned unit only; optimistic concurrency enforced', async () => {
    const repUnits = await app.inject({
      method: 'GET',
      url: '/api/v1/units',
      headers: { authorization: `Bearer ${repToken}` },
    });
    assert.equal(repUnits.statusCode, 200);
    assert.equal(repUnits.json().units.length, 1);
    assert.equal(repUnits.json().units[0].id, UNIT_1_ID);

    const staleEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/units/${UNIT_1_ID}`,
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        expected_updated_at: '2020-01-01T00:00:00.000Z',
        price: 46000000,
      },
    });
    assert.equal(staleEdit.statusCode, 409);

    const mapRes = await app.inject({
      method: 'GET',
      url: '/api/v1/map/units?city=Karachi',
      headers: { authorization: `Bearer ${repToken}` },
    });
    assert.equal(mapRes.statusCode, 200);
    assert.equal(mapRes.json().units.length, 1);
  });

  it('Leads & Matching: duplicate phone rejected, property matching works', async () => {
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/leads',
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        first_name: 'Dup',
        last_name: 'Lead',
        phone: '+92 321-2345678',
      },
    });
    assert.equal(dupRes.statusCode, 409);

    const matchRes = await app.inject({
      method: 'GET',
      url: `/api/v1/leads/${LEAD_1_ID}/matches`,
      headers: { authorization: `Bearer ${repToken}` },
    });
    assert.equal(matchRes.statusCode, 200);
    assert.equal(matchRes.json().matches.length, 1);
    assert.equal(matchRes.json().matches[0].unit.id, UNIT_1_ID);
  });

  it('Shares: create, public open, and revoke lifecycle', async () => {
    const shareRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shares',
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        units: [UNIT_2_ID],
        title: 'Penthouse Shortlist',
        contact: '+923001234567',
        days: 3,
      },
    });
    assert.equal(shareRes.statusCode, 201);
    const token = shareRes.json().share.token;

    const publicRes = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shares/${token}`,
    });
    assert.equal(publicRes.statusCode, 200);
    assert.equal(publicRes.json().items.length, 1);

    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/shares/${token}`,
      headers: { authorization: `Bearer ${directorToken}` },
    });
    assert.equal(revokeRes.statusCode, 200);

    const afterRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/public/shares/${token}`,
    });
    assert.equal(afterRevoke.statusCode, 404);
  });

  it('Bookings, Dashboard & NestAI: atomic booking prevents double booking', async () => {
    const bookRes = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${repToken}` },
      payload: {
        lead_id: LEAD_1_ID,
        unit_id: UNIT_1_ID,
        booking_amount: 500000,
      },
    });
    assert.equal(bookRes.statusCode, 201);

    const doubleBook = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        lead_id: LEAD_1_ID,
        unit_id: UNIT_1_ID,
        booking_amount: 500000,
      },
    });
    assert.equal(doubleBook.statusCode, 409);

    const dashRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/summary',
      headers: { authorization: `Bearer ${directorToken}` },
    });
    assert.equal(dashRes.statusCode, 200);
    assert.equal(dashRes.json().bookedUnits, 1);

    const aiRes = await app.inject({
      method: 'POST',
      url: '/api/v1/nestai',
      headers: { authorization: `Bearer ${repToken}` },
      payload: { action: 'briefing', language: 'English' },
    });
    assert.equal(aiRes.statusCode, 200);
    assert.ok(aiRes.json().reply);
  });

  it('Visits: schedule, conflict detection, and cancellation with revision', async () => {
    const tomorrow = new Date(Date.now() + 86400000).toISOString();
    const visitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/visits',
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        lead_id: LEAD_1_ID,
        unit_id: UNIT_2_ID,
        starts: tomorrow,
        minutes: 60,
        location: 'Clifton Tower A Lobby',
      },
    });
    assert.equal(visitRes.statusCode, 201);
    const visit = visitRes.json().visit;

    const conflictRes = await app.inject({
      method: 'POST',
      url: '/api/v1/visits',
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        lead_id: LEAD_1_ID,
        unit_id: UNIT_2_ID,
        starts: tomorrow,
        minutes: 60,
        location: 'Clifton Tower A Lobby',
      },
    });
    assert.equal(conflictRes.statusCode, 409);

    const cancelRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/visits/${visit.id}`,
      headers: { authorization: `Bearer ${directorToken}` },
      payload: {
        expected_revision: visit.revision,
        status: 'Cancelled',
        outcome: 'Client rescheduled for next week.',
      },
    });
    assert.equal(cancelRes.statusCode, 200);
    assert.equal(cancelRes.json().visit.status, 'Cancelled');
  });

  it('Payments: director plans installments, records receipt, blocks duplicate ref & overpayment', async () => {
    const accountsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/payments/accounts',
      headers: { authorization: `Bearer ${directorToken}` },
    });
    assert.equal(accountsRes.statusCode, 200);
    const bookingId = accountsRes.json().accounts[0].id;

    const planRes = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/accounts/${bookingId}/plan`,
      headers: { authorization: `Bearer ${directorToken}` },
      payload: { months: 4, first_due: '2027-01-01', credit_token: true },
    });
    assert.equal(planRes.statusCode, 201);
    const firstInstallment = planRes.json().installments[0];

    const receiptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/accounts/${bookingId}/receipts`,
      headers: { authorization: `Bearer ${directorToken}` },
      payload: { seq: 1, amount: 100000, reference: 'REC-001' },
    });
    assert.equal(receiptRes.statusCode, 201);

    const dupRefRes = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/accounts/${bookingId}/receipts`,
      headers: { authorization: `Bearer ${directorToken}` },
      payload: { seq: 1, amount: 100000, reference: 'rec-001' },
    });
    assert.equal(dupRefRes.statusCode, 409);

    const overpayRes = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/accounts/${bookingId}/receipts`,
      headers: { authorization: `Bearer ${directorToken}` },
      payload: { seq: 1, amount: firstInstallment.amount + 1000, reference: 'REC-002' },
    });
    assert.equal(overpayRes.statusCode, 400);
  });
});
