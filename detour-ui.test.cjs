'use strict';

// 真实离线工作台。测试替身只模拟公司的对话、说话和动作接口。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const html =
  process.env.YING_FILE ||
  process.argv[2] ||
  [path.join(__dirname, 'yingchang.html'), path.join(__dirname, '..', 'yingchang.html')].find(fs.existsSync);
const project = structuredClone(require('./story.json'));
const start = project.nodes[0];
const next = project.nodes.find((n) => n.id === 'stay');
Object.assign(start, { mode: 'free', pulse: 'trust', goal: '决定要不要听完磁带。' });
project.variables = [{ id: 'trust', name: '信任', initial: 3 }];
Object.assign(
  start.branches.find((b) => b.id === 'care'),
  {
    gate: { key: 'trust', min: 4 },
    effect: { key: 'trust', delta: 2 },
  },
);
project.actions.push({
  id: 'nod',
  label: '轻轻点头',
  from: start.pose,
  to: start.pose,
  shot: 'face',
  use: 'gesture',
  ms: 900,
});
const idea = '先别按播放。要不要把我们各自记得的最后一句话写在两张纸上？';
const title = '两张纸条';
const aim = '先用纸条核对彼此的记忆。';
function answer(step, beat, line, extra = {}) {
  return {
    line,
    emotion: '期待',
    reason: '核对记忆',
    branchId: null,
    delta: 0,
    detour: { step, title, aim, beat },
    ...extra,
  };
}
const open = answer('open', '姐姐同意各写一句。', '那我先写。写完一起翻开，好不好？', {
  gestureId: 'nod',
  delta: 1,
});
const second = answer('continue', '姐姐想起了半句话。', '我记得他说的是路上慢点。你呢？', { delta: 1 });
const third = answer('continue', '两人只差最后一个字。', '你写的是慢走？这倒像他的口气。');
const close = answer('return', '决定一起核对磁带。', '纸条先收好。现在，陪我听一遍吧。');

