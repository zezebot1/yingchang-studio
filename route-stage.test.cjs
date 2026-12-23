'use strict';

// 真实工作台和导入入口。模拟数字人及模型，所有 HTTP 请求都视为测试失败。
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
const branch = (id, example, to, extra = {}) => ({
  id,
  example,
  to,
  name: example,
  keywords: example,
  line: '好，我们走。',
  emotion: '平静',
  actionId: '',
  ...extra,
});
const scene = (id, name, branches, route) => ({
  id,
  name,
  line: name + '。',
  pose: '站立',
  mode: branches.length ? 'guided' : 'fixed',
  ending: !branches.length,
  branches,
  ...(route ? { route } : {}),
});
const plus = { effect: { key: 'trust', delta: 1 } };
const project = {
  version: 1,
  title: '影楼一夜',
  actor: '小秋',
  actorId: 'qiu',
  setup: '找回一卷旧底片。',
  variables: [{ id: 'trust', name: '信任', initial: 2 }],
  actions: [
    { id: 'open', label: '打开暗房门', use: 'plot', from: '站立', to: '站立', shot: 'face', ms: 900 },
    { id: 'nod', label: '点头', use: 'gesture', from: '站立', to: '站立', shot: 'face', ms: 750 },
  ],
  nodes: [
    scene('start', '门厅', [
      branch('via_a', '去暗房', 'A', { actionId: 'open' }),
      branch('via_b', '去前台', 'B'),
    ]),
    scene(
      'A',
      '冲洗室',
      [branch('slow', '等她洗完', 'join', plus), branch('rush', '催她回来', 'join')],
      '暗房线',
    ),
    scene('B', '接待处', [branch('help', '帮她整理', 'join', plus)], '前台线'),
    scene('join', '汇合点', [
      branch('reveal', '询问底片', 'found', {
        keywords: '底片',
        requires: 'A',
        gate: { key: 'trust', min: 3 },
      }),
      branch('quit', '道别', 'gone'),
    ]),
    scene('found', '失而复得', [], '旧照线'),
    scene('gone', '下次再见', []),
  ],
};

function installBridge() {
  const trace = (window.trace = { calls: [], speech: [], actions: [] });
  window.sevenBridge = {
    mount() {},
    async perform(data, signal, outputSchema) {
      if (!(signal instanceof AbortSignal) || signal.aborted) throw Error('缺少有效的取消信号');
      trace.calls.push(structuredClone({ data, outputSchema }));
      return window.modelReply;
    },
    async speak({ line }) {
      trace.speech.push(line);
    },
    async act({ action }, signal) {
      trace.actions.push(action.id);
      if (window.hold) {
        window.hold = false;
        signal.addEventListener(
          'abort',
          () => {
            trace.cancelled = true;
          },
          { once: true },
        );
        await new Promise((resolve) => {
          window.release = resolve;
        });
      }
    },
  };
}

async function open(t, model = false) {
  assert.ok(html && fs.existsSync(html), '需要已构建的 yingchang.html');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  const p = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } });
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/i.test(r.url())) errors.push(r.url());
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
    name: 'routes.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  if (model) {
    await click('liveConfig');
    assert.equal(await p.inputValue('#liveRoute'), 'bridge');
    await p.click('#editForm button[type=submit]');
    await p.locator('#dialog').waitFor({ state: 'hidden' });
  }
  await click('stage');
  const trace = () => p.evaluate(() => window.trace);
  const choices = () => p.locator('#console .suggest button').allTextContents();
  const idle = () => p.locator('#console [data-cmd=cancel]').waitFor({ state: 'hidden' });
  async function state(name, value) {
    await idle();
    assert.ok((await p.innerText('#chapter')).includes(name), '应在「' + name + '」');
    assert.equal(await p.getAttribute('.worldMonitor .stat progress', 'value'), String(value));
  }
  async function pick(text) {
    const details = p.locator('#console .hints:not([open]) summary');
    if (await details.count()) await details.click();
    await p.locator('#console .suggest').getByText(text, { exact: true }).click();
  }
  async function say(text) {
    await p.fill('#say', text);
    await p.press('#say', 'Enter');
    await idle();
  }
  await state('门厅', 2);
  return { p, click, trace, choices, state, pick, say };
}

