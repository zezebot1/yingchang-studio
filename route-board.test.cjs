'use strict';

// node --test route-board.test.cjs 或 node route-board.test.cjs <工作台路径>
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const sample = require('./routes-story.json');

const html = process.env.YING_FILE || process.argv[2] || path.join(__dirname, 'yingchang.html');
const source = pathToFileURL(path.resolve(html)).href;
const indexOf = (id) => sample.nodes.findIndex((node) => node.id === id);
const scene = (id) => sample.nodes[indexOf(id)];
const button = (name) => 'button[data-rdo="' + name + '"]';
const board = (p) => p.locator('#routeBoard');
const field = (p, name) => p.locator('#editForm [name="' + name + '"]');
const submit = (p) => p.locator('#editForm button[type=submit]').click();
const selected = (p) => board(p).locator('.routeNode[aria-pressed=true]');
const card = (p, id) => board(p).locator('.routeNode[data-i="' + indexOf(id) + '"]');
const link = (p, id) =>
  board(p)
    .locator('.routeLink:visible')
    .filter({
      has: p.locator('[data-rdo=look][data-i="' + indexOf(id) + '"]'),
    });
const lane = (p, name) =>
  board(p)
    .locator('.routeLanes section')
    .filter({
      has: p.locator('.laneHead b').filter({ hasText: name }),
    });

let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
});

async function onScreen(locator) {
  await locator.waitFor();
  await locator.click({ trial: true });
  const reachable = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return (
      x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && el.contains(document.elementFromPoint(x, y))
    );
  });
  assert.ok(reachable, locator + ' 应在屏幕内且没有被遮挡');
}

async function expectFocus(p, name) {
  assert.equal(await board(p).locator('.routeFocus h3').innerText(), name);
  assert.equal(await selected(p).locator('b').innerText(), name);
}
async function close(p) {
  await p.keyboard.press('Escape');
  await p.locator('#dialog').waitFor({ state: 'hidden' });
}
async function chapter(p, id) {
  const c = sample.chapters.findIndex((ch) => ch.id === scene(id).chapterId);
  await p.selectOption('#routeChapter', String(c));
  await card(p, id).click();
  await expectFocus(p, scene(id).name);
}
async function trail(p) {
  const details = board(p).locator('.routeWays:has(ol)');
  await details.locator('summary').click();
  await details.locator('ol').waitFor();
  return details.locator('li').allInnerTexts();
}
async function samplePage(t, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'zh-CN',
    offline: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], '工作台离线操作不应尝试联网或出现脚本错误');
  });
  page.setDefaultTimeout(4500);
  await page.goto(source);
  await page.locator('#node0').waitFor();
  const launch = page.locator('.routesBtn');
  await onScreen(launch);
  await launch.click();
  const enter = board(page).locator('[data-cmd=routeSample]');
  await onScreen(enter);
  await enter.click();
  await expectFocus(page, sample.nodes[0].name);
  assert.equal(await page.locator('.sceneCard').count(), sample.nodes.length);
  return page;
}

