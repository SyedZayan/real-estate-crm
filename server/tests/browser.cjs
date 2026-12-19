// Build Next with NEXT_PUBLIC_API_URL=http://127.0.0.1:4117/api/v1 before running.
const { chromium } = require('playwright-core');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
module.exports = async (app, user) => {
  const host = 'http://127.0.0.1:3198';
  await app.listen({ host: '127.0.0.1', port: 4117 });
  const server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3198'],
    { cwd: require('node:path').resolve(__dirname, '../..'), stdio: 'inherit' },
  );
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
    page.setDefaultTimeout(11000);
    const errors = [];
    await page.route('**/*', (r) =>
      new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
    );
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.url().includes(':4117/') && r.status() >= 400)
        errors.push(new URL(r.url()).pathname + ' ' + r.status());
    });
    await new Promise((r) => setTimeout(r, 2500));
    await page.goto(host + '/login');
    await page.locator('input[type=email]:visible').first().fill(user.email);
    await page.locator('input[type=password]:visible').first().fill(user.password);
    await page.locator('button[type=submit]:visible').first().click();
    await page.waitForURL(host + '/');
    await page.waitForTimeout(1300);
    for (const [path, resource] of [
      ['leads', 'leads'],
      ['properties', 'projects'],
      ['visits', 'visit_calendar'],
      ['payments', 'payment_accounts'],
      ['team', 'team_members'],
      ['bookings', 'bookings'],
      ['follow-ups', 'follow_up_queue'],
    ]) {
      const pending = page.waitForResponse((r) => r.url().endsWith('/crm/' + resource));
      await page.goto(host + '/' + path);
      await pending;
      await page.waitForTimeout(600);
      if (path === 'payments') {
        await page.getByRole('button', { name: 'View installments' }).first().click();
        await page
          .getByText(/TEST-1/)
          .first()
          .waitFor();
      }
      console.log(path, 'rendered', errors);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
    await app.close();
  }
};
