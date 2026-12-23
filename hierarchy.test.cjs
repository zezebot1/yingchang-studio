'use strict';

// node --test hierarchy.test.cjs 或 node hierarchy.test.cjs <工作台路径>
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const season = require('./season-story.json');
const url = pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname, 'yingchang.html'))).href;
const expected = season.chapters.map((chapter) => ({
  title: chapter.title,
  rows: season.nodes.flatMap((node, i) => (node.chapterId === chapter.id ? [i] : [])),
}));
const rowIDs = expected.flatMap((c) => c.rows);
const edges = season.nodes.reduce((sum, node) => sum + node.branches.length, 0);
const command = (p, name) =>
  p
    .locator('button[data-cmd="' + name + '"]:visible')
    .first()
    .click();
const group = (p, i) => p.locator('#results .outlineGroup').nth(i);
const entry = (p, i) => p.locator('#results .sceneItem[data-index="' + i + '"]');
const listed = (p) =>
  p
    .locator('#results .sceneItem[data-index]:visible')
    .evaluateAll((items) => items.map((el) => Number(el.dataset.index)));

let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
});

async function open(t, width = 1440, height = 900) {
  const context = await browser.newContext({ offline: true, viewport: { width, height }, locale: 'zh-CN' });
  const p = await context.newPage(),
    errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], '离线操作不得联网或出现未处理的脚本异常');
  });
  p.setDefaultTimeout(5000);
  await p.goto(url);
  await p.locator('#node0').waitFor();
  await command(p, 'chapters');
  await command(p, 'longStory');
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await p.locator('#node12').waitFor({ state: 'attached' });
  assert.equal(await p.locator('.sceneCard').count(), 13);
  assert.equal(await p.locator('.edgeTag').count(), edges);
  return p;
}

async function verifyOutline(p) {
  assert.equal(await p.locator('#results .outlineGroup').count(), 6);
  assert.equal(await p.locator('#results .sceneItem').count(), 13);
  assert.deepEqual(await listed(p), rowIDs, '每个场景只应出现在它所属的章节');
  assert.equal(await p.locator('#results .treeLine,#results [data-cmd=outlineTree]').count(), 0);
  assert.doesNotMatch(await p.locator('#results').innerText(), /引用|分支层级/);
  const rows = await p.locator('#results .outlineGroup').evaluateAll((groups) =>
    groups.map((el) => ({
      title: el.querySelector('.chapterJump').innerText,
      hasFold: !!el.querySelector('.chapterFold'),
      items: [...el.querySelectorAll('.sceneItem')].map((item) => ({
        index: Number(item.dataset.index),
        text: item.innerText,
        left: item.getBoundingClientRect().left,
        indent: (item.querySelector('b') || item).getBoundingClientRect().left,
      })),
    })),
  );
  for (const [i, chapter] of rows.entries()) {
    const name = expected[i].title;
    assert.ok(chapter.title.includes(name), '章节标题错误，期望 ' + name);
    assert.ok(chapter.hasFold, name + ' 缺少章节折叠按钮');
    assert.deepEqual(
      chapter.items.map((item) => item.index),
      expected[i].rows,
      name + ' 中的场次不正确',
    );
    for (const item of chapter.items) {
      assert.ok(item.text.includes(season.nodes[item.index].name), '场景文本与原稿不符');
      assert.ok(Math.abs(item.left - chapter.items[0].left) < 1, name + ' 的场景行应平级');
      assert.ok(Math.abs(item.indent - chapter.items[0].indent) < 1, name + ' 的场景名不应按分支深度缩进');
    }
  }
}

async function selected(p, number) {
  assert.equal(await p.locator('.sceneCard.chosenCard').getAttribute('id'), 'node' + number);
  assert.equal(await p.locator('#results .sceneItem.current').getAttribute('data-index'), String(number));
  assert.equal(await p.locator('#props [data-field=name]').inputValue(), season.nodes[number].name);
}