test('章内分组逐场浏览，从前置场景跨章查看到访条件、状态门槛和可行路径', async (t) => {
  const p = await samplePage(t);
  for (const [i, ch] of sample.chapters.entries()) {
    await p.selectOption('#routeChapter', String(i));
    const current = sample.nodes.filter((node) => node.chapterId === ch.id);
    assert.equal(await board(p).locator('.routeNode').count(), current.length);
    for (const route of new Set(current.map((n) => n.route).filter(Boolean))) {
      const expected = current.filter((n) => n.route === route).map((n) => n.name);
      assert.deepEqual((await lane(p, route).locator('.routeNode b').allInnerTexts()).sort(), expected.sort());
    }
  }
  await chapter(p, 'label');
  await link(p, 'night_call').locator(button('look')).click();
  await expectFocus(p, scene('night_call').name);
  const gate = scene('night_call').branches.find((b) => b.to === 'fold');
  const condition = await link(p, gate.to).locator('small').innerText();
  assert.ok(condition.includes(scene(gate.requires).name));
  assert.ok(condition.includes(sample.variables.find((v) => v.id === gate.gate.key).name));
  await link(p, gate.to).locator(button('look')).click();
  await expectFocus(p, scene(gate.to).name);
  const way = await trail(p);
  assert.ok(way[0].includes(sample.nodes[0].name));
  assert.ok(way.some((step) => step.includes(scene(gate.requires).name)));
  assert.ok(way.at(-1).includes(scene(gate.to).name));
  const back = board(p).locator('.routeWays:has(.routeLink)');
  await back.locator('summary').click();
  await back.locator(button('editEdge')).click();
  assert.equal(await field(p, 'requires').inputValue(), gate.requires);
  assert.equal(await field(p, 'gateKey').inputValue(), gate.gate.key);
  assert.equal(await field(p, 'min').inputValue(), String(gate.gate.min));
  assert.equal(await field(p, 'to').inputValue(), gate.to);
});

async function fork(p, route, name, join) {
  const add = board(p).locator(button('new')).first();
  await onScreen(add);
  await add.click();
  await field(p, 'route').fill(route);
  await field(p, 'scene').fill(name);
  await field(p, 'intent').fill('我想重新冲一张照片。');
  await field(p, 'reply').fill('柜子里还留着底片。');
  await field(p, 'join').selectOption(join);
  assert.equal(await field(p, 'finalLine').isDisabled(), !!join);
}

test('支线接回已有场景，拒绝无法先到访的条件，创建可撤销和重做，刷新后保留条件与去向', async (t) => {
  const p = await samplePage(t);
  const route = '冲洗线';
  const name = '底片袋';
  const created = lane(p, route).locator('.routeNode');
  await chapter(p, 'night_call');
  await fork(p, route, name, 'after_click');
  await p.locator('#forkFields .gateBox summary').click();
  const choices = await field(p, 'requires')
    .locator('option')
    .evaluateAll((opts) => opts.map((o) => o.value));
  assert.ok(!choices.includes('night_call'));
  for (const n of sample.nodes.filter((n) => n.ending)) assert.ok(!choices.includes(n.id));
  await field(p, 'requires').selectOption('tomorrow');
  await submit(p);
  await p.locator('#formError:not(:empty)').waitFor();
  assert.equal(await p.locator('.sceneCard').count(), sample.nodes.length);
  await field(p, 'requires').selectOption('label');
  await submit(p);
  await expectFocus(p, name);
  assert.equal(await created.count(), 1);
  assert.equal(await link(p, 'after_click').count(), 1);
  assert.ok((await trail(p)).some((step) => step.includes(scene('label').name)));
  await close(p);
  await p.locator('[data-cmd=backward]').click();
  assert.equal(await p.locator('.sceneCard').count(), sample.nodes.length);
  assert.equal(await p.locator('.sceneCard').filter({ hasText: name }).count(), 0);
  await p.locator('[data-cmd=forward]').click();
  assert.equal(await p.locator('.sceneCard').count(), sample.nodes.length + 1);
  await p.locator('#autosave').filter({ hasText: '已保存' }).waitFor();
  await p.reload();
  await p.locator('#node0').waitFor();
  await p.locator('.routesBtn').click();
  await chapter(p, 'night_call');
  const newLink = board(p).locator('.routeLink:visible').filter({ hasText: name });
  assert.ok((await newLink.locator('small').innerText()).includes(scene('label').name));
  await newLink.locator(button('look')).click();
  await expectFocus(p, name);
  await link(p, 'after_click').locator(button('look')).click();
  await expectFocus(p, scene('after_click').name);
});