test('路径汇合后建议和关键词共享到访与信任条件，中断、回放、撤销和重置不泄漏到访记录', async (t) => {
  const { p, click, trace, choices, state, pick, say } = await open(t);
  await p.evaluate(() => {
    window.hold = true;
  });
  await pick('去暗房');
  await p.waitForFunction(() => typeof window.release === 'function');
  await click('cancel');
  assert.equal((await trace()).cancelled, true);
  await pick('去前台');
  await p.evaluate(() => window.release());
  await pick('帮她整理');
  await state('汇合点', 3);
  assert.deepEqual(await choices(), ['道别']);
  await say('我想问问底片');
  await state('汇合点', 3);
  assert.match((await trace()).speech.at(-1), /没太听明白/);
  await click('reset');

  await pick('去暗房');
  await pick('催她回来');
  await state('汇合点', 2);
  assert.deepEqual(await choices(), ['道别']);
  await click('undo');
  await pick('等她洗完');
  await state('汇合点', 3);
  assert.deepEqual(await choices(), ['询问底片', '道别']);
  await click('replay');
  await state('汇合点', 3);
  await say('我想问问底片');
  await state('失而复得', 3);
  await click('undo');
  assert.deepEqual(await choices(), ['询问底片', '道别']);
  await click('undo');
  await click('undo');
  await state('门厅', 2);
  await pick('去前台');
  await pick('帮她整理');
  await state('汇合点', 3);
  assert.deepEqual(await choices(), ['道别']);
  assert.deepEqual((await trace()).calls, []);
});

test('模型输入和输出枚举只包含可走出口与候选动作，伪造锁定编号不播，重开后再锁定', async (t) => {
  const { p, click, trace, choices, state, pick, say } = await open(t, true);
  async function respond(branchId, expected, gestureId = null) {
    const before = await trace();
    const reply = { line: '我知道了。', emotion: '释然', reason: '回应', branchId, delta: 0, gestureId };
    await p.evaluate((r) => {
      window.modelReply = r;
    }, reply);
    await say('那就照刚才说的办吧。');
    const after = await trace();
    assert.equal(after.calls.length, before.calls.length + 1);
    const { data, outputSchema } = after.calls.at(-1);
    assert.deepEqual(
      data.options.map((o) => o.id),
      Object.keys(expected),
    );
    for (const o of data.options) {
      assert.equal(Object.hasOwn(o, 'route'), !!expected[o.id]);
      assert.equal(o.route, expected[o.id]);
    }
    assert.equal(outputSchema.type, 'object');
    assert.deepEqual(
      new Set(outputSchema.properties.branchId.enum),
      new Set([...Object.keys(expected), null]),
    );
    assert.deepEqual(data.gestures, [{ id: 'nod', label: '点头' }]);
    assert.deepEqual(new Set(outputSchema.properties.gestureId.enum), new Set(['nod', null]));
    if (!Object.hasOwn(expected, branchId)) {
      assert.deepEqual(after.speech, before.speech);
      assert.deepEqual(after.actions, before.actions);
    } else {
      assert.equal(after.speech.length, before.speech.length + 1);
      assert.equal(after.speech.at(-1), reply.line);
    }
  }
  const locked = { quit: undefined };
  await respond('via_b', { via_a: '暗房线', via_b: '前台线' });
  await state('接待处', 2);
  await pick('帮她整理');
  assert.deepEqual(await choices(), ['道别']);
  await respond('reveal', locked, 'nod');
  await state('汇合点', 3);
  await click('reset');
  await pick('去暗房');
  await pick('催她回来');
  await respond('reveal', locked);
  await state('汇合点', 2);
  await click('reset');
  await pick('去暗房');
  await pick('等她洗完');
  assert.deepEqual(await choices(), ['询问底片', '道别']);
  await respond('reveal', { reveal: '旧照线', quit: undefined }, 'nod');
  await state('失而复得', 3);
  assert.equal((await trace()).actions.at(-1), 'nod');
  const count = (await trace()).calls.length;
  await click('replay');
  await state('失而复得', 3);
  assert.equal((await trace()).calls.length, count);
  await click('reset');
  await pick('去前台');
  await pick('帮她整理');
  await respond('reveal', locked);
  await state('汇合点', 3);
  assert.deepEqual(await choices(), ['道别']);
});