let browser;
before(async () => {
  assert.ok(html && fs.existsSync(html), '需要已构建的 yingchang.html');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => browser?.close());

function install() {
  const trace = (window.trace = { requests: [], speech: [], gestures: [], aborted: [] });
  async function pause(where, signal) {
    if (window.hold !== where) return;
    signal.addEventListener('abort', () => trace.aborted.push(where), { once: true });
    await new Promise((resolve) => {
      window.release = resolve;
    });
  }
  window.sevenBridge = {
    mount() {},
    async perform(data, signal) {
      trace.requests.push(structuredClone(data));
      const reply = window.reply;
      await pause('request', signal);
      return reply;
    },
    async speak({ line }) {
      trace.speech.push(line);
    },
    async act({ action }, signal) {
      trace.gestures.push(action.id);
      if (window.hold === 'reject') throw Error('模拟动作失败');
      await pause('action', signal);
    },
  };
}

async function fixture(t, mobile = false) {
  const p = await browser.newPage({
    offline: true,
    locale: 'zh-CN',
    hasTouch: mobile,
    isMobile: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
  });
  const errors = [];
  p.setDefaultTimeout(5500);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/i.test(r.url())) errors.push(r.url());
  });
  t.after(async () => {
    await p.close();
    assert.deepEqual(errors, []);
  });
  const click = (cmd) =>
    p
      .locator('button[data-cmd="' + cmd + '"]:visible')
      .first()
      .click();
  const idle = () => p.locator('#say').waitFor();
  const trace = () => p.evaluate(() => window.trace);
  async function state(value, turn = 0, scene = start) {
    await idle();
    assert.ok((await p.innerText('#chapter')).includes(scene.name));
    assert.equal(await p.getAttribute('.worldMonitor .stat progress', 'value'), String(value));
    const status = p.locator('#detourStatus');
    assert.equal(await status.count(), turn ? 1 : 0);
    if (!turn) return;
    assert.equal(await status.getAttribute('data-turn'), String(turn));
    const text = await status.innerText();
    assert.ok(text.includes(title));
    assert.match(text, turn === 3 ? /收束/ : new RegExp('第\\s*' + turn + '\\s*轮'));
    assert.ok(await status.locator('[data-cmd=returnStory]').isVisible());
  }
  async function send(input, reply, hold = '') {
    const count = (await trace()).requests.length;
    await p.evaluate(
      ({ reply, hold }) => {
        Object.assign(window, { reply, hold, release: undefined });
      },
      { reply, hold },
    );
    if (input === null) await click('returnStory');
    else {
      await p.fill('#say', input);
      await p.press('#say', 'Enter');
    }
    await p.waitForFunction((n) => window.trace.requests.length > n, count);
    if (hold === 'action' || hold === 'request')
      await p.waitForFunction(() => typeof window.release === 'function');
    else await idle();
    const { requests } = await trace();
    assert.equal(requests.length, count + 1);
    const request = requests.at(-1);
    if (input !== null) assert.equal(request.input, input);
    return request;
  }
  await p.addInitScript(install);
  await p.goto(pathToFileURL(path.resolve(html)).href);
  await p.locator('#node0').waitFor();
  await click('library');
  await p.setInputFiles('#upload', {
    name: 'detour.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await click('liveConfig');
  assert.equal(await p.inputValue('#liveRoute'), 'bridge');
  await p.click('#editForm button[type=submit]');
  await click('stage');
  await state(3);
  return { p, click, trace, send, state };
}

function progress(data, turn, previous) {
  assert.deepEqual(data.detour, {
    phase: turn === 0 ? 'available' : turn === 3 ? 'closing' : 'active',
    turn,
    title: previous ? title : '',
    aim: previous ? aim : '',
    beat: previous?.detour.beat || '',
    returnTo: start.name + ' · ' + start.goal,
  });
}

test('剧本外的第三种办法开启支线，三轮后必须收束，选择真实出口后能逐步回退', async (t) => {
  const { p, click, trace, send, state } = await fixture(t);
  assert.equal(JSON.stringify(project).includes('纸条'), false);
  const initial = await send(idea, open);
  progress(initial, 0);
  assert.ok(!initial.options.some((b) => b.id === 'care'));
  assert.deepEqual((await trace()).gestures, ['nod']);
  await state(4, 1);
  assert.equal(await p.innerText('.subtitle div'), open.line);
  const detail = p.locator('#detourStatus details');
  await detail.locator('summary').click();
  const text = await detail.innerText();
  for (const s of [open.detour.beat, aim, start.name]) assert.ok(text.includes(s), s);
  const first = await send('一起翻吧。你记得他说了什么？', second);
  progress(first, 1, open);
  assert.ok(first.options.some((b) => b.id === 'care'));
  assert.equal(first.history.at(-1).line, open.line);
  await state(5, 2);
  progress(await send('慢走吧，路上小心。', third), 2, second);
  await state(5, 3);
  const prior = await trace();
  progress(await send('还有一句呢？', second), 3, third);
  assert.deepEqual((await trace()).speech, prior.speech);
  await state(5, 3);
  await click('undo'); // 移除被拒绝的那轮
  const back = await send('我陪你听。', { ...close, branchId: 'care' });
  progress(back, 3, third);
  assert.equal(back.history.length, 3);
  await state(7, 0, next);
  assert.deepEqual((await trace()).speech, [open.line, second.line, third.line, close.line]);
  for (const [value, turn] of [
    [5, 3],
    [5, 2],
    [4, 1],
    [3, 0],
  ]) {
    await click('undo');
    await state(value, turn);
  }
});

test('手机上可以主动收束，过渡句不允许改状态、选动作或带出场，原有选项仍能直接选择', async (t) => {
  const { p, click, trace, send, state } = await fixture(t, true);
  await send(idea, open);
  await state(4, 1);
  const back = await send(null, close);
  progress(back, 3, open);
  assert.deepEqual(back.options, []);
  assert.equal(back.pulse, '');
  assert.equal(back.gestures, undefined);
  await state(4);
  assert.equal((await trace()).speech.at(-1), close.line);
  await click('undo');
  await state(4, 1);
  const hints = p.locator('#console .hints:not([open]) summary');
  if (await hints.count()) await hints.click();
  const care = start.branches.find((b) => b.id === 'care');
  await p.locator('#console .suggest').getByText(care.example, { exact: true }).click();
  await state(6, 0, next);
  assert.equal((await trace()).requests.length, 2);
  await click('undo');
  await state(4, 1);
  await click('reset');
  await state(3);
});

test('越权开线、动作失败和打断不改变进度，迟到回复不影响下一次演出', async (t) => {
  const { p, click, trace, send, state } = await fixture(t);
  await send(idea, { ...open, delta: 0, branchId: 'proof' });
  assert.deepEqual((await trace()).speech, []);
  await state(3);
  await send(idea, open, 'reject');
  await state(3);
  const again = await send(idea, open, 'action');
  progress(again, 0);
  assert.deepEqual(again.history, []);
  assert.equal(await p.locator('#detourStatus').count(), 0);
  await click('cancel');
  await p.evaluate(() => window.release());
  await state(3);
  assert.equal(await p.inputValue('#say'), idea);
  const accepted = await send(idea, open);
  progress(accepted, 0);
  assert.deepEqual(accepted.history, []);
  await state(4, 1);
  await send(null, close, 'request');
  await click('cancel');
  await p.evaluate(() => window.release());
  await state(4, 1);
  const after = await trace();
  assert.deepEqual(after.aborted, ['action', 'request']);
  assert.equal(after.speech.includes(close.line), false);
  assert.match(await p.innerText('#detourStatus'), /直接回到主线/);
  await click('returnStory');
  await state(4);
  assert.equal((await trace()).requests.length, after.requests.length);
  await click('undo');
  await state(4, 1);
  const retry = await send('我写好了。', second);
  progress(retry, 1, open);
  assert.deepEqual(
    retry.history.map((r) => r.input),
    [idea],
  );
  await state(5, 2);
});
