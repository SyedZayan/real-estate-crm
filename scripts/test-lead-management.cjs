// Run after npm run build with Chrome and playwright-core on NODE_PATH.
// Browser requests outside the local portal are intercepted. No live uploads.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
require('@next/env').loadEnvConfig(process.cwd());
const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const origin = 'http://127.0.0.1:3187';
const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3187'],
  { stdio: 'inherit' },
);
(async () => {
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 850 } });
    let history = 0,
      queries = 0;
    const lead = {
      id: 'test',
      first_name: 'Jane',
      last_name: 'Lee',
      phone: '03001234567',
      email: 'jane@example.test',
      priority: 'Warm',
      stage: 'New',
      source: 'Referral',
      assigned_to: 'a',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      budget_min: 0,
      budget_max: 0,
    };
    const project = { id: 'p' };
    const member = {
      id: 'a',
      full_name: 'Test Director',
      email: 'director@example.test',
      role: 'admin',
      projects: ['p'],
      verified: true,
    };
    await context.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.origin === origin) return r.continue();
      if (u.hostname === db.hostname) {
        const path = u.pathname.split('/').pop(),
          req = r.request();
        if(path==='inbox')return r.fulfill({json:[{notice:'task-x',person:'Test Lead',title:'Call due',at_time:lead.created_at,unread:true,lead_id:lead.id}]});
        if(path==='match_properties'){
          assert(!u.searchParams.get('select').includes('images'));
          return r.fulfill({json:[{unit_id:'unit',unit_number:'A-401',project:'Garden Heights',neighborhood:'Clifton',city:'Karachi',price:125000,currency:'USD',purpose:'Sale',area_sqft:1500,type:'Studio'}]});
        }
        if (path === 'leads') {
          if (req.method() === 'PATCH') {
            Object.assign(lead, req.postDataJSON());
            return r.fulfill({ json: [lead] });
          }
          if (req.headers().accept?.includes('object')) return r.fulfill({ json: lead });
          if (u.searchParams.has('id')) return r.fulfill({ json: [lead] });
          queries++;
          assert.equal(u.searchParams.get('limit'), '61');
          return r.fulfill({ json: [lead] });
        }
        if (path === 'lead_notes') {
          const offset = Number(u.searchParams.get('offset') ?? 0);
          assert.equal(u.searchParams.get('limit'), '21');
          return r.fulfill({
            json: Array.from({ length: 21 - offset }, (_, i) => ({
              id: String(offset + i),
              created_at: lead.created_at,
              note: 'Visit ' + (offset + i),
            })),
          });
        }
        if (path === 'lead_activity') {
          history++;
          assert.equal(u.searchParams.get('limit'), '16');
          return r.fulfill({
            json: [
              {
                id: 1,
                event: 'Lead updated',
                changes: { priority: ['Warm', 'Hot'] },
                actor_name: 'Test Director',
                happened_at: lead.updated_at,
              },
            ],
          });
        }
        let json = u.pathname.endsWith('/user')
          ? { id: 'a' }
          : u.pathname.endsWith('/profiles')
            ? member
            : u.pathname.endsWith('/team_members')
              ? [member]
              : u.pathname.endsWith('/map_project_access')
                ? [{ project_id: 'p', project }]
                : [];
        return r.fulfill({ json });
      }
      return r.abort();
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
    page.setDefaultTimeout(13000);
    page.on('pageerror', (e) => console.log('page error', e.message.slice(0, 100)));
    await new Promise((r) => setTimeout(r, 3500));
    await page.goto(origin + '/leads');
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
    await page.getByText('Jane Lee').first().waitFor();
    assert.equal(history, 0);
    assert.equal(queries, 1);
    await page.getByRole('link', { name: 'Jane Lee' }).first().click();
    await page.getByText(/A-401 · Garden Heights/).first().waitFor();
    await click('Notifications');
    await click('Unread');
    await page.getByText('Call due').waitFor();
    await page.keyboard.press('Escape');
    await click('Older notes');
    await page.getByText('Visit 20', { exact: true }).waitFor();
    assert.equal(history, 0);
    await click('Edit lead');
    const d = page.getByRole('dialog');
    assert.equal(await d.locator('#lead-first').inputValue(), 'Jane');
    assert(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await d.locator('#lead-city').fill('Karachi');
    await d.locator('#lead-locality').fill('Clifton');
    await d.locator('[name=beds]').fill('2');
    await d.locator('#lead-first').fill('Janet');
    await d.locator('#lead-Priority').click();
    await page.getByRole('option', { name: 'Hot' }).click();
    await d.locator('#lead-Pipeline-stage').click();
    await page.getByRole('option', { name: 'Lost' }).click();
    await d.locator('#lead-reason').fill('Moved abroad');
    await click('Save changes');
    await page.getByText('Lost · Moved abroad').waitFor();
    assert.equal(lead.desired_city,'Karachi');
    assert.equal(lead.min_beds,2);
    assert.equal(lead.priority, 'Hot');
    assert.equal(lead.first_name, 'Janet');
    assert.equal(history, 0);
    await click('Activity history');
    await page.getByText('Priority · Warm → Hot').waitFor();
    assert.equal(history, 1);
    await click('Archive');
    await click('Confirm');
    await click('Restore');
    await click('Confirm');
    await page.getByRole('button', { name: 'Archive', exact: true }).waitFor();
    assert.equal(lead.archived_at, null);
    console.log('Passed mobile edit, lost reason, priority, on-demand history and archive/restore.');
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
