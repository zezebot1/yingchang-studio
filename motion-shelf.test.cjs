'use strict';

// End-to-end authoring tests. The private profile talks only to a temporary loopback service.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');

const file = (name) => [path.join(__dirname, name), path.join(__dirname, '..', name)].find(fs.existsSync);
const htmlPath = process.env.YING_FILE || file('yingchang.html');
const video = file('lan/nod_soft.mp4');

async function fixture(t) {
  assert.ok(htmlPath, '请先构建工作台。');
  const dir = fs.mkdtempSync(path.join(__dirname, '.test-motion-shelf-'));
  const errors = [];
  const server = createServer({ htmlPath, dataDir: dir, env: {} });
  let browser;
  t.after(async () => {
    await browser?.close();
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    assert.deepEqual(errors, []);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    serviceWorkers: 'block',
    locale: 'zh-CN',
  });
  await context.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (/^https?:$/.test(url.protocol) && (url.origin !== origin || req.method() !== 'GET')) {
      errors.push('动作库不应上传数据或访问外站 ' + url.hostname + url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror', (err) => errors.push(err.message.slice(0, 200)));
  await page.goto(origin + '/?view=create');
  await page.waitForSelector('[data-desk=motions]');
  return { page, origin };
}

async function savedKey(p, previous = '') {
  // persist publishes LAST only after Vault.save has committed. Poll the
  // key synchronously so the predicate cannot return a still-pending Promise.
  const done = await p.waitForFunction((last) => {
    const key = localStorage.getItem('yc-studio-last-2');
    return key && key !== last ? key : null;
  }, previous);
  const key = await done.jsonValue();
  assert.ok(await p.evaluate(async (id) => !!(await Vault.load(id))?.flow, key));
  return key;
}

const moves = async (p) =>
  p.evaluate(async () => (await AvatarStudio.storage('files', 'get', 'wf-catalog')) || []);
const card = (id) => '[data-motion-id="' + id + '"]';
const enter = async (p) => {
  await p.click('[data-desk=motions]');
  await p.waitForSelector('.motionDesk [data-mv=play]:enabled');
};

test('从侧栏打开动作库，切换预置动作与循环播放，搜索筛选、手机排版和返回画布', async (t) => {
  const { page: p } = await fixture(t);
  await enter(p);
  assert.equal(await p.locator('.mvlViewport canvas').count(), 1);
  assert.equal(await p.locator('[data-motion-id]').count(), 5);
  await p.click('[data-mv=loop]');
  await p.click(card('wave_soft'));
  await p.waitForSelector(card('wave_soft') + '.mvlPlaying');
  await p.click(card('nod_soft'));
  await p.waitForSelector(card('nod_soft') + '.mvlPlaying');
  assert.equal(await p.locator('.mvlPlaying').count(), 1);
  await p.click('[data-mv=play]');
  assert.equal(await p.locator('.mvlPlaying').count(), 0);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.fill('[data-motion-search]', '点头');
  assert.equal(await p.locator('[data-motion-id]').count(), 1);
  await p.fill('[data-motion-search]', '一个不存在的动作');
  assert.ok(await p.isVisible('[data-mv=clear]'));
  await p.click('[data-mv=clear]');
  assert.ok(await p.locator('.motionDesk').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await p.click('[data-desk=canvas]');
  assert.equal(await p.locator('.mvlViewport canvas').count(), 0);
});

test(
  '在空作品上传真实点头视频，改名并在第二部剧中选用，移出共享动作库后已绑定的表演仍可预览',
  {
    skip: !video && '未附带点头视频样片',
    timeout: 100000,
  },
  async (t) => {
    const { page: p, origin } = await fixture(t);
    const id = 'capture_' + createHash('sha256').update(fs.readFileSync(video)).digest('hex').slice(0, 20);
    const first = await savedKey(p);
    await enter(p);
    const [chooser] = await Promise.all([
      p.waitForEvent('filechooser'),
      p.click('.mvlHeading [data-mv=upload]'),
    ]);
    await chooser.setFiles(video);
    await p.waitForSelector('[data-wf=keep]', { timeout: 40000 });
    assert.deepEqual(await moves(p), []);
    await p.fill('[data-caption]', '点头样片');
    await p.click('[data-wf=keep]');
    await p.waitForSelector(card(id) + '[aria-pressed=true]');
    const [track] = await moves(p);
    assert.equal(track.id, id);
    assert.equal(track.label, '点头样片');
    assert.ok(track.frames.length > 10 && track.frames.some((f) => Math.abs(f[1]) > 5));
    await p.click('[data-mv=rename]');
    await p.fill('[data-motion-name]', '同意签字');
    await p.press('[data-motion-name]', 'Enter');
    await p.locator('.mvlInfo h2').filter({ hasText: '同意签字' }).waitFor();
    assert.equal((await moves(p))[0].label, '同意签字');
    await p.goto(origin + '/?view=create');
    const second = await savedKey(p, first);
    await p.click('[data-wf=scriptSpace]');
    await p.click('[data-wf=rain]');
    await p.click('[data-wf=startStory]');
    await p.click('[data-us=opening]');
    await enter(p);
    await p.click('[data-source=own]');
    await p.fill('[data-motion-search]', '签字');
    assert.equal(await p.locator('[data-motion-id]').count(), 1);
    await p.click(card(id));
    await p.waitForSelector(card(id) + '.mvlPlaying');
    await p.click('[data-mv=apply]');
    assert.equal(await p.inputValue('[data-ucaction]'), id);
    await p.click('[data-unify=save]');
    await p.waitForFunction(
      async ([key, id]) => {
        const book = await Vault.load(key);
        return book.project.nodes[0].branches[0].actionId === id && book.flow.custom.some((c) => c.id === id);
      },
      [second, id],
    );
    await enter(p);
    await p.click(card(id));
    p.once('dialog', (d) => d.dismiss());
    await p.click('[data-mv=remove]');
    assert.equal((await moves(p)).length, 1);
    p.once('dialog', (d) => d.accept());
    await p.click('[data-mv=remove]');
    await p.waitForSelector(card(id), { state: 'detached' });
    assert.deepEqual(await moves(p), []);
    await p.goto(origin + '/?view=board');
    await p.waitForSelector('[data-wf=motions]');
    assert.equal(await p.inputValue('[data-ucaction]'), id);
    await p.click('[data-wf=motions]');
    const b = p.locator('.motionRoom [data-wf=preview][data-value="' + id + '"]:enabled');
    await b.click();
    await p.waitForSelector('.motionRoom .playing');
    assert.equal(await p.evaluate(async (key) => (await Vault.load(key)).flow.story, first), false);
  },
);
