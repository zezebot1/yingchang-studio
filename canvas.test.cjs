'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
async function open(t, width = 1440, height = 900) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width, height }, offline: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  p.setDefaultTimeout(4000);
  await p.goto(pathToFileURL(path.join(__dirname, 'yingchang.html')).href);
  await p.waitForSelector('#node0');
  return p;
}
const click = (p, cmd) =>
  p
    .locator('[data-cmd="' + cmd + '"]:visible')
    .first()
    .click();
test('拖动输出端口连到共享结局，目录不重复，折叠章节不影响连线，撤销后恢复', async (t) => {
  const p = await open(t),
    from = await p.locator('#node0 .out').boundingBox(),
    to = await p.locator('#node3').boundingBox();
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await p.mouse.down();
  await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await p.mouse.up();
  assert.equal(await p.locator('#editForm [name=to]').inputValue(), 'listen');
  await p.fill('#editForm [name=name]', '直达结局');
  await p.fill('#editForm [name=line]', '我愿意。');
  await p.click('#editForm button[type=submit]');
  assert.equal(await p.locator('.edgeTag').count(), 7);
  const groups = p.locator('#results .outlineGroup');
  const rows = p.locator('#results .sceneItem[data-index]:visible');
  assert.equal(await groups.count(), 3);
  assert.equal(await rows.count(), 6);
  assert.equal(await p.locator('#results .sceneItem[data-index="3"]').count(), 1);
  assert.doesNotMatch(await p.locator('#results').innerText(), /引用|分支层级/);
  await groups.last().locator('.chapterFold').click();
  assert.deepEqual(await rows.evaluateAll((items) => items.map((el) => Number(el.dataset.index))), [0, 1, 2]);
  assert.equal(await p.locator('.edgeTag').count(), 7);
  await groups.last().locator('.chapterFold').click();
  assert.equal(await rows.count(), 6);
  await click(p, 'backward');
  assert.equal(await p.locator('.edgeTag').count(), 6);
  assert.equal(await rows.count(), 6);
});
test('手机全图可见并能开启场景属性', async (t) => {
  const p = await open(t, 390, 844);
  for (const card of await p.locator('.sceneCard').all()) {
    const box = await card.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 100 && box.y + box.height <= 770);
  }
  await p.locator('#node1').click();
  assert.equal(await p.locator('#props [data-field=name]').inputValue(), '别挂电话');
  await p.locator('#props [data-cmd=right]').click();
  await click(p, 'more');
  await click(p, 'fit');
  assert.equal(await p.locator('.sceneCard').count(), 6);
});
test('给场景上传 PNG，刷新后能在独立试玩页读取分镜', async (t) => {
  const p = await open(t);
  const buffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  await click(p, 'picture');
  await p.setInputFiles('#imageFile', { name: 'frame.png', mimeType: 'image/png', buffer });
  await p.waitForSelector('#node0 .personal img');
  await p.locator('#autosave').filter({ hasText: '已保存' }).waitFor();
  await p.reload();
  await p.waitForSelector('#node0 .personal img');
  await click(p, 'output');
  const [d] = await Promise.all([p.waitForEvent('download'), click(p, 'player')]);
  const html = await require('node:fs/promises').readFile(await d.path(), 'utf8');
  const play = await p.context().newPage();
  await play.setContent(html);
  assert.equal(
    await play.locator('#art img').getAttribute('src'),
    'data:image/png;base64,' + buffer.toString('base64'),
  );
});
test('长剧本可导航至末场并完整缩放', async (t) => {
  const p = await open(t);
  await click(p, 'import');
  const raw = Array.from(
    { length: 48 },
    (_, i) => (i === 47 ? '结局 ' : '场次 ' + (i + 1) + ' ') + '车站' + i + '\n站长：你走到了车站' + i + '。',
  ).join('\n\n');
  await p.fill('#imp-text', '角色：站长\n' + raw);
  await p.click('[data-imp=run]');
  await p.click('[data-imp=apply]');
  const end = p.locator('.sceneItem').last();
  await end.click();
  const n = await p.locator('.chosenCard').boundingBox();
  assert.ok(n.x > 180 && n.x + n.width < 1150);
  assert.ok((await p.locator('.sceneCard').count()) >= 48);
  await click(p, 'fit');
  const last = await p.locator('.sceneCard').last().boundingBox();
  assert.ok(last.x + last.width < 1150);
});
