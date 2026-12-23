'use strict';

// 直接打开已构建的 HTML。演出模型和数字人播放均由离线 bridge 模拟。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const html =
  process.env.YING_FILE ||
  process.argv[2] ||
  [path.join(__dirname, 'yingchang.html'), path.join(__dirname, '..', 'yingchang.html')].find(fs.existsSync);
const project = structuredClone(require('./story.json'));
const first = project.nodes[0];
const nod = {
  id: 'desk_nod',
  label: '轻轻点头',
  use: 'gesture',
  shot: 'face',
  ms: 900,
  from: first.pose,
  to: first.pose,
};
project.actions.push(nod, { ...nod, id: 'preview_only', use: 'preview' });
project.variables = [{ id: 'trust', name: '信任', initial: 3 }];
Object.assign(first, { mode: 'free', pulse: 'trust' });
first.branches.find((b) => b.id === 'care').effect = { key: 'trust', delta: 2 };

const reply = {
  line: '你肯陪我听，我就敢再往下放了。',
  emotion: '释然',
  branchId: 'care',
  delta: 0,
  reason: '接受陪伴',
  gestureId: nod.id,
};
function installBridge() {
  const trace = (window.trace = { calls: [], events: [] });
  window.sevenBridge = {
    mount(el, actor) {
      trace.events.push(['mount', el.id, actor]);
    },
    async perform(data, signal) {
      if (!(signal instanceof AbortSignal) || signal.aborted) throw Error('缺少有效取消信号');
      trace.calls.push(structuredClone(data));
      const response = window.response;
      if (response === null) {
        signal.addEventListener(
          'abort',
          () => {
            trace.aborted = true;
          },
          { once: true },
        );
        return new Promise((resolve) => {
          window.resolveLate = resolve;
        });
      }
      return response;
    },
    async speak({ actor, line, emotion }) {
      trace.events.push(['speak', actor, line, emotion]);
      await new Promise((resolve) => {
        window.spoken = resolve;
      });
      trace.events.push(['spoken']);
    },
    async act({ actor, action }) {
      trace.events.push(['act', actor, action.id]);
      await new Promise((resolve) => {
        window.acted = resolve;
      });
      trace.events.push(['acted']);
    },
  };
}

async function open(t) {
  assert.ok(html && fs.existsSync(html), '请提供已构建的 yingchang.html');
  assert.equal(Object.hasOwn(first, 'gestures'), false);
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  const p = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } });
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await p.addInitScript(installBridge);
  await p.goto(pathToFileURL(path.resolve(html)).href);
  await p.locator('#node0').waitFor();
  const click = (cmd) =>
    p
      .locator('button[data-cmd="' + cmd + '"]:visible')
      .first()
      .click();
  await click('library');
  await p.setInputFiles('#upload', {
    name: 'bridge.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await click('liveConfig');
  assert.equal(await p.inputValue('#liveRoute'), 'bridge');
  assert.equal(await p.locator('#directFields').isVisible(), false);
  await p.click('#editForm button[type=submit]');
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await click('stage');
  const trace = () => p.evaluate(() => window.trace);
  const state = async (name, value) => {
    assert.ok((await p.innerText('#chapter')).includes(name));
    assert.equal(await p.getAttribute('.worldMonitor .stat progress', 'value'), String(value));
  };
  const send = async (text, response) => {
    const count = (await trace()).calls.length;
    await p.evaluate((r) => {
      window.response = r;
    }, response);
    await p.fill('#say', text);
    await p.press('#say', 'Enter');
    await p.waitForFunction((i) => window.trace.calls.length > i, count);
    const { calls } = await trace();
    assert.equal(calls.length, count + 1);
    const data = calls.at(-1);
    assert.equal(data.input, text);
    assert.equal(data.autoMotion, true);
    assert.deepEqual(data.gestures, [{ id: nod.id, label: nod.label }]);
    assert.deepEqual(data.history, []);
  };
  const mounted = [['mount', 'host', project.actorId]];
  assert.deepEqual(await trace(), { calls: [], events: mounted });
  await state(first.name, 3);
  return { p, click, trace, state, send, mounted };
}

test('离线 bridge.perform 拒绝伪造动作，合法回复先说后动，完成后才转场', async (t) => {
  const { p, trace, state, send, mounted } = await open(t);
  await send('我能陪你听吗？', { ...reply, gestureId: 'forged_id' });
  await p.locator('#say').waitFor();
  assert.deepEqual((await trace()).events, mounted);
  await state(first.name, 3);
  await send('我在，你放心。', reply);
  await p.waitForFunction(() => typeof window.spoken === 'function');
  const speaking = [...mounted, ['speak', project.actorId, reply.line, reply.emotion]];
  assert.deepEqual((await trace()).events, speaking);
  assert.equal(await p.innerText('.subtitle div'), reply.line);
  await p.evaluate(() => window.spoken());
  await p.waitForFunction(() => typeof window.acted === 'function');
  const acting = [...speaking, ['spoken'], ['act', project.actorId, nod.id]];
  assert.deepEqual((await trace()).events, acting);
  await state(first.name, 3);
  await p.evaluate(() => window.acted());
  await p.locator('#say').waitFor();
  await state(project.nodes.find((n) => n.id === 'stay').name, 5);
  const result = await trace();
  assert.equal(result.calls.length, 2);
  assert.deepEqual(result.events, [...acting, ['acted']]);
});

test('打断 bridge.perform 会取消信号，迟到回复不会发声或写入进度', async (t) => {
  const { p, click, trace, state, send, mounted } = await open(t);
  await send('等一下。', null);
  await click('cancel');
  assert.equal((await trace()).aborted, true);
  await p.evaluate((r) => window.resolveLate(r), reply);
  await state(first.name, 3);
  assert.equal(await p.inputValue('#say'), '等一下。');
  assert.deepEqual((await trace()).events, mounted);
  const stay = { ...reply, branchId: null, delta: 1, line: '好，我等你。', reason: '等对方准备好' };
  delete stay.gestureId;
  await send('给我两分钟。', stay);
  await p.waitForFunction(() => typeof window.spoken === 'function');
  await p.evaluate(() => window.spoken());
  await p.locator('#say').waitFor();
  await state(first.name, 4);
  assert.deepEqual((await trace()).events, [
    ...mounted,
    ['speak', project.actorId, stay.line, stay.emotion],
    ['spoken'],
  ]);
});
