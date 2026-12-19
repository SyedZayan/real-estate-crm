// Run against a production build with playwright-core on NODE_PATH.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
require('@next/env').loadEnvConfig(process.cwd());
const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const origin = 'http://127.0.0.1:3198';
const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3198'],
  { stdio: 'inherit' },
);
(async () => {
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 850 } });
    const member = {
      id: 'a',
      full_name: 'Director',
      email: 'director@example.test',
      role: 'admin',
      projects: ['p'],
      verified: true,
    };
    const responses = {
      user: { id: 'a' },
      profiles: member,
      team_members: [member],
      map_project_access: [{ project_id: 'p' }],
      team_director: true,
      leads: [{ id: 'l', first_name: 'Jane', last_name: 'Lee' }],
      units: [{ id: 'u', unit_number: 'A-10' }],
      payment_accounts: [
        {
          id: 'b',
          person: 'Jane Lee',
          listing: 'A-10',
          reserved_price: 5000,
          currency: 'PKR',
          booking_amount: 200,
          planned: 0,
          booking_date: new Date().toISOString(),
        },
      ],
      installments: [{ seq: 1, due: '2026-01-01', amount: 400, token_credit: 200, receipts: [] }],
    };
    const writes = {};
    await context.route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (url.origin === origin) return r.continue();
      if (url.hostname !== db.hostname) return r.abort();
      const path = url.pathname.split('/').pop();
      if (['save_visit', 'record_payment', 'plan_payments'].includes(path))
        writes[path] = r.request().postDataJSON();
      return r.fulfill({ json: responses[path] ?? [] });
    });
    await context.addCookies([
      {
        url: origin,
        name: 'sb-' + db.hostname.split('.')[0] + '-auth-token',
        value:
          'base64-' +
          Buffer.from(
            JSON.stringify({
              user: { id: 'a' },
              access_token: 'test',
              refresh_token: 'test',
              expires_at: 2000000000,
            }),
          ).toString('base64url'),
      },
    ]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const click = (name) => page.getByRole('button', { name, exact: true }).last().click();
    const fit = async () =>
      assert.equal(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('[role=dialog]')].every(
              (d) => d.scrollWidth <= d.clientWidth + 1,
            ),
        ),
        true,
      );
    await new Promise((r) => setTimeout(r, 3200));
    await page.goto(origin + '/visits');
    await click('Schedule visit');
    await page.getByLabel('Lead', { exact: true }).selectOption('l');
    await page.getByLabel('Available property', { exact: true }).selectOption('u');
    await page.getByLabel('Meeting point').fill('Lobby');
    await fit();
    await click('Schedule visit');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(writes.save_visit.property_id, 'u');
    await page.goto(origin + '/payments');
    await click('Create plan');
    await fit();
    await page.getByRole('checkbox').first().check();
    await page.getByRole('checkbox').last().check();
    responses.payment_accounts[0].planned = 1;
    await click('Create plan');
    await click('View installments');
    assert.equal(writes.plan_payments.credit_token, true);
    await click('Record payment');
    await page.getByLabel('Unique receipt reference').fill('Test-01');
    await page.getByRole('checkbox').check();
    await fit();
    await click('Confirm receipt');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert.equal(writes.record_payment.receipt, 'Test-01');
    console.log('Passed mobile visit scheduling, installment creation and receipt recording.');
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
