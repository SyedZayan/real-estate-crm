// Route local API calls to the isolated test database. Block external providers.
const { chromium } = require('playwright-core');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
module.exports = async (app, user, leadId, director, delivered, ownerTest) => {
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
    await page.route('**/*', async (r) => {
      const url = new URL(r.request().url());
      if (['localhost', '127.0.0.1'].includes(url.hostname) && ['4000', '4117'].includes(url.port))
        return r.continue({ url: 'http://127.0.0.1:4117' + url.pathname + url.search });
      return url.origin === host ? r.continue() : r.abort();
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.url().includes('/api/v1/') && r.status() >= 400)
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
      ['documents', 'document_index'],
      ['reports', 'analytics'],
      ['follow-ups', 'follow_up_queue'],
    ]) {
      const pending = page.waitForResponse((r) => r.url().endsWith('/crm/' + resource));
      await page.goto(host + '/' + path);
      await pending;
      await page.waitForTimeout(600);
      if (path === 'leads') {
        const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
        await click('Add Lead');
        await page.locator('#lead-Assigned-to').getByText('Auto-assign to sales team').waitFor();
        await page.locator('#lead-Assigned-to').click();
        await page.getByRole('option', { name: 'Auto-assign to sales team' }).waitFor();
        assert.equal(await page.getByRole('option', { name: /· Sales rep$/ }).count(), 2);
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        console.log('Passed automatic assignment with two eligible reps');
        await click('Lead tools');
        const modal = page.getByRole('dialog');
        await modal.getByText('Select page (3)').waitFor();
        await click('Inactive');
        await modal.getByText('Select page (1)').waitFor();
        await click('Sources');
        await modal
          .getByText(/% booked/)
          .first()
          .waitFor();
        await click('Import CSV');
        await modal.locator('input[type=file]').setInputFiles({
          name: 'test.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(
            'first_name,last_name,phone,email,locality\nAsha,Ali,03009990123,asha@example.test,"Clifton, Karachi"',
          ),
        });
        await click('Import 1 lead');
        await modal.getByRole('checkbox', { name: 'Select Asha Ali' }).check();
        await modal.getByLabel('Bulk action').selectOption('Interested');
        await click('Apply to 1');
        await modal
          .getByText(/Interested/)
          .first()
          .waitFor();
        await modal.getByText('Asha Ali').click();
        await click('Email');
        const email = new URL(
          await modal.getByRole('link', { name: 'Open Gmail' }).getAttribute('href'),
        );
        assert.equal(email.searchParams.get('to'), 'asha@example.test');
        await click('Log reply');
        await modal.locator('textarea').fill('Please send listings.');
        await click('Save reply');
        await modal.waitFor({ state: 'hidden' });
        await click('Activity history');
        await page.getByText('Please send listings.').waitFor();
        await click('WhatsApp');
        assert.match(
          await modal.getByRole('link', { name: 'Open WhatsApp' }).getAttribute('href'),
          /^https:\/\/wa.me\/923009990123/,
        );
        assert.ok(await modal.evaluate((el) => el.clientWidth === el.scrollWidth));
        await page.keyboard.press('Escape');
      }
      if (path === 'team') {
        const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
        await click('Permissions');
        await click('Read only');
        assert.equal(await page.getByLabel('Reserve units').isChecked(), false);
        await click('Save permissions');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        await click('Permissions');
        await page.getByText('Change history').waitFor();
        assert.equal(await page.getByLabel('Reserve units').isChecked(), false);
        await click('Sales rep');
        await click('Save permissions');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
      }
      if (path === 'documents') {
        const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
        const modal = page.getByRole('dialog');
        await click('Upload document');
        await modal.getByLabel('Document title').fill('Review sample');
        await modal
          .getByLabel('Linked record')
          .locator('option')
          .nth(1)
          .waitFor({ state: 'attached' });
        await modal.getByLabel('Linked record').selectOption({ index: 1 });
        await modal
          .locator('input[type=file]')
          .setInputFiles(require('node:path').join(__dirname, '../../public/karachi-demo.webp'));
        assert.ok(await modal.evaluate((el) => el.clientWidth === el.scrollWidth));
        await click('Upload for review');
        await modal.waitFor({ state: 'hidden' });
        await page.getByText('Review sample', { exact: true }).first().click();
        await click('Preview');
        await modal.getByRole('img').waitFor();
        const download = page.waitForEvent('download');
        await click('Download');
        assert.ok((await download).suggestedFilename().endsWith('.webp'));
        await click('Verify');
        await click('Confirm verification');
        await modal.waitFor({ state: 'hidden' });
        await click('Verified');
        await page.getByText('Review sample').first().waitFor();
        await click('Expired');
        await page.getByText('Test Ownership').first().waitFor();
      }
      if (path === 'reports') {
        const slider = page.getByRole('slider');
        await slider.waitFor();
        await slider.press('Home');
        assert.equal(await slider.getAttribute('aria-valuenow'), '0');
        await page.getByRole('button', { name: /Net collections/ }).click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.getByLabel('Report period').selectOption('7');
        await page.getByText(/Daily .*Select a metric/).waitFor();
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export CSV' }).click();
        const file = await download;
        assert.ok(
          require('node:fs')
            .readFileSync(await file.path(), 'utf8')
            .includes('Net collections'),
        );
        await page.getByLabel('Report period').selectOption('custom');
        await page.getByLabel('Start date').fill('2020-01-01');
        await page.getByText(/Choose a date range/).waitFor();
      }
      if (path === 'payments') {
        await page.getByRole('button', { name: 'View installments' }).first().click();
        await page
          .getByText(/TEST-1/)
          .first()
          .waitFor();
        const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
        const modal = page.getByRole('dialog');
        assert.ok(await modal.evaluate((el) => el.clientWidth === el.scrollWidth));
        for (const name of ['Statement PDF', 'Invoice PDF', 'Receipt PDF']) {
          const pending = page.waitForEvent('download');
          await click(name);
          const file = await pending;
          const bytes = require('node:fs').readFileSync(await file.path());
          assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
          assert.ok(bytes.length > 5000);
          if (process.env.FINANCE_PDF_DIR)
            await file.saveAs(
              require('node:path').join(process.env.FINANCE_PDF_DIR, name.split(' ')[0] + '.pdf'),
            );
        }
        await page.keyboard.press('Escape');
        await click('Forecast');
        await page.getByText(/4,000.00 outstanding/).waitFor();
        await click('Sales & targets');
        await page.getByText('Sales leaderboard').waitFor();
        await page
          .getByText(/125.00 paid/)
          .first()
          .waitFor();
        await page.getByLabel('Sales target (PKR)').fill('12345');
        await click('Save target');
        await page
          .getByText(/of 12,345/)
          .first()
          .waitFor();
        await click('Accounts');
        await click('View account');
        await click('Create plan');
        await modal.getByLabel('Monthly installments').fill('2');
        await modal.getByLabel('First due date').fill('2027-01-31');
        await click('Customize dates & amounts');
        assert.equal(await modal.getByLabel('Due date 2').inputValue(), '2027-02-28');
        await modal.getByLabel('Amount 1').fill('500');
        await modal.getByLabel('Amount 2').fill('1500');
        await modal.getByRole('checkbox').first().check();
        await modal.getByRole('checkbox').last().check();
        assert.ok(await modal.evaluate((el) => el.clientWidth === el.scrollWidth));
        await click('Create plan');
        await modal.waitFor({ state: 'hidden' });
        const extra = page
          .locator('section')
          .filter({ hasText: '102 ·' })
          .getByRole('button', { name: 'View installments' });
        await extra.click();
        await click('Record payment');
        await modal.locator('input[name=amount]').fill('300');
        await modal.getByLabel('Unique transaction reference').fill('UI-1');
        await modal.getByRole('checkbox').check();
        await click('Confirm receipt');
        await modal.waitFor({ state: 'hidden' });
        await extra.click();
        await modal.getByText(/UI-1/).first().waitFor();
        await click('Set commission');
        await modal.locator('input[type=number]').fill('1.5');
        await modal.getByRole('checkbox').check();
        await click('Confirm · Set commission');
        await modal.waitFor({ state: 'hidden' });
        await extra.click();
        await click('Approve commission');
        await modal.getByRole('checkbox').check();
        await click('Confirm · Approve commission');
        await modal.waitFor({ state: 'hidden' });
        await click('Cancellations');
        await click('View cancellation');
        await modal
          .getByText(/Cancel-1/)
          .first()
          .waitFor();
        await page.keyboard.press('Escape');
      }
      console.log(path, 'rendered', errors);
    }
    await page.goto(host + '/leads/' + leadId);
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
    await click('Customer portal');
    await page.getByRole('dialog').getByRole('checkbox').first().check();
    await click('Create portal link');
    const link = await page.getByLabel('Single-use link').inputValue();
    assert.ok(link.startsWith(host + '/portal#invite='));
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.goto(link);
    await click('Open my portal');
    await page.getByText('My bookings', { exact: true }).waitFor();
    assert.equal(page.url(), host + '/portal');
    assert.equal(await page.getByText('NestAI').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page
      .getByRole('article')
      .filter({ hasText: '101' })
      .first()
      .getByRole('button', { name: 'View payments' })
      .click();
    const statement = page.waitForEvent('download');
    await click('Statement PDF');
    assert.ok((await statement).suggestedFilename().endsWith('.pdf'));
    const agreement = page.waitForEvent('download');
    await page.getByRole('button', { name: /Test Agreement/ }).click();
    assert.ok((await agreement).suggestedFilename().endsWith('.webp'));
    await page.reload();
    await page.getByText('My bookings', { exact: true }).waitFor();
    await click('Sign out');
    await page.getByText(/Open the personal invitation/).waitFor();
    console.log(
      'Passed role presets, mobile customer activation, statement, agreement and sign-out',
    );
    await page.goto(host + '/login?w=city-hq');
    await page.getByText('Signing in to city-hq').waitFor();
    await page.locator('input[type=email]:visible').first().fill(director.email);
    await page.locator('input[type=password]:visible').first().fill(director.password);
    await page.locator('button[type=submit]:visible').first().click();
    await page.waitForURL(host + '/');
    await page.goto(host + '/team');
    await page.getByText('New Homes · Central').waitFor();
    await click('Add branch');
    await page.getByText('Director email').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click('Cancel');
    await page.goto(host + '/company');
    await page.getByText('Company usage').waitFor();
    await click('Branding');
    await page.getByText('Business identity').waitFor();
    await click('Save profile');
    await page.getByText('Set up your workspace').waitFor();
    await click('Billing');
    await page.getByText('Invoices & payments').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto(host + '/profile');
    await click('Manage security');
    await page.getByText('Set up authenticator').waitFor();
    await page.goto(host + '/team');
    await click('Sign out and switch');
    await page.getByText('Signing in to coast').waitFor();
    await page.getByText('Register a company').click();
    for (const [field, value] of Object.entries({
      email: director.email,
      director: director.director,
      password: director.password,
      company: 'Test Agency',
    })) {
      await page.locator('input[name="' + field + '"]').fill(value);
    }
    await click('Send code');
    await page.getByText('Check your email', { exact: true }).waitFor();
    await page.locator('input[name=verification]').fill(delivered());
    await click('Create company');
    await page.getByText('Your company is ready').waitFor({ timeout: 30000 });
    await page.getByText(host + '/login?w=test-agency').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByText('Sign in to your company').click();
    await page.getByText('Signing in to test-agency').waitFor();
    await click('Request access');
    await page.locator('#signup-name').fill('Office Member');
    await page.locator('#signup-email').fill('office-member@example.test');
    for (const selector of ['#signup-password', '#signup-confirm-password'])
      await page.locator(selector).fill(director.password);
    await click('Send code');
    await page.locator('input[name=verification]').waitFor();
    await page.locator('input[name=verification]').fill(delivered());
    await click('Verify and request access');
    await page.getByText(/Your request is with your director/).waitFor();
    await click('Forgot password?');
    await page.getByLabel('Work email', { exact: true }).fill(director.email);
    await click('Send code');
    await page.locator('input[name=verification]').waitFor();
    await page.locator('input[name=verification]').fill(delivered());
    await page.locator('#newPassword').fill(director.password);
    await click('Save password');
    await page.getByText(/Password saved/).waitFor();
    console.log('Passed team access request and password reset on mobile.');
    await page.getByText('Change office').click();
    await page.locator('#workspace').fill(host + '/login?w=coast');
    await click('Switch office');
    await page.getByText('Signing in to coast').waitFor();
    await page.goto(host + '/login?w=test-agency');
    await page.locator('#signin-email').fill(director.email);
    await page.locator('#signin-password').fill(director.password);
    await click('Sign in');
    await page.waitForURL(host + '/');
    await page.getByRole('region', { name: 'Get started' }).waitFor();
    await page.getByText('Add a property', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log('Passed new director dashboard on mobile');
    await click('Add Lead');
    await page.locator('#lead-Assigned-to').click();
    assert.deepEqual(await page.getByRole('option').allTextContents(), ['You · Director', 'Unassigned']);
    await page.keyboard.press('Escape');
    for (const [k, v] of Object.entries({ first: 'First', last: 'Buyer', phone: '03001234121' }))
      await page.locator('#lead-' + k).fill(v);
    await click('Create lead');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    console.log('Passed director lead creation before any active reps');
    await page.goto(host + '/team');
    await page.getByText(/Invite your team now/).waitFor();
    await page.getByRole('link', { name: 'add a property', exact: true }).click();
    await click('Add Property');
    const form = page.getByRole('dialog');
    await form.locator('#propertyName').fill('First project');
    await form.locator('#propertyCity').fill('Karachi');
    await form.locator('#propertyLocation').fill('Clifton');
    await form.getByRole('button', { name: 'Add Property', exact: true }).click();
    await form.waitFor({ state: 'hidden' });
    await click('Add Unit');
    for (const [id, value] of Object.entries({
      unitNumber: 'FIRST-101',
      unitFloor: '1',
      unitArea: '800',
      unitPrice: '5000000',
    }))
      await form.locator('#' + id).fill(value);
    await form.getByRole('button', { name: 'Add Unit', exact: true }).click();
    await form.waitFor({ state: 'hidden' });
    await page
      .getByText(/FIRST-101/)
      .first()
      .waitFor();
    await page.reload();
    await page
      .getByText(/FIRST-101/)
      .first()
      .waitFor();
    console.log('Passed first property, unit and reload in new office');
    await page.goto(host + '/team');
    await click('Invite member');
    await form.getByLabel('Full name').fill('Invited Agent');
    const agentEmail = 'assigned-agent@example.test';
    await form.locator('input[type=email]').fill(agentEmail);
    await click('Generate link');
    const inviteLink = await form.locator('#registration-link').inputValue();
    assert.ok(inviteLink.startsWith(host + '/login?w=test-agency#activate='));
    await click('Done');
    const agent = await browser.newPage({ viewport: { width: 390, height: 850 } });
    agent.setDefaultTimeout(10000);
    agent.on('pageerror', (e) => errors.push(e.message));
    await agent.route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (['localhost', '127.0.0.1'].includes(url.hostname) && ['4000', '4117'].includes(url.port))
        return r.continue({ url: 'http://127.0.0.1:4117' + url.pathname + url.search });
      return url.origin === host ? r.continue() : r.abort();
    });
    const agentClick = (name) => agent.getByRole('button', { name, exact: true }).first().click();
    const agentPass = crypto.randomUUID();
    await agent.goto(inviteLink);
    await agent.locator('[name=password]').fill(agentPass);
    await agent.locator('[name=confirm]').fill(agentPass);
    await agentClick('Save and request approval');
    await agent.getByText(/Your request is with your director/).waitFor();
    const agentRow = page.getByRole('article').filter({ hasText: agentEmail });
    await agentRow.getByRole('button', { name: 'Review' }).click({ timeout: 22000 });
    await form.getByRole('checkbox').first().check({timeout: 24000});
    await click('Approve representative');
    await agentRow.getByRole('button', { name: 'Listings' }).click();
    await form.getByRole('checkbox').first().check();
    await click('Review changes');
    await click('Confirm assignments');
    await form.waitFor({ state: 'hidden' });
    await agent.locator('#signin-email').fill(agentEmail);
    await agent.locator('#signin-password').fill(agentPass);
    await agentClick('Sign in');
    await agent.waitForURL(host + '/');
    await agentClick('Add Lead');
    for (const [k, v] of Object.entries({ first: 'Mobile', last: 'Buyer', phone: '03001111222' }))
      await agent.locator('#lead-' + k).fill(v);
    await agentClick('Create lead');
    await agent.getByRole('dialog').waitFor({ state: 'hidden' });
    await agent.goto(host + '/properties');
    await agent
      .getByText(/FIRST-101/)
      .first()
      .waitFor();
    assert.equal(await agent.getByRole('button', { name: 'Add Property' }).count(), 0);
    const bookButton = agent.getByRole('button', { name: 'Book', exact: true }).first();
    const started = await agent.evaluate(() => performance.timeOrigin);
    for (const preset of ['Read only', 'Sales rep']) {
      await agentRow.getByRole('button', { name: 'Permissions' }).click();
      await click(preset);
      await click('Save permissions');
      await form.waitFor({ state: 'hidden' });
      await agent.waitForFunction(
        (blocked) =>
          [...document.querySelectorAll('button')].some(
            (b) => b.textContent.trim() === 'Book' && b.disabled === blocked,
          ),
        preset === 'Read only',
        { timeout: 24000 },
      );
      assert.equal(await bookButton.isDisabled(), preset === 'Read only');
      assert.equal(await agent.evaluate(() => performance.timeOrigin), started);
    }
    console.log('Passed runtime permission revocation and restoration without navigation');
    await page.goto(host + '/bookings');
    await page.getByText('Confirmed bookings', { exact: true }).waitFor();
    await agentClick('Book');
    await agent.getByLabel('Customer or lead').click();
    await agent.getByRole('option', { name: /Mobile Buyer/ }).click();
    await agent.locator('#tokenAmount').fill('10000');
    await agentClick('Confirm & Reserve Unit');
    await agent.getByRole('dialog').waitFor({ state: 'hidden' });
    await page
      .getByText(/Mobile Buyer/)
      .first()
      .waitFor({ timeout: 24000 });
    const summary = (title) => page.locator('[data-slot="card"]').filter({ hasText: title });
    await summary('Confirmed bookings').getByText('1', { exact: true }).waitFor();
    await summary('Reserved property value')
      .getByText(/^[A-Z]{3} 5,000,000$/)
      .waitFor();
    await summary('Recorded tokens')
      .getByText(/^[A-Z]{3} 10,000$/)
      .waitFor();
    await page.goto(host + '/');
    await click('Add Lead');
    await page.locator('#lead-Assigned-to').click();
    await page.getByRole('option', {name: 'Invited Agent · Sales rep'}).waitFor();
    assert.deepEqual(await page.getByRole('option').allTextContents(),
      ['You · Director', 'Invited Agent · Sales rep', 'Unassigned']);
    await page.locator('#lead-Assigned-to').getByText('Invited Agent · Sales rep', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    console.log('Passed lead owner dropdown with one director and one local representative');
    await agent.close();
    console.log(
      'Passed two-browser invite, approval, listing assignment, rep login, lead, booking and director confirmation',
    );
    await page.goto(host + '/platform');
    await page.getByText('Owner sign-in').waitFor();
    for (const [k, v] of Object.entries(ownerTest()))
      await page.locator('input[name=' + k + ']').fill(v);
    await click('Open console');
    await page
      .getByText('Company growth')
      .waitFor()
      .catch(async (err) => {
        console.error(
          'Console errors',
          errors,
          await page
            .locator('main')
            .innerText()
            .then((t) => t.slice(0, 220)),
        );
        throw err;
      });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByText('Platform checks').waitFor();
    await page.getByLabel('Growth period').selectOption('12');
    await click('Companies');
    await page.getByLabel('Filter companies by status').selectOption('trial');
    await page.getByLabel('Search companies').fill('test-agency');
    await page.getByRole('heading', { name: 'Test Agency' }).waitFor();
    await page.getByLabel('Invoice plan').selectOption('Starter');
    assert.equal(await page.getByLabel('Amount (PKR)').inputValue(), '4999');
    await page.getByRole('button', { name: /suspend company/i }).click();
    await page.getByRole('dialog').getByText('Cancel').click();
    await click('Billing');
    await page.getByLabel('Filter invoices by company').selectOption('test-agency');
    await page.getByText('No invoices yet.').waitFor();
    await click('Plans');
    await page.getByText('Offices', { exact: true }).first().waitFor();
    await click('Activity');
    await page
      .getByText(/Console sign-in/)
      .first()
      .waitFor();
    await click('Sign out');
    await page.getByText('Owner sign-in').waitFor();
    console.log('Passed registration form and mobile platform console');
    console.log('Passed mobile company sign-in, directory and branch switching.');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
    await app.close();
  }
};
