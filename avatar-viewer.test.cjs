'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
async function ui(t) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 938 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200));
  });
  const origin = pathToFileURL(path.join(__dirname, 'yingchang.html')).href;
  await page.goto(origin + '?view=avatars');
  await page.locator('#avActions button').first().waitFor({ timeout: 14000 });
  const snap = async (name) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: true });
  };
  return { page, snap };
}
test('嵌入的林岚有五种可选动作，三维试演在动作结束后进入下一场', async (t) => {
  const { page: p, snap } = await ui(t);
  assert.equal(await p.locator('#avActions button').count(), 5);
  await snap('avatar');
  await p.click('#avPort');
  await p.locator('#avActions button').last().click();
  await p.waitForSelector('#avActions .playing');
  await snap('port');
  await p.locator('#avActions .playing').waitFor({ state: 'hidden', timeout: 14000 });
  if (process.env.SHOTS)
    await p.locator('#avViewport').screenshot({ path: path.join(process.env.SHOTS, 'head.png') });
  await p.click('#avTry');
  await p.locator('.actorReady').waitFor({ timeout: 15000 });
  await p.waitForSelector('#avatarStage canvas');
  await snap('stage');
  await p.fill('#say', '姐，把照片拿近点，我帮你认。');
  await p.press('#say', 'Enter');
  await p.getByText('角色动作', { exact: true }).waitFor({ timeout: 12000 });
  assert.match(await p.locator('#chapter').textContent(), /那句老话/);
  await snap('act');
  await p.locator('#chapter').filter({ hasText: '车站合影' }).waitFor({ timeout: 14000 });
  await p.locator('#rail [data-cmd=avatars]').click();
  await p.locator('#avActions button').first().waitFor({ timeout: 14000 });
  await p.setViewportSize({ width: 390, height: 843 });
  await snap('phone');
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.click('#avBody');
  await snap('laptop');
});
test('导入标准二进制高斯点后能在本机浏览，并可设为角色', async (t) => {
  const { page: p, snap } = await ui(t);
  const count = 2000,
    data = Buffer.alloc(count * 32);
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * i) / 100;
    data.writeFloatLE(Math.cos(angle), i * 32);
    data.writeFloatLE(i / 800 - 1.25, i * 32 + 4);
    data.writeFloatLE(Math.sin(angle), i * 32 + 8);
    for (let j = 0; j < 3; j++) data.writeFloatLE(0.034, i * 32 + 12 + 4 * j);
    data.set([180, 120, 200, 255, 255, 128, 128, 128], i * 32 + 24);
  }
  await p.setInputFiles('#avImport', {
    name: '原生高斯.splat',
    mimeType: 'application/octet-stream',
    buffer: data,
  });
  await p.locator('#avActor').filter({ hasText: '原生高斯' }).waitFor();
  await p
    .waitForFunction(
      () => !document.querySelector('#avCast').disabled || !document.querySelector('#avNotice').hidden,
      null,
      { timeout: 11000 },
    )
    .catch(() => {});
  console.log(
    (await p.locator('#avNotice').textContent()).slice(0, 350),
    await p.locator('#avModelSub').textContent(),
  );
  await snap('splat');
  assert.equal(await p.isDisabled('#avCast'), false);
  assert.match(await p.locator('#avModelSub').textContent(), /高斯泼溅/);
  await p.click('#avCast');
  await p.locator('#node0').waitFor();
});