test('整条线改名与单场改归属互不混淆，撤销两次恢复原组及分支', async (t) => {
  const p = await samplePage(t);
  const old = scene('station').route;
  const other = scene('eighth').route;
  const renamed = '旧相册线';
  const groups = async (route) => lane(p, route).locator('.routeNode b').allInnerTexts();
  const original = await groups(old);
  const previous = await groups(other);
  assert.ok(original.length > 1);
  await lane(p, old).locator(button('rename')).click();
  assert.equal(await field(p, 'route').inputValue(), old);
  await field(p, 'route').fill(renamed);
  await submit(p);
  await board(p).waitFor();
  assert.deepEqual(await groups(old), []);
  assert.deepEqual(await groups(renamed), original);
  await card(p, 'label').click();
  await board(p).locator(button('assign')).click();
  assert.equal(await field(p, 'route').inputValue(), renamed);
  await field(p, 'route').fill(other);
  await submit(p);
  await expectFocus(p, scene('label').name);
  assert.deepEqual(await groups(renamed), [scene('station').name]);
  assert.deepEqual((await groups(other)).sort(), [...previous, scene('label').name].sort());
  assert.equal(await link(p, 'rules').count(), 1);
  await close(p);
  await p.locator('[data-cmd=backward]').click();
  await p.locator('.routesBtn').click();
  assert.deepEqual(await groups(renamed), original);
  assert.deepEqual(await groups(other), previous);
  await close(p);
  await p.locator('[data-cmd=backward]').click();
  await p.locator('.routesBtn').click();
  assert.deepEqual(await groups(old), original);
  assert.deepEqual(await groups(renamed), []);
  await card(p, 'station').click();
  assert.ok((await link(p, 'label').count()) >= 1);
});

test('390 像素手机可从开场创建独立结局，查看完整路径并进入试演', async (t) => {
  const p = await samplePage(t, true);
  const route = '相纸线';
  const name = '留一张空白';
  await fork(p, route, name, '');
  await field(p, 'finalLine').fill('天亮了，底片已经晾干。');
  const save = p.locator('#editForm button[type=submit]');
  await onScreen(save);
  await save.click();
  await expectFocus(p, name);
  assert.equal(await lane(p, route).locator('.routeNode').count(), 2);
  assert.equal(await p.locator('.sceneCard').count(), sample.nodes.length + 2);
  const final = board(p).locator('.routeLink:visible').locator(button('look'));
  await onScreen(final);
  await final.click();
  assert.equal(await board(p).locator('.routeFocus p').innerText(), '天亮了，底片已经晾干。');
  const steps = await trail(p);
  assert.equal(steps.length, 3);
  assert.ok(steps[1].includes(name));
  const start = board(p).locator(button('start'));
  await onScreen(start);
  await start.tap();
  await p.locator('#say').waitFor();
  if (await p.locator('#console .hints:not([open])').count())
    await p.locator('#console .hints summary').click();
  await p.locator('#console [data-cmd=try]').filter({ hasText: '我想重新冲一张照片。' }).waitFor();
});

test('多线版章节图与全剧图的真实点击目标不重叠，320 像素也能访问', async (t) => {
  const p = await samplePage(t, true);
  await close(p);
  for (const [width, height] of [
    [320, 640],
    [1366, 768],
  ]) {
    await p.setViewportSize({ width, height });
    for (let i = 0; i <= sample.chapters.length; i++) {
      if (i === sample.chapters.length) {
        await p.locator('#chapters [data-cmd=allCh]').click();
        await p.locator('[data-cmd=fit]').click();
      } else await p.locator('.actName').nth(i).click();
      const errors = await p.evaluate(() =>
        [...document.querySelectorAll('#space button:not(.muted):not([hidden])')]
          .filter((b) => b.offsetWidth > 0)
          .filter((b) => {
            const box = b.getBoundingClientRect();
            return !b.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
          })
          .map((b) => b.innerText),
      );
      assert.deepEqual(errors, [], width + 'px，视图 ' + i + ' 有按钮被挡');
    }
  }
});
