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
    const blobs = new Map();
    let removed,
      edited,
      unit,
      uploads = [],
      signed = [],
      fail = true,
      cleaned = 0;
    const project = { id: 'p', name: 'View', location: 'City', status: 'Under Construction' },
      building = { id: 'b', project_id: 'p', name: 'Tower', project };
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
        if (u.pathname.includes('/storage/v1/')) {
          if (req.method() === 'DELETE') {
            removed = req.postDataJSON();
            cleaned++;
            return r.fulfill({ json: [] });
          }
          if (path === 'unit-media' && req.method() === 'POST') {
            const names = req.postDataJSON().paths;
            signed.push(...names);
            return r.fulfill({
              json: names.map((name) => ({ path: name, signedURL: '/object/sign/unit-media/' + name })),
            });
          }
          if (req.method() === 'POST') {
            if (fail && path.endsWith('.thumb.webp')) {
              fail = false;
              return r.fulfill({ status: 400, json: { message: 'Denied' } });
            }
            const form = await new Response(req.postDataBuffer(), {
              headers: { 'content-type': req.headers()['content-type'] },
            }).formData();
            const file = form.get('');
            blobs.set(path, { contentType: file.type, body: Buffer.from(await file.arrayBuffer()) });
            uploads.push([path, req.postDataBuffer().length]);
            return r.fulfill({ json: { Key: path } });
          }
          return r.fulfill(blobs.get(path));
        }
        if (path === 'edit_listing_media') {
          edited = req.postDataJSON();
          return r.fulfill({ json: null });
        }
        if (path === 'projects') return r.fulfill({ json: [project] });
        if (path === 'buildings') return r.fulfill({ json: [building] });
        if (path === 'units') {
          if (req.method() === 'POST') {
            unit = {
              ...req.postDataJSON(),
              media_cover: req.postDataJSON().media[0],
              id: 'u',
              building,
              status: 'Available',
            };
            return r.fulfill({ json: unit });
          }
          return r.fulfill({
            json: req.headers().accept?.includes('object') ? unit : unit ? [unit] : [],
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
    await page.goto(origin + '/properties');
    const button = (name) => page.getByRole('button', { name, exact: true });
    await button('Add Unit').first().click();
    const d = page.getByRole('dialog');
    for (const [name, value] of Object.entries({
      Number: 'A-55',
      Price: '40000',
      Area: '1234',
      Floor: '1',
    }))
      await d.locator('#unit' + name).fill(value);
    await d.locator('input[type=file]').evaluate(async (input) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      const data = new DataTransfer();
      const stream = canvas.captureStream(15),
        rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const done = new Promise((r) => (rec.onstop = r));
      rec.start();
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = i % 2 ? 'green' : 'blue';
        ctx.fillRect(0, 0, 1920, 1080);
        for (let j = 0; j < 12000; j++)
          (ctx.fillRect(Math.random() * 1920, Math.random() * 1080, 5, 5),
            (ctx.fillStyle =
              '#' +
              Math.floor(Math.random() * 16777215)
                .toString(16)
                .padStart(6, '0')));
        await new Promise((r) => setTimeout(r, 85));
      }
      rec.stop();
      await done;
      data.items.add(
        new File([await new Promise((r) => canvas.toBlob(r))], 'picture.png', { type: 'image/png' }),
      );
      data.items.add(new File(chunks, 'clip.webm', { type: 'video/webm' }));
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const submit = d.getByRole('button', { name: 'Add Unit' });
    await submit.click();
    await submit.waitFor({ state: 'visible' });
    assert.equal(cleaned, 1);
    assert(!unit);
    await submit.click();
    await d.waitFor({ state: 'hidden', timeout: 35000 });
    assert.equal(uploads.length, 5);
    assert.equal(unit.media.length, 2);
    await button('View media for A-55').scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () => document.querySelector("button[aria-label*='View media'] img")?.naturalWidth > 0,
    );
    assert(signed.length && signed.every((p) => p.endsWith('.thumb.webp')));
    await button('View media for A-55').click();
    await button('View file 2').click();
    await page.waitForTimeout(350);
    assert(!signed.includes(unit.media[1]));
    await button('Play video').click();
    await page.locator('video').waitFor();
    assert(signed.includes(unit.media[1]));
    await page.waitForFunction(() => document.querySelector('video')?.videoWidth > 0);
    const w = await page.locator('video').evaluate((v) => v.videoWidth);
    console.log('Decoded video width', w);
    assert(w <= 1280);
    await page.keyboard.press('Escape');
    await button('Edit listing').click();
    await button('Remove file 2').click();
    await button('Save changes').click();
    await d.waitFor({ state: 'hidden' });
    assert.deepEqual(edited.files, [unit.media[0]]);
    assert.deepEqual(removed.prefixes, [unit.media[1], unit.media[1] + '.thumb.webp']);
    console.log('Verified selective removal');
    console.log('Passed upload retry, poster-only browsing and click to play');
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
