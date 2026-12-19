import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { buildApp } from '../src/app.js';

describe('Health & Auth API (v1)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  before(async () => {
    app = await buildApp();
  });

  after(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns ok in memory mode', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.mode, 'memory');
  });

  it('POST /api/v1/auth/login -> GET /api/v1/auth/me -> PATCH /api/v1/auth/profile', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'director@nestcrm.local', password: 'Director123!' },
    });
    assert.equal(loginRes.statusCode, 200);
    const { token, user } = loginRes.json();
    assert.ok(token);
    assert.equal(user.role, 'admin');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.statusCode, 200);
    assert.equal(meRes.json().user.email, 'director@nestcrm.local');

    const updateRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/profile',
      headers: { authorization: `Bearer ${token}` },
      payload: { full_name: 'Tariq Mahmood (Director)' },
    });
    assert.equal(updateRes.statusCode, 200);
    assert.equal(updateRes.json().user.full_name, 'Tariq Mahmood (Director)');
  });

  it('POST /api/v1/auth/signup creates pending user who cannot log in yet', async () => {
    const signupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: {
        email: 'newrep@nestcrm.local',
        password: 'NewRepPassword123',
        full_name: 'Bilal Ahmed',
      },
    });
    assert.equal(signupRes.statusCode, 201);
    assert.equal(signupRes.json().user.role, 'pending');

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'newrep@nestcrm.local', password: 'NewRepPassword123' },
    });
    assert.equal(loginRes.statusCode, 403);
  });

  it('rejects unauthenticated /api/v1/auth/me requests', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    assert.equal(res.statusCode, 401);
  });
});