test('玩家选角独立启动，非预设想法触发表演，并通过模型接口把玩家发现带回同章', async (t) => {
  const { page: p, snap } = await ui(t);
  await p.addInitScript(() => {
    window.turns = [];
    window.sevenBridge = {
      async perform(data) {
        window.turns.push(data);
        const opening = data.detour.phase === 'available';
        return {
          line: opening
            ? '你等等，我把纸贴上去。透过台灯，我看见一个日期。'
            : '纸上的日期和照片对得上。我们再看一眼照片，看看那天都有谁。',
          emotion: '好奇',
          delta: 0,
          branchId: null,
          reason: '核对票根和照片',
          ...(opening ? { gestureId: 'look_down' } : {}),
          detour: {
            step: opening ? 'open' : 'return',
            title: '透过灯光',
            aim: '核对夹在盒里的旧票根',
            beat: opening ? '灯光透出票根上的日期。' : '票根的日期与车站合影相符。',
          },
        };
      },
    };
  });
  const key = await p.evaluate(() => localStorage.getItem(LAST));
  await p.goto(p.url().replace('view=avatars', 'view=cast'));
  await p.locator('#avActions button').first().waitFor();
  assert.equal(await p.isVisible('#rail'), false);
  await snap('player-choose');
  await p.click('#avCast');
  await p.locator('.actorReady').waitFor();
  await p.locator('.headtools [data-cmd=liveConfig]').click();
  await p.click('#editForm button[type=submit]');
  await p.fill('#say', '把纸贴在台灯罩上，能透出日期吗？');
  await p.press('#say', 'Enter');
  await p.getByText('角色动作', { exact: true }).waitFor({ timeout: 15000 });
  await p.locator('#detourStatus').waitFor({ timeout: 16000 });
  assert.match(await p.locator('#detourStatus').textContent(), /透过灯光/);
  await snap('detour');
  await p.click('[data-cmd=returnStory]');
  await p.locator('#say').waitFor({ timeout: 16000 });
  assert.equal(await p.locator('#detourStatus').count(), 0);
  assert.match(await p.locator('#chapter').textContent(), /那句老话/);
  assert.match(await p.locator('.subtitle').textContent(), /纸上的日期/);
  assert.equal(await p.evaluate(() => window.turns[1].detour.phase), 'closing');
  await p.click('.headtools [data-cmd=avatars]');
  await p.locator('#avCast').waitFor();
  assert.equal(await p.evaluate(() => localStorage.getItem(LAST)), key);
});

test('作者可明确勾选三维资产并导出可独立播放的网页', async (t) => {
  const { page: p } = await ui(t);
  await p.click('#avTry');
  await p.locator('.actorReady').waitFor({ timeout: 16000 });
  await p.click('[data-cmd=output]');
  assert.equal(await p.locator('#withAvatar').isChecked(), false);
  await p.check('#withAvatar');
  const [file] = await Promise.all([
    p.waitForEvent('download', { timeout: 20000 }),
    p.click('[data-cmd=player]'),
  ]);
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ying-view-'));
  const saved = path.join(folder, 'film.html');
  t.after(() => {
    fs.rmSync(saved, { force: true });
    fs.rmdirSync(folder);
  });
  await file.saveAs(saved);
  if (process.env.SHOTS) fs.copyFileSync(saved, path.resolve(process.env.SHOTS, '第七秒-数字人试玩.html'));
  await p.context().setOffline(true);
  await p.goto(pathToFileURL(saved).href);
  if (process.env.SHOTS) await p.screenshot({ path: path.resolve(process.env.SHOTS, 'standalone-start.png') });
  await p.waitForSelector('#avatarStage.ready canvas', { timeout: 14000 });
  assert.ok(await p.isVisible('#avatarStage canvas'));
  if (process.env.SHOTS) await p.screenshot({ path: path.resolve(process.env.SHOTS, 'standalone.png') });
  await p.locator('#choices button').first().click();
  await p.locator('#chapter').filter({ hasText: '车站合影' }).waitFor({ timeout: 21000 });
  assert.ok(await p.isVisible('#avatarStage canvas'));
  assert.equal(await p.locator('#avFile').count(), 0);
});

test('给不含动作轨道的兼容 Mixamo 骨架匹配表演，重载后仍可用', async (t) => {
  const { page: p } = await ui(t);
  const bytes = Buffer.from(fs.readFileSync(path.join(__dirname, 'lan.glb')));
  const end = 20 + bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, end));
  delete json.animations;
  const metadata = Buffer.from(JSON.stringify(json));
  assert.ok(metadata.length <= end - 20);
  bytes.fill(32, 20, end);
  metadata.copy(bytes, 20);
  await p.setInputFiles('#avImport', { name: '另一位演员.glb', mimeType: 'model/gltf-binary', buffer: bytes });
  await p.locator('#avActor').filter({ hasText: '另一位演员' }).waitFor();
  await p.locator('#avNote').filter({ hasText: 'Mixamo' }).waitFor({ timeout: 12000 });
  assert.equal(await p.locator('#avActions button').count(), 5);
  await p.locator('#avActions button').first().click();
  await p.waitForSelector('#avActions .playing');
  await p.waitForSelector('#avActions .playing', { state: 'hidden' });
  await p.reload();
  await p.locator('#avCards .avCard').filter({ hasText: '另一位演员' }).click();
  await p.locator('#avNote').filter({ hasText: 'Mixamo' }).waitFor({ timeout: 12000 });
});
