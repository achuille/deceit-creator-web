const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const engine = process.argv[2] || 'chromium';
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = join(__dirname, '..', 'docs');
const output = process.env.CREATOR_TESTS;
const offline = process.env.CREATOR_LOCAL;
const host = 'https://kits.invalid/';
const errors = [];
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const wait = (p) => p.locator('.choice').first().waitFor({ state: 'visible' });
const selected = (p) => p.locator('.choice[aria-pressed=true]').count();
const item = (p, id) => p.locator('.choice[data-id="' + id + '"]');
const expectedPack = 'd1-knives-01';
const kit = 'Kit-' + expectedPack + '.zip';
const receiver = 'Receiver-' + expectedPack + '.zip';
const attach = (p) => {
  p.setDefaultTimeout(5800);
  p.on('pageerror', (err) => errors.push(err.message.slice(0, 160)));
  p.on('console', (msg) => {
    if (msg.type() === 'error' && /CSP|Content Security Policy|Refused/.test(msg.text()))
      errors.push(msg.text().slice(0, 140));
  });
};
async function layouts(p) {
  const issues = [];
  for (const width of [280, 320, 375, 390, 540, 705, 835, 920, 1024, 1440]) {
    await p.setViewportSize({ width, height: 820 });
    for (const z of [1, 2]) {
      const problems = await p.evaluate((z) => {
        document.documentElement.style.fontSize = 16 * z + 'px';
        const selectors =
          'body,header,.bar,.page-head,main,aside,section,button,.choice,.identity,.cost,.pack-link,.line,.total,li,nav,progress,.search,label';
        return [...document.querySelectorAll(selectors)]
          .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
          .slice(0, 4)
          .map((el) => [el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth]);
      }, z);
      if (problems.length) issues.push([width, z, problems]);
    }
  }
  if (issues.length) errors.push(['layout', issues.slice(0, 4)]);
  await p.evaluate(() => (document.documentElement.style.fontSize = ''));
  console.log('20 layouts', issues.length, 'failures');
}
async function publicSite(browser) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const unexpected = [];
  const routes = new Set([
    'catalog.json',
    'index.html',
    'app.css',
    'app.mjs',
    'plan.mjs',
    'plan.css',
    'plan.html',
    'add-to-list.mjs',
  ]);
  await ctx.route(/https?:.*/, (route) => {
    const u = new URL(route.request().url());
    const name = u.pathname.slice(1) || 'index.html';
    if (u.origin + '/' === host && routes.has(name)) {
      const contentType = name.endsWith('.mjs')
        ? 'text/javascript'
        : name.endsWith('.css')
          ? 'text/css'
          : name.endsWith('.json')
            ? 'application/json'
            : 'text/html; charset=utf-8';
      return route.fulfill({ contentType, path: join(root, name) });
    }
    if (u.origin + '/' === host && route.request().resourceType() === 'image')
      return route.fulfill({ status: 204 });
    unexpected.push(name);
    return route.abort();
  });
  const p = await ctx.newPage();
  attach(p);
  await p.goto(host + '#model=d2_arcane&part=d2_arcane_magazinemesh');
  await p.waitForFunction(() => window.__creatorPages?.state.part === 'd2_arcane_magazinemesh');
  assert.equal(await p.textContent('#add-to-list'), 'Add to list');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 860 });
    const visible = await p.locator('#add-to-list').evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const download = document.getElementById('download').getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.left >= 0 &&
        rect.right <= innerWidth + 1 &&
        download.right <= innerWidth + 1
      );
    });
    assert.equal(visible, true, 'preview ' + width);
  }
  await p.click('#add-to-list');
  await wait(p);
  await p.waitForFunction(() => document.querySelector('.pack'));
  assert.equal(await selected(p), 1);
  assert.equal(await item(p, 'd2_arcane').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.isVisible('#verify'), false);
  assert.equal(await p.isVisible('#include'), false);
  await p.reload();
  await wait(p);
  await p.click('#back');
  await p.waitForFunction(() => window.__creatorPages?.state.part === 'd2_arcane_magazinemesh');
  assert.equal(await p.evaluate(() => window.__creatorPages.state.model), 'd2_arcane');
  await p.evaluate(() => window.__creatorPages.select('antler'));
  await p.click('#add-to-list');
  await wait(p);
  assert.equal(await selected(p), 2);
  await p.reload();
  await wait(p);
  assert.equal(await selected(p), 2);
  await p.keyboard.press('/');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'query');
  await p.fill('#query', 'CANDY Cane');
  assert.equal(await p.locator('.choice').count(), 3);
  await item(p, 'd1_knife_candy_cane').click();
  await item(p, 'd1_pistol_candy_cane').click();
  assert.equal(await p.locator('.pack').count(), 3);
  await p.selectOption('#game', 'D2');
  assert.equal(await p.locator('.choice').count(), 0);
  await p.click('#reset');
  await p.click('#chosen');
  assert.equal(await p.locator('.choice').count(), 4);
  await item(p, 'antler').click();
  assert.equal(await p.locator('.choice').count(), 3);
  await p.click('#chosen');
  await p.click('#next');
  assert.equal(await p.textContent('#page'), '2 / 8');
  assert.equal(await p.evaluate(() => document.activeElement.className), 'choice');
  await p.click('#previous');
  await p.locator('.pack button').first().click();
  await p.click('#undo');
  assert.equal(await p.textContent('#amount'), '3 models · 3 kits');
  await p.click('#clear');
  await p.click('#undo');
  assert.equal(await p.textContent('#amount'), '3 models · 3 kits');
  await layouts(p);
  const download = p.waitForEvent('download');
  await p.click('#save');
  const got = await download;
  const text = fs.readFileSync(await got.path(), 'utf8');
  const list = JSON.parse(text);
  assert.equal(list.models.length, 3);
  if (output) await got.saveAs(join(output, engine + '-list.json'));
  await p.click('#clear');
  await p.setInputFiles('#list-file', {
    name: 'selection.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
  await p.waitForFunction(() => document.getElementById('amount').textContent === '3 models · 3 kits');
  list.models[0].address = 'https://invalid.invalid';
  await p.setInputFiles('#list-file', {
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(list)),
  });
  await p.waitForFunction(() => document.getElementById('message').textContent.includes('unchanged'));
  assert.equal(await p.textContent('#amount'), '3 models · 3 kits');
  await p.click('#undo');
  assert.equal(await p.locator('.pack').count(), 0);
  await p.addInitScript(() =>
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('Denied', 'SecurityError');
      },
    }),
  );
  await p.goto(host + 'plan.html#add=antler');
  await p.reload();
  await wait(p);
  await item(p, 'd1_knife_antler').click();
  assert.equal(await p.isVisible('#temporary'), true);
  assert.equal(await p.isDisabled('#save'), false);
  assert.deepEqual(unexpected, []);
  await ctx.close();
  console.log(
    'Preview handoff, same-tab storage, 2 games, 8 pages, selection, import, undo, denied storage OK',
  );
}