async function withinCanvas(p, number) {
  const card = await p.locator('#node' + number).boundingBox();
  const canvas = await p.locator('#space').boundingBox();
  assert.ok(card && card.width > 0 && card.height > 0);
  assert.ok(
    card.x >= canvas.x - 1 && card.x + card.width <= canvas.x + canvas.width + 1,
    '场景 ' + number + ' 超出画布左右边界',
  );
  assert.ok(
    card.y >= canvas.y - 1 && card.y + card.height <= canvas.y + canvas.height + 1,
    '场景 ' + number + ' 超出画布上下边界',
  );
}

async function verifyLayout(p, phone) {
  const boxes = await p.locator('.sceneCard').evaluateAll((cards) =>
    Object.fromEntries(
      cards.map((card) => {
        const { left, top, width, height } = card.getBoundingClientRect();
        return [card.dataset.index, { left, top, width, height }];
      }),
    ),
  );
  const major = phone ? 'top' : 'left',
    minor = phone ? 'left' : 'top';
  const span = phone ? 'width' : 'height',
    depth = phone ? 'height' : 'width';
  let chapterEnd = -Infinity;
  for (const { title, rows } of expected) {
    const cards = rows.map((i) => boxes[i]);
    const start = cards[0][major];
    assert.ok(start >= chapterEnd - 1, '章节未按顺序排列，或章节间发生遮挡 ' + title);
    chapterEnd = start + cards[0][depth];
    let edge = -Infinity;
    for (const card of cards.sort((a, b) => a[minor] - b[minor])) {
      assert.ok(Math.abs(card[major] - start) < 1, title + ' 中各场的 ' + major + ' 应一致');
      assert.ok(card[minor] >= edge - 1, title + ' 章内节点互相遮挡');
      edge = card[minor] + card[span];
    }
  }
  assert.equal(await p.locator('.edgeTag').count(), edges);
  assert.equal(await p.locator('.sceneCard:not(.muted)').count(), season.nodes.length);
}

test('六章目录分组。共享场景只出现一次，折叠一章不影响其他场次或剧情连线', async (t) => {
  const p = await open(t);
  const first = await p.locator('.sceneCard:visible').evaluateAll((cards) =>
    cards.map((card) => ({
      id: card.id,
      rect: card.getBoundingClientRect().toJSON(),
    })),
  );
  assert.deepEqual(
    first.map((card) => card.id),
    ['node0', 'node1'],
    '长篇打开时仅展示第一章',
  );
  const [a, b] = first.map((card) => card.rect);
  assert.ok(
    Math.abs(a.top - b.top) < 1 && Math.abs(a.height - b.height) < 1 && a.right <= b.left,
    '第一章的两个场景应等高并沿水平方向排列',
  );
  await verifyOutline(p);
  await group(p, 3).locator('.chapterFold').click();
  assert.deepEqual(
    await listed(p),
    rowIDs.filter((i) => !expected[3].rows.includes(i)),
  );
  assert.equal(await p.locator('#results .chapterJump:visible').count(), 6);
  assert.equal(await p.locator('.sceneCard').count(), 13);
  assert.equal(await p.locator('.edgeTag').count(), edges);
  await group(p, 3).locator('.chapterFold').click();
  await verifyOutline(p);
  await command(p, 'toggleChapters');
  assert.deepEqual(await listed(p), []);
  assert.equal(await p.locator('#results .chapterFold[aria-expanded="false"]').count(), 6);
  await p.locator('#search').fill('隔着雨');
  assert.deepEqual(await listed(p), expected[2].rows, '搜索应显示折叠章节中的结果');
  await p.locator('#search').clear();
  assert.deepEqual(await listed(p), [], '清空查询应恢复先前的折叠状态');
  await command(p, 'toggleChapters');
  await verifyOutline(p);
});

