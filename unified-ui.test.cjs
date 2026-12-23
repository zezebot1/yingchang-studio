'use strict';

// node --test unified-ui.test.cjs
// Chrome, local IndexedDB and an isolated studio database. No model or asset service.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');
const check = require('./schema.js');

const here = (file) => path.join(__dirname, file);
const htmlPath =
  process.env.YING_FILE ||
  process.argv[2] ||
  [here('yingchang.html'), here('../yingchang.html')].find(fs.existsSync);
const scene = (p, id) => p.locator('.wworld [data-us="' + id + '"]:visible').first();
const fold = (p, index) => p.locator('[data-fold="' + index + '"]:visible').first();
const control = (p, cmd) => p.locator('[data-unify="' + cmd + '"]:visible').first();
const focusNod = (p) => p.locator('[data-focus=nod_soft]:visible').first();
const bindings = (project, id) => project.nodes.flatMap((n) => n.branches.filter((b) => b.actionId === id));
const branch = (p) => p.nodes.find((n) => n.id === 'station').branches.find((b) => b.id === 'slow');
let browser;
before(async () => {
  assert.ok(htmlPath && fs.existsSync(htmlPath), '请先构建本机工作台。');
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
});
after(async () => browser?.close());

async function open(t) {
  const dir = fs.mkdtempSync(here('.test-unified-ui-'));
  const server = createServer({ htmlPath, dataDir: dir, env: {} });
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1520, height: 960 },
    locale: 'zh-CN',
    serviceWorkers: 'block',
  });
  t.after(async () => {
    await context.close();
    if (server.listening) {
      const done = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await done;
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    assert.deepEqual(errors, []);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  await context.route('**/*', (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && (url.origin !== origin || request.method() !== 'GET')) {
      errors.push('检测到非本地读取请求 ' + request.method() + ' ' + url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  const p = await context.newPage();
  p.setDefaultTimeout(14000);
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 260)));
  const [status] = await Promise.all([
    p.waitForResponse(origin + '/api/status'),
    p.goto(origin + '/?view=canvas'),
  ]);
  assert.deepEqual(await status.json(), { model: '', ready: false });
  await p.click('[data-wf=scriptSpace]');
  await p.locator('[data-wf=template]:visible').first().click();
  await scene(p, 'station').waitFor();
  return p;
}

// Read the committed draft, without modifying any application state.
async function saved(p, line = null) {
  const handle = await p.waitForFunction(
    async (expected) => {
      const key = localStorage.getItem('yc-studio-last-2');
      if (!key) return null;
      const doc = await Vault.load(key);
      const option = doc?.project.nodes.find((n) => n.id === 'station')?.branches.find((b) => b.id === 'slow');
      return option && (!expected || option.line === expected) ? { key, project: doc.project } : null;
    },
    line,
    { polling: 100 },
  );
  const value = await handle.jsonValue();
  await handle.dispose();
  assert.deepEqual(check(value.project), []);
  return value;
}

function edges(p, kind) {
  return p
    .locator('.wworld svg [data-kind="' + kind + '"]')
    .evaluateAll((items) =>
      items
        .filter((el) => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden')
        .map((el) => Number(el.getAttribute('data-weight'))),
    );
}
async function nodCount(p, expected) {
  const weights = await edges(p, 'ref');
  assert.ok(
    weights.length > 0 && weights.every((n) => Number.isSafeInteger(n) && n > 0),
    '引用连线应标明有效次数。',
  );
  assert.equal(
    weights.reduce((sum, n) => sum + n, 0),
    expected,
    '聚合和展开的动作引用总数必须一致。',
  );
}

test('同一张画布展开第一章两条线路，单独折叠或展开章节保留剧情和分支', async (t) => {
  const p = await open(t);
  const original = await saved(p);
  assert.equal(original.project.chapters.length, 3);
  for (const id of ['call', 'station', 'label', 'eighth', 'listen_rain', 'rules']) await scene(p, id).waitFor();
  assert.match(await scene(p, 'station').innerText(), /车站合影/);
  assert.match(await scene(p, 'eighth').innerText(), /小孩的声音/);
  assert.equal(await scene(p, 'night_call').count(), 0);
  assert.equal(await scene(p, 'tomorrow').count(), 0);
  assert.ok((await edges(p, 'story')).length > 0);
  await fold(p, 0).click();
  await scene(p, 'station').waitFor({ state: 'hidden' });
  await fold(p, 1).click();
  await scene(p, 'night_call').waitFor();
  assert.equal(await scene(p, 'station').count(), 0);
  assert.equal(await scene(p, 'tomorrow').count(), 0);
  await fold(p, 0).click();
  await scene(p, 'station').waitFor();
  assert.deepEqual((await saved(p)).project, original.project);
});

test('追踪点头六次引用，折叠后数量守恒，隐藏资产连线不影响剧情连线', async (t) => {
  const p = await open(t);
  const { project } = await saved(p);
  assert.equal(bindings(project, 'nod_soft').length, 6);
  await focusNod(p).click();
  await nodCount(p, 6);
  await fold(p, 0).click();
  await scene(p, 'station').waitFor({ state: 'hidden' });
  await nodCount(p, 6);
  await fold(p, 0).click();
  await scene(p, 'station').waitFor();
  const story = await edges(p, 'story');
  assert.ok(story.length);
  await control(p, 'refs').click();
  assert.deepEqual(await edges(p, 'ref'), []);
  assert.deepEqual(await edges(p, 'story'), story);
  await control(p, 'refs').click();
  await nodCount(p, 6);
});

test('改写车站合影回应并更换动作，刷新保留，直接从该场试演新台词和动作，完成后才加信任', async (t) => {
  const p = await open(t);
  const original = await saved(p);
  const expected = structuredClone(original.project);
  assert.equal(branch(expected).actionId, 'nod_soft');
  const reply = '先别掰开，鞋边那块月牙形补丁，是爸用旧泳帽剪的。';
  const action = 'look_down';
  branch(expected).line = reply;
  branch(expected).actionId = action;
  const line = p.locator('textarea[data-ucline]:visible').first();
  const select = p.locator('select[data-ucaction]:visible').first();
  await scene(p, 'station').click();
  assert.equal(await line.inputValue(), branch(original.project).line);
  assert.equal(await select.inputValue(), 'nod_soft');
  await line.fill(reply);
  await select.selectOption(action);
  await control(p, 'save').click();
  assert.deepEqual((await saved(p, reply)).project, expected);
  await p.reload();
  await scene(p, 'station').waitFor();
  const restored = await saved(p, reply);
  assert.equal(restored.key, original.key);
  assert.deepEqual(restored.project, expected);
  assert.equal(bindings(restored.project, 'nod_soft').length, 5);
  await scene(p, 'station').click();
  assert.equal(await line.inputValue(), reply);
  assert.equal(await select.inputValue(), action);
  await control(p, 'try').click();
  await p.locator('.actorReady #avatarStage canvas').waitFor();
  const sceneTitle = p.locator('#chapter');
  const trust = p.locator('.worldMonitor .stat').filter({ hasText: '信任' }).locator('progress');
  assert.match(await sceneTitle.innerText(), /车站合影/);
  assert.equal(await trust.getAttribute('value'), '3');
  await p.locator('#say').fill(branch(expected).example);
  await p.locator('#say').press('Enter');
  await p.locator('.subtitle div').filter({ hasText: reply }).waitFor();
  await p.locator('#take').filter({ hasText: '低头沉思' }).waitFor();
  assert.match(await sceneTitle.innerText(), /车站合影/);
  assert.equal(await trust.getAttribute('value'), '3');
  await sceneTitle.filter({ hasText: '一指宽' }).waitFor();
  assert.equal(await trust.getAttribute('value'), '5');
});
test('未保存的场景回应受保护，放弃后再打开条件弹窗会恢复原词与动作', async (t) => {
  const p = await open(t);
  const data = await saved(p);
  const source = branch(data.project);
  await scene(p, 'station').click();
  const line = p.locator('[data-ucline]'),
    action = p.locator('[data-ucaction]');
  await line.fill('还没决定要不要写进剧本。');
  await action.selectOption('look_down');
  const xy = await p.evaluate(() => {
    for (let y = 146; y < innerHeight - 140; y += 15)
      for (let x = 112; x < innerWidth - 420; x += 15) {
        const el = document.elementFromPoint(x, y);
        if (el?.matches('.warea,.ugroup')) return [x, y];
      }
  });
  assert.ok(xy);
  let asked = 0;
  // A double click only adds a scene in the overview. Inside the editor the draft stays open.
  await p.mouse.dblclick(...xy);
  assert.equal(await line.inputValue(), '还没决定要不要写进剧本。');
  assert.equal(await p.locator('.wnote,#dialog[open]').count(), 0);
  p.once('dialog', async (d) => {
    asked++;
    await d.dismiss();
  });
  await control(p, 'cancel').click();
  assert.equal(await action.inputValue(), 'look_down');
  p.once('dialog', async (d) => {
    asked++;
    await d.accept();
  });
  await control(p, 'branch').click();
  await p.locator('#dialog[open]').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(asked, 2);
  assert.equal(await line.inputValue(), source.line);
  assert.equal(await action.inputValue(), source.actionId);
  assert.deepEqual((await saved(p)).project, data.project);
});

test('手机上直接定位场景，切换到角色再返回剧本后能在原位继续编辑，连接已有场景默认选择已有目标', async (t) => {
  const p = await open(t);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator('[data-ujump]').selectOption('station');
  await p.click('[data-wf=roleSpace]');
  await p.click('[data-wf=scriptSpace]');
  const r = await control(p, 'save').boundingBox();
  assert.ok(r.width >= 44 && r.x >= 0 && r.x + r.width <= 390);
  await control(p, 'link').click();
  assert.ok(await p.locator('#editForm select[name=to]').inputValue());
  assert.equal(await p.locator('#nextFields').isVisible(), false);
});
