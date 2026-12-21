// Disposable production-mode smoke test. No real mail or existing database.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const origin = 'https://localhost:4443';
const real = process.env.NEST_TEST_DATABASE;
if (real) {
  const u = new URL(real);
  assert.equal(u.hostname, '127.0.0.1');
  assert.equal(u.pathname, '/nestcrm_qa');
  assert.equal(u.username, 'nest_test');
}
Object.assign(process.env, {
  NODE_ENV: 'production',
  DATA_MODE: 'postgres',
  DATABASE_URL: real || `postgresql://test:${randomBytes(24).toString('hex')}@127.0.0.1/nestcrm_qa`,
  DATABASE_SSL: 'false',
  CORS_ORIGIN: origin,
  USE_PREPARED_OFFICES: '1',
  PUBLIC_REGISTRATION: '0',
  MAIL_FROM: 'test@example.test',
  RESEND_API_KEY: 'stub',
  JWT_SECRET: randomBytes(48).toString('hex'),
});
delete process.env.PROVISION_DATABASE_URL;
delete process.env.DIRECTOR_PASSWORD;
delete process.env.BACKUP_KEY;
(async () => {
  const { install } = await import('../dist/schema.js');
  const { createPgPool } = await import('../dist/shared/pg.js');
  const { validateRuntime, verifyDirectory } = await import('../dist/production.js');
  const { hashPassword } = await import('../dist/modules/auth/auth.memory.js');
  const { buildApp } = await import('../dist/app.js');
  const { env } = await import('../dist/config/env.js');
  env.CORS_ORIGIN = 'http://unsafe.example.test';
  assert.throws(validateRuntime);
  env.CORS_ORIGIN = origin;
  process.env.USE_PREPARED_OFFICES = '0';
  assert.throws(validateRuntime);
  process.env.USE_PREPARED_OFFICES = '1';
  validateRuntime();
  let pool;
  if (real) pool = createPgPool();
  else {
    const { PGlite } = require('@electric-sql/pglite');
    const db = new PGlite();
    const query = async (q, p) => (p ? db.query(q, p) : (await db.exec(q)).at(-1));
    pool = { query, connect: async () => ({ query, release() {} }), end: () => db.close() };
  }
  await install(pool);
  if (real) await verifyDirectory(pool);
  const email = 'smoke@example.test',
    password = randomBytes(30).toString('hex'),
    id = crypto.randomUUID();
  await pool.query(
    'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,$2,$3,now())',
    [id, email, { full_name: 'Test Director' }],
  );
  await pool.query("update profiles set role='admin' where id=$1", [id]);
  await pool.query('insert into node_auth_credentials(user_id,password_hash) values($1,$2)', [
    id,
    hashPassword(password),
  ]);
  let code;
  const app = await buildApp(pool, undefined, async (addr, purpose, value) => {
    assert.equal(addr, email);
    assert.equal(purpose, 'sign-in');
    code = value;
  });
  try {
    const call = (path, body, headers = {}) =>
      app.inject({
        method: body ? 'POST' : 'GET',
        url: '/api/v1/' + path,
        headers: { origin, ...headers },
        payload: body,
      });
    assert.equal((await app.inject({ method: 'GET', url: '/docs' })).statusCode, 404);
    assert.equal((await call('health')).statusCode, 200);
    assert.equal(
      (await call('auth/login', { email, password }, { origin: 'https://other.example.test' }))
        .statusCode,
      403,
    );
    assert.equal((await call('registration')).json().open,false);
    assert.equal((await call('companies', {})).statusCode, 403);
    assert.equal((await call('auth/login', { email, password })).json().code, 'MFA_EMAIL');
    const login = await call('auth/login', { email, password, factor: code });
    assert.equal(login.statusCode, 200);
    const cookie = login.headers['set-cookie'];
    assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
    const headers = { cookie: cookie.split(';')[0], authorization: 'Bearer ' + login.json().token };
    assert.equal(login.json().token.length, 43);
    assert.equal(
      (await call('auth/me', null, { authorization: headers.authorization })).statusCode,
      401,
    );
    assert.equal((await call('auth/me', null, { cookie: headers.cookie })).statusCode, 401);
    assert.equal((await call('auth/me', null, headers)).statusCode, 200);
    assert.equal((await call('auth/login', { email, password, factor: code })).statusCode, 400);
    assert.equal((await call('platform', null, headers)).statusCode, 401);
    if (real) {
      const samples = [];
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          for (let n = 0; n < 20; n++) {
            const t = performance.now();
            const r = await call('crm/projects', {}, headers);
            assert.equal(r.statusCode, 200);
            samples.push(performance.now() - t);
          }
        }),
      );
      samples.sort((a, b) => a - b);
      console.log(
        'API projects 120 calls / 6 concurrent, p50 and p95 ms',
        samples[60].toFixed(1),
        samples[113].toFixed(1),
      );
    }
    const logout = await call('auth/logout', {}, headers);
    assert.match(logout.headers['set-cookie'], /Max-Age=0/);
    assert.equal((await call('auth/me', null, headers)).statusCode, 401);
    console.log(
      'Passed production checks, origin, directory, MFA, cookie binding, session revocation and closed registration',
    );
    if (process.env.NEST_HTTPS_TEST) {
      await app.listen({ host: '127.0.0.1', port: 4118 });
      const { chromium } = require('playwright-core');
      const browser = await chromium.launch({ channel: 'chrome', headless: true });
      try {
        const page = await browser.newPage({
          ignoreHTTPSErrors: true,
          viewport: { width: 390, height: 850 },
        });
        page.setDefaultTimeout(15000);
        await page.route('**/*', (r) =>
          new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
        );
        const res = await page.goto(origin + '/login');
        assert.equal(res.status(), 200);
        assert.ok(res.headers()['strict-transport-security']);
        assert.ok(res.headers()['content-security-policy']);
        await page.locator('#signin-email').fill(email);
        await page.locator('#signin-password').fill(password);
        const submit = () => page.locator('button[type=submit]:visible').first().click();
        await submit();
        await page.locator('input[name=factor]').waitFor();
        await page.locator('input[name=factor]').fill(code);
        await submit();
        await page.waitForURL(origin + '/');
        await page.goto(origin + '/company');
        await page.getByText('Company usage').waitFor();
        const saved = (await page.context().cookies()).find(
          (c) => c.name === '__Host-nest-staff-main',
        );
        assert.ok(saved?.secure && saved.httpOnly && saved.sameSite === 'Strict');
        assert.equal(await page.evaluate(() => document.cookie.includes('__Host-nest')), false);
        await page.reload();
        await page.getByText('Company usage').waitFor();
        console.log(
          'Passed real HTTPS reverse proxy, mobile login, MFA, protected dashboard and session reload',
        );
      } finally {
        await browser.close();
      }
    }
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 500));
  process.exitCode = 1;
});
