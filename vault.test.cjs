'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const origin = 'http://127.0.0.1:4173';
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }); });
after(async () => { await browser?.close(); });

// 本机地址全部由 Playwright 截获，使用真实 IndexedDB，不读写工作台已有数据。
async function open(t) {
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  await page.route('**/*', route => route.request().url() === origin + '/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>本机工程库测试</title>' })
    : route.abort());
  await page.addInitScript({ path: path.join(__dirname, 'vault.js') });
  await page.goto(origin);
  return page;
}

test('草稿覆盖、保留附加字段、列表倒序及刷新后读取', async t => {
  const page = await open(t);
  const original = {
    key: 'a/1', project: { title: '甲' }, source: '原稿', sources: { n1: 3 },
    positions: { n1: [2, 8] }, revision: 71, serverId: 'srv', extra: true
  };
  const saved = await page.evaluate(async doc => {
    await Vault.save(doc);
    await Vault.save({ key: 'a', project: { title: '乙' } });
    const pending = Vault.save({ ...doc, project: { title: '甲修订版' } });
    doc.positions.n1[1] = -99;
    return pending;
  }, original);
  assert.equal(typeof saved.updatedAt, 'number');
  assert.deepEqual(saved, { ...original, updatedAt: saved.updatedAt, project: { title: '甲修订版' } });
  await page.reload();
  assert.deepEqual(await page.evaluate(() => Vault.load('a/1')), saved);
  assert.equal(await page.evaluate(() => Vault.load('missing')), null);
  const list = await page.evaluate(() => Vault.list());
  assert.deepEqual(list.map(x => x.key), ['a/1', 'a']);
  assert.deepEqual(list[0], { key: 'a/1', updatedAt: saved.updatedAt, title: '甲修订版' });
});

test('并发快照版本独立自增，保留最新 30 份，删除时仅清理对应工程', async t => {
  const page = await open(t);
  const result = await page.evaluate(async () => {
    const doc = { project: { title: '草稿' }, revision: 32, serverId: 'abc', key: 'a' };
    await Vault.save(doc);
    const other = { ...doc, key: 'aa' };
    await Vault.save(other);
    await Vault.checkpoint(other);
    const numbers = await Promise.all(Array.from({ length: 35 }, (_, i) =>
      Vault.checkpoint({ ...doc, project: { title: '版本' + (i + 1) } })));
    const history = await Vault.versions('a');
    const sixth = await Vault.version('a', 6);
    const missing = await Vault.version('a', 5);
    const draft = await Vault.load('a');
    await Vault.remove('a');
    return {
      numbers, history, sixth, missing, draft, after: await Vault.versions('a'),
      removed: await Vault.load('a'), sibling: await Vault.versions('aa'), list: await Vault.list()
    };
  });
  assert.deepEqual(result.numbers, Array.from({ length: 35 }, (_, i) => i + 1));
  assert.deepEqual(result.history.map(x => x.revision), Array.from({ length: 30 }, (_, i) => 35 - i));
  assert.equal(result.history.at(-1).updatedAt, result.sixth.updatedAt);
  assert.equal(result.history.at(-1).title, '版本6');
  assert.equal(result.sixth.revision, 32);
  assert.equal(result.draft.project.title, '草稿');
  assert.equal(result.missing, null);
  assert.equal(result.removed, null);
  assert.deepEqual(result.after, []);
  assert.deepEqual(result.list.map(x => x.key), ['aa']);
  assert.deepEqual(result.sibling.map(x => x.revision), [1]);
});

test('同源 JSON、HTTP 冲突、非法路径和请求超时', async t => {
  const page = await open(t);
  const calls = [];
  await page.route(origin + '/api/**', route => {
    const req = route.request();
    calls.push({ method: req.method(), marker: req.headers()['x-ying-client'], body: req.postData() });
    if (req.method() === 'PUT') return route.fulfill({ status: 409, json: { error: '请先核对最新版本。' } });
    return route.fulfill({ json: { ready: true } });
  });
  assert.deepEqual(await page.evaluate(() => Vault.api('/api/status')), { ready: true });
  const failures = await page.evaluate(async () => {
    const list = [];
    for (const url of ['/api/projects/a', 'https://invalid.example/api/projects', '/api/../other']) {
      try { await Vault.api(url, 'PUT', { revision: 1 }); }
      catch (e) { list.push([e.status, e.message]); }
    }
    return list;
  });
  assert.deepEqual(failures[0], [409, '请先核对最新版本。']);
  assert.deepEqual(failures.map(row => row[0]), [409, 0, 0]);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { method: 'PUT', marker: 'studio', body: '{"revision":1}' });
  await page.clock.install();
  await page.evaluate(() => {
    window.fetch = (_, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    });
    window.pending = Vault.api('/api/status').catch(error => error.status);
  });
  await page.clock.fastForward(12000);
  assert.equal(await page.evaluate(() => window.pending), 408);
});
