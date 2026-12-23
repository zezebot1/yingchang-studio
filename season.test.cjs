'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  { chromium } = require('playwright-core'),
  { pathToFileURL } = require('node:url'),
  path = require('node:path');
const check = require('./schema.js'),
  long = require('./season-story.json');
async function setup(t) {
  const b = await chromium.launch({ channel: 'chrome' }),
    p = await b.newPage({ viewport: { width: 1366, height: 768 }, offline: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await b.close();
    assert.deepEqual(errors, []);
  });
  p.setDefaultTimeout(3800);
  await p.goto(pathToFileURL(path.join(__dirname, 'yingchang.html')).href);
  await p.waitForSelector('#node0');
  const cmd = (name, i = 0) =>
    p
      .locator('[data-cmd="' + name + '"]:visible')
      .nth(i)
      .click();
  const set = (k, v) => p.fill('#editForm [name="' + k + '"]', v);
  const submit = () => p.locator('#editForm button[type=submit]').click();
  return { p, cmd, set, submit };
}
test('新增章节、迁移已有场景、建立跨章门槛，刷新后恢复', async (t) => {
  const { p, cmd, set, submit } = await setup(t);
  await cmd('chapters');
  await p.locator('#dialog [data-cmd=addChapter]').click();
  await set('title', '新的约定');
  await set('goal', '约个时间');
  await p.check('[name=move_5]');
  await submit();
  await p.locator('#chapters .actName.on').filter({ hasText: '新的约定' }).waitFor();
  await cmd('variables');
  await cmd('variableEdit', 1);
  await set('name', '共鸣');
  await set('initial', '5');
  await submit();
  await p.keyboard.press('Escape');
  await cmd('allCh');
  await p.locator('#node0').click();
  await p.locator('#props .pathItem').first().click();
  if (await p.locator('details.gateBox:not([open])').count()) await p.click('details.gateBox summary');
  await p.selectOption('[name=gateKey]', { label: '共鸣' });
  await set('min', '7');
  await submit();
  await p.locator('#autosave').filter({ hasText: '已保存' }).waitFor();
  await p.reload();
  await p.locator('#node0').waitFor();
  assert.equal(await p.locator('#chapters .actName').count(), 4);
  assert.match(await p.locator('#props .pathItem').first().innerText(), /共鸣 ≥ 7/);
  await cmd('stage');
  assert.equal(await p.locator('.suggest button').count(), 1);
  await cmd('tryState');
  await set('v1', '8');
  await submit();
  assert.equal(await p.locator('.suggest button').count(), 2);
});
test('六章目录、开放场景、可达性预检、全剧结局', async (t) => {
  const { p, cmd } = await setup(t);
  await cmd('chapters');
  await cmd('longStory');
  assert.equal(await p.locator('#chapters .actName').count(), 6);
  assert.equal(await p.locator('.sceneCard').count(), 13);
  await cmd('chapters');
  assert.equal(await p.locator('.board .chItem').count(), 6);
  await p.locator('.board .chOpen').nth(2).click();
  assert.equal(await p.locator('.sceneCard:not(.muted)').count(), 2);
  await cmd('validate');
  assert.equal(await p.locator('.reach .ok').count(), 3);
  await p.keyboard.press('Escape');
  await cmd('allCh');
  await cmd('fit');
  assert.equal(await p.locator('.sceneCard:not(.muted)').count(), 13);
});
test('长篇稿的所有既定路线均经过六章，汇合时仍存在不同的信任值', () => {
  assert.deepEqual(check(long), []);
  const by = new Map(long.nodes.map((n) => [n.id, n])),
    ends = new Set(),
    rules = new Set();
  function play(n, trust, chs, depth) {
    assert.ok(depth < 20);
    const trail = new Set([...chs, n.chapterId]);
    if (n.id === 'rules') rules.add(trust);
    if (n.ending) {
      assert.equal(trail.size, 6);
      ends.add(n.id);
      return;
    }
    const valid = n.branches.filter((b) => !b.gate || trust >= b.gate.min);
    assert.ok(valid.length);
    for (const b of valid)
      play(by.get(b.to), Math.max(0, Math.min(10, trust + (b.effect?.delta || 0))), trail, depth + 1);
  }
  play(long.nodes[0], 3, [], 0);
  assert.equal(ends.size, 3);
  assert.ok(rules.size > 1);
});