test('搜索章名展示整章，搜场名只展示命中项，输入空格或清空恢复全目录', async (t) => {
  const p = await open(t);
  const search = p.locator('#search');
  await search.fill('隔着雨');
  assert.deepEqual(await listed(p), expected[2].rows);
  await search.fill('   ');
  await verifyOutline(p);
  await search.fill('第三十六张');
  assert.deepEqual(await listed(p), [8]);
  await entry(p, 8).click();
  await selected(p, 8);
  await withinCanvas(p, 8);
  await search.fill('找不到的章节名_000');
  assert.deepEqual(await listed(p), []);
  await search.clear();
  await verifyOutline(p);
  await selected(p, 8);
});

test('左栏、章标题、画布和属性面板相互定位，返回全剧后保持场景唯一', async (t) => {
  const p = await open(t);
  await group(p, 2).locator('.chapterJump').click();
  await selected(p, 4);
  await withinCanvas(p, 4);
  await p.locator('#node5').click();
  await selected(p, 5);
  await p.locator('#props .sceneJump[data-index="6"]').click();
  await selected(p, 6);
  assert.equal(
    await p.locator('#props .sceneJump[data-index="4"],#props .sceneJump[data-index="5"]').count(),
    2,
    '汇合节点要保留两处来源，同时在目录里只出现一次',
  );
  assert.equal(await entry(p, 6).count(), 1);
  await p.locator('#props .sceneJump[data-index="4"]').click();
  await selected(p, 4);
  await command(p, 'allCh');
  await entry(p, 12).click();
  await selected(p, 12);
  await withinCanvas(p, 12);
  await command(p, 'fit');
  await p.locator('#node6').click();
  await selected(p, 6);
  await verifyOutline(p);
  await verifyLayout(p, false);
});

test('跨章汇合的来路一一可查，三个结局均能从第五章卡片直达', async (t) => {
  const p = await open(t);
  await group(p, 3).locator('.chapterJump').click();
  const toConfide = p.locator('.crossScene [data-cmd=jumpScene][data-index="4"]');
  await toConfide.click();
  await selected(p, 4);
  await group(p, 4).locator('.chapterJump').click();
  await command(p, 'moreLinks');
  const targets = p.locator('#dialog .sceneJump');
  assert.deepEqual(
    await targets.evaluateAll((items) => items.map((el) => Number(el.dataset.index))),
    [10, 11, 12],
  );
  await targets.last().click();
  await selected(p, 12);
  assert.equal(await p.locator('.sceneCard:visible').count(), 3);
  await command(p, 'toggleChapters');
  assert.deepEqual(await listed(p), []);
  await p.fill('#search', '先约好');
  assert.ok((await listed(p)).includes(6));
  await p.fill('#search', '');
  assert.deepEqual(await listed(p), []);
  await command(p, 'toggleChapters');
  await verifyOutline(p);
});

test('整剧布局在桌面按章分列，手机按章分行，切换屏宽后节点与分支完整', async (t) => {
  const p = await open(t, 390, 844);
  await command(p, 'allCh');
  await command(p, 'fit');
  await verifyLayout(p, true);
  await withinCanvas(p, 0);
  await withinCanvas(p, 12);
  await command(p, 'left');
  await verifyOutline(p);
  await entry(p, 9).click();
  await withinCanvas(p, 9);
  assert.equal(await p.locator('.sceneCard.chosenCard').getAttribute('id'), 'node9');
  await p.locator('#node9').click();
  await p.locator('#props').waitFor();
  await selected(p, 9);
  await p.setViewportSize({ width: 1440, height: 920 });
  await p.locator('#outline').waitFor();
  await command(p, 'fit');
  await verifyLayout(p, false);
  await verifyOutline(p);
  await p.setViewportSize({ width: 360, height: 740 });
  await p.locator('#outline').waitFor({ state: 'hidden' });
  await command(p, 'fit');
  await verifyLayout(p, true);
  assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true);
});
