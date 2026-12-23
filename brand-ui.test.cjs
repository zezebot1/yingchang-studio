'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const brand = require('./brand.cjs');
const player = require('./player.js');

test('独立播放器使用相同的本机标签页图标', () => {
  const html = player.html(require('./story.json'), {});
  assert.ok(html.includes('href="' + brand.tab + '"'));
});

test('映场桌面左栏、手机底栏、编辑侧栏和标签页使用新标识，点击仍可打开项目', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const errors = [];
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(6500);
  const url = pathToFileURL(process.env.YING_FILE || path.join(__dirname, 'yingchang.html')).href;
  await p.goto(url);
  const check = async (selector, asset) => {
    const el = p.locator(selector);
    await el.waitFor();
    assert.ok((await el.getAttribute('src')) === asset);
    assert.ok(
      await el.evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth > 0;
      }),
    );
  };
  await check('#rail .ycmark img', brand.symbol);
  await p.locator('#rail .ycmark').click();
  await p.locator('#dialog[open]').waitFor();
  await p.keyboard.press('Escape');
  await p.goto(url + '?view=board');
  assert.ok((await p.locator('link[rel=icon]').getAttribute('href')) === brand.tab);
  for (const width of [1440, 320, 390, 1366]) {
    await p.setViewportSize({ width, height: width < 400 ? 720 : 850 });
    await check('.ycRail .railMark img', brand.compact);
    assert.deepEqual(await p.locator('.railTabs button').allTextContents(), ['创意', '动作库', '画布']);
    assert.equal(await p.locator('.railMark img:visible').count(), 1);
    assert.ok(
      await p.locator('.railMark').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          r.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        );
      }),
    );
    if (process.env.BRAND_SHOTS)
      await p.screenshot({
        path: path.join(process.env.BRAND_SHOTS, 'header-' + width + '.png'),
        clip: { x: 0, y: width < 400 ? 648 : 0, width: Math.min(620, width), height: 72 },
      });
  }
  await p.locator('.railMark').click();
  await p.locator('#dialog[open]').waitFor();
  assert.deepEqual(errors, []);
});