async function localEdition(browser, dir) {
  const releases = new Map([
    [kit + '@2.0.1', Buffer.alloc(5 * 1024 * 1024 + 15, 31)],
    [kit + '@2.0.0', Buffer.from('older fictional archive')],
    [receiver + '@2.0.0', Buffer.from('matching receiver')],
  ]);
  const original = fs.readFileSync(offline, 'utf8');
  const fixture = original.replace(
    /(<script type="application\/json" id="edition">)(.+?)(<\/script>)/s,
    (_, start, raw, end) => {
      const config = JSON.parse(raw);
      for (const record of config.reference.files) {
        const buffer = releases.get(record.name + '@' + record.version);
        if (!buffer) continue;
        record.sha256 = sha(buffer);
        record.bytes = buffer.length;
      }
      for (const row of config.source.models)
        if (row.pack === expectedPack) row.kitBytes = releases.get(kit + '@2.0.1').length;
      return start + JSON.stringify(config).replaceAll('<', '\\u003c') + end;
    },
  );
  const local = join(dir, 'fixture.html');
  fs.writeFileSync(local, fixture);
  const ctx = await browser.newContext({ offline: engine !== 'webkit', reducedMotion: 'reduce' });
  const remote = [];
  await ctx.route(/https?:.*/, (route) => {
    remote.push(route.request().url());
    return route.abort();
  });
  const p = await ctx.newPage();
  attach(p);
  await p.goto(pathToFileURL(resolve(offline)).href);
  await wait(p);
  assert.equal(await p.locator('#choices li').count(), 24);
  assert.ok(await p.isVisible('#verify'));
  await item(p, 'antler').click();
  await item(p, 'd1_knife_antler').click();
  assert.equal(await p.textContent('#remaining'), '1.51 GB');
  await p.check('#windows');
  assert.equal(await p.textContent('#remaining'), '2.3 GB');
  assert.equal(await p.locator('.pack-link').count(), 2);
  await p.setInputFiles('#files', {
    name: kit,
    mimeType: 'application/zip',
    buffer: Buffer.from('incomplete'),
  });
  assert.equal(await p.locator('#findings strong').textContent(), 'Incomplete download');
  assert.equal(await p.locator('.verified').count(), 0);
  await layouts(p);
  await p.goto(pathToFileURL(local).href);
  await wait(p);
  if ((await item(p, 'antler').getAttribute('aria-pressed')) !== 'true') await item(p, 'antler').click();
  await p.check('#windows');
  const load = (name, buffer) =>
    p.setInputFiles('#files', { name, mimeType: 'application/zip', buffer });
  const renamed = 'renamed (2).zip';
  await load(renamed, releases.get(kit + '@2.0.1'));
  await p.waitForFunction(() => document.querySelector('#busy').hidden);
  assert.equal(await p.locator('#findings strong').first().textContent(), 'Verified');
  assert.equal(await p.textContent('#remaining'), releases.get(receiver + '@2.0.0').length + ' B');
  await load(receiver, releases.get(receiver + '@2.0.0'));
  await p.waitForFunction(() => document.querySelector('#remaining').textContent === '0 B');
  assert.equal(await p.locator('.verified').count(), 2);
  await load(kit, releases.get(kit + '@2.0.0'));
  await p.waitForFunction(() => document.querySelector('#findings').textContent.includes('Older kit'));
  assert.equal(await p.locator('.verified').count(), 2);
  const sameSize = Buffer.from(releases.get(receiver + '@2.0.0'));
  sameSize[0] ^= 1;
  await load(receiver, sameSize);
  await p.waitForFunction(() =>
    document.querySelector('#findings').textContent.includes('Checksum does not match'),
  );
  assert.equal(await p.locator('.verified').count(), 1);
  await p.evaluate(
    ({ name, n }) => {
      const drag = new DataTransfer();
      drag.items.add(new File([new Uint8Array(n)], name, { type: 'application/zip' }));
      const field = document.querySelector('#files');
      field.files = drag.files;
      field.dispatchEvent(new Event('change'));
      document.getElementById('cancel').click();
    },
    { name: renamed, n: releases.get(kit + '@2.0.1').length },
  );
  assert.ok((await p.textContent('#checked')).includes('cancelled'));
  assert.equal(await p.locator('.verified').count(), 1);
  await p.click('#forget');
  assert.equal(await p.locator('.verified').count(), 0);
  assert.equal(await p.locator('#findings li').count(), 0);
  await p.evaluate(
    ({ name, payload }) => {
      const drag = new DataTransfer();
      drag.items.add(new File([payload], name, { type: 'application/zip' }));
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: drag });
      document.getElementById('verify').dispatchEvent(event);
    },
    { name: receiver, payload: releases.get(receiver + '@2.0.0').toString() },
  );
  await p.waitForFunction(() => document.querySelector('#findings strong')?.textContent === 'Verified');
  assert.equal(await p.locator('.verified').count(), 1);
  assert.deepEqual(remote, []);
  await ctx.close();
  console.log(
    'Local file, no remote access, size check, streamed SHA-256, renamed ZIP, superseded file, cancellation, drop and reset OK',
  );
}
(async () => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'kit-picker-'));
  const browser = await pw[engine].launch({ headless: true });
  try {
    console.log(engine);
    await publicSite(browser);
    if (offline) await localEdition(browser, dir);
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
    if (errors.length) {
      console.error(JSON.stringify(errors));
      process.exitCode = 1;
    }
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
