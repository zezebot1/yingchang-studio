'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const check = require('./schema.js');
const runtime = require('./story-runtime.js');
const { html } = require('./player.js');

const clue = 'room_7';
const branch = (id, name, to, extra = {}) => ({
  id,
  name,
  example: name,
  keywords: name,
  to,
  actionId: '',
  line: '好。',
  emotion: '平静',
  ...extra,
});
function example() {
  return {
    version: 1,
    title: '遗失的钥匙',
    actor: '林秋',
    actorId: 'qiu',
    setup: '有人忘了带走一封信。',
    variables: [{ id: 'trust', name: '信任', initial: 3 }],
    actions: [{ id: 'search', label: '翻开相册', from: '站', to: '站', shot: 'face', ms: 1100 }],
    nodes: [
      {
        id: 'hall',
        name: '客厅',
        line: '你想先去哪？',
        pose: '站',
        mode: 'guided',
        ending: false,
        branches: [
          branch('tell', '说出真相', 'truth', { requires: clue, gate: { key: 'trust', min: 4 } }),
          branch('ask', '询问照片', 'leave', { requires: clue }),
          branch('look', '寻找线索', clue, { actionId: 'search' }),
          branch('calm', '安抚她', 'hall', { effect: { key: 'trust', delta: 1 } }),
          branch('quit', '离开', 'leave'),
        ],
      },
      {
        id: clue,
        name: '书房',
        route: '旧照片',
        line: '原来你也在照片里。',
        pose: '站',
        ending: false,
        branches: [branch('back', '回到客厅', 'hall', { requires: 'hall' }), branch('quit', '离开', 'leave')],
      },
      { id: 'truth', name: '相认', line: '我想起来了。', pose: '站', ending: true, branches: [] },
      { id: 'leave', name: '告别', line: '下次见。', pose: '站', ending: true, branches: [] },
    ],
  };
}

test('支线名称按字符计数，前置场景必须有效，可与数值门槛叠加，仍需一个无条件出口', () => {
  const p = example();
  const before = structuredClone(p);
  assert.deepEqual(check(p), []);
  assert.deepEqual(p, before);
  p.nodes[1].route = '🔑'.repeat(60);
  assert.deepEqual(check(p), []);
  for (const route of ['', '   ', 2, null, false, {}, '字'.repeat(61), '🔑'.repeat(61)]) {
    const q = example();
    q.nodes[1].route = route;
    assert.match(check(q).join(), /支线名称/);
  }
  for (const requires of ['', ' ', 'room 7', 1, false, [], null, 'unknown', 'hall', 'truth']) {
    const q = example();
    q.nodes[0].branches[0].requires = requires;
    assert.match(check(q).join(), /前置场景/);
    assert.throws(() => html(q), /前置场景/);
  }
  p.nodes[1].branches[1].gate = { key: 'trust', min: 0 };
  assert.match(check(p).join(), /无条件分支/);
  delete p.nodes[1].branches[1].gate;
  p.nodes[1].branches[1].requires = 'hall';
  assert.match(check(p).join(), /无条件分支/);
});

test('条件过滤和实际演出都必须满足到访与数值要求，模型回复不能自行声明到访', () => {
  const p = example();
  const [both, onlyVisit] = p.nodes[0].branches;
  const seen = new Set(['hall', clue]);
  const world = { trust: 4 };
  const proposal = { branchId: both.id, delta: 0, line: '我知道了。', emotion: '平静' };
  const plan = (visited, state = world, r = proposal) =>
    runtime.plan(p, 0, state, both.id, r, undefined, visited);
  for (const visited of [undefined, null, [clue], { has: () => true }, new Set(), new Set(['hall'])]) {
    assert.equal(runtime.allowed(onlyVisit, world, visited), false);
    assert.equal(runtime.allowed(both, world, visited), false);
    assert.throws(() => plan(visited), /条件/);
    assert.throws(() => plan(visited, world, null), /条件/);
  }
  assert.equal(runtime.allowed(onlyVisit, { trust: 0 }, seen), true);
  assert.equal(runtime.allowed(both, { trust: 3 }, seen), false);
  assert.throws(() => plan(seen, { trust: 3 }), /条件/);
  assert.throws(() => plan(undefined, world, { ...proposal, visited: [clue] }), /字段/);
  assert.equal(runtime.allowed(both, world, seen), true);
  assert.equal(plan(seen).dest, 2);
  assert.deepEqual([...seen], ['hall', clue]);
  for (const id of ['unknown', 'truth', 'hall']) {
    both.requires = id;
    assert.throws(() => plan(new Set([id])), /前置场景/);
  }
});

// 离线加载导出的独立试玩页。仅拦截页面自身的地址，为真实 localStorage 提供稳定来源。
async function open(t) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  const p = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(5500);
  const url = 'https://player.invalid/route';
  const body = html(example());
  assert.ok(body.includes(runtime.allowed.toString()));
  assert.doesNotMatch(body, /room_7|旧照片/);
  await p.route(url, (route) => route.fulfill({ body, contentType: 'text/html;charset=utf-8' }));
  const time = Date.UTC(2026, 0, 1);
  await p.clock.install({ time: new Date(time) });
  await p.clock.pauseAt(new Date(time + 60000));
  await p.goto(url);
  const options = () => p.locator('#choices button').allTextContents();
  const pick = async (name) => {
    await p.locator('#choices').getByText(name, { exact: true }).click();
    await p.clock.runFor(3200);
  };
  const say = async (text) => {
    await p.fill('#say', text);
    await p.press('#say', 'Enter');
    await p.clock.runFor(4000);
  };
  return { p, pick, say, options };
}

const initial = ['寻找线索', '安抚她', '离开'];
test('独立试玩只在动作完成后记到访，隐藏未解锁的选项和关键词，重玩清空路线', async (t) => {
  const { p, pick, say, options } = await open(t);
  assert.deepEqual(await options(), initial);
  await pick('安抚她');
  await p.locator('#choices').getByText('寻找线索', { exact: true }).click();
  await p.clock.runFor(1600);
  assert.equal(await p.getAttribute('body', 'data-phase'), 'motion');
  await p.click('#cancel');
  await p.clock.runFor(5000);
  assert.deepEqual(await options(), initial);
  for (const input of ['询问照片', '我想说出真相']) {
    await say(input);
    assert.match(await p.textContent('#line'), /没太听明白/);
    assert.equal(await p.textContent('#chapter'), '客厅');
  }
  await pick('寻找线索');
  assert.deepEqual(await options(), ['回到客厅', '离开']);
  await pick('回到客厅');
  assert.deepEqual(await options(), ['说出真相', '询问照片', ...initial]);
  await say('我想说出真相');
  assert.equal(await p.textContent('#chapter'), '相认');
  await p.click('#restart');
  assert.deepEqual(await options(), initial);
});

test('存档重算支线到访，撤销重复访问保留第一次记录，伪造跳过前置场景或数值不足的路径无法恢复', async (t) => {
  const { p, pick, options } = await open(t);
  const visited = ['询问照片', ...initial];
  for (let i = 0; i < 2; i++) {
    await pick('寻找线索');
    await pick('回到客厅');
    assert.deepEqual(await options(), visited);
  }
  await p.click('#save');
  const [[key, data]] = await p.evaluate(() => Object.entries(localStorage));
  assert.deepEqual(JSON.parse(data), [2, 0, 2, 0]);
  await p.reload();
  assert.deepEqual(await options(), initial);
  await p.click('#resume');
  assert.deepEqual(await options(), visited);
  for (const expected of [visited, initial]) {
    await p.click('#back');
    await p.click('#back');
    assert.deepEqual(await options(), expected);
  }
  await p.click('#resume');
  await pick('安抚她');
  await pick('说出真相');
  await p.click('#save');
  await p.reload();
  await p.click('#resume');
  assert.equal(await p.textContent('#chapter'), '相认');
  await p.click('#again');
  assert.equal(await p.evaluate(() => localStorage.length), 0);
  for (const trail of [[1], [3, 0], [2, 0, 0]]) {
    await p.evaluate(([k, path]) => localStorage.setItem(k, JSON.stringify(path)), [key, trail]);
    await p.reload();
    assert.equal(await p.isVisible('#resume'), false);
    assert.deepEqual(await options(), initial);
  }
});
