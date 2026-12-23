'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFile } = require('node:fs/promises');
test('重接唯一入口先确认，取消时原树不变，确认后的改动能撤销', async (t) => {
  const [p, click] = await launch(t);
  assert.equal(await p.locator('[data-cmd=backward]').isDisabled(), true);
  const previous = await p.locator('.sceneCard b').allTextContents();
  await p.locator('#props .pathItem').first().click();
  await p.selectOption('#editForm select[name=to]', 'truth');
  for (const agree of [false, true]) {
    const prompt = p.waitForEvent('dialog');
    const save = p.click('#editForm button[type=submit]');
    const dialog = await prompt;
    const question = dialog.message();
    await (agree ? dialog.accept() : dialog.dismiss());
    await save;
    assert.match(question, /唯一入口|不可达/);
    if (!agree) assert.deepEqual(await p.locator('.sceneCard b').allTextContents(), previous);
  }
  assert.ok((await p.locator('.sceneCard').count()) < previous.length);
  await click('backward');
  assert.deepEqual(await p.locator('.sceneCard b').allTextContents(), previous);
});
async function fullStory(p, click) {
  await click('library');
  await p.locator('#dialog details summary').click();
  await p.locator('#dialog [data-cmd=starter]').filter({ hasText: '完整分支' }).click();
  await p.locator('#autosave').filter({ hasText: '已保存' }).waitFor();
}
async function launch(t, mock) {
  const b = await chromium.launch({ headless: true, channel: 'chrome' });
  t.after(() => b.close());
  const p = await b.newPage({ acceptDownloads: true, offline: true, viewport: { width: 1440, height: 960 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  if (mock) await p.addInitScript(mock);
  p.setDefaultTimeout(8000);
  await p.goto(pathToFileURL(resolve(process.env.YING_FILE || resolve(__dirname, 'yingchang.html'))).href);
  await p.locator('#node0').waitFor();
  return [
    p,
    (action, i = 0) =>
      p
        .locator('button[data-cmd="' + action + '"]:visible')
        .nth(i)
        .click(),
  ];
}
test('模拟外部数字人、台词与分支接口，完成后再提交，拒绝虚构的分支', async (t) => {
  const [p, click] = await launch(t, () => {
    window.log = [];
    window.sevenBridge = {
      mount(el, id) {
        window.log.push(id);
      },
      async identify({ input, options }) {
        return input === 'bad' ? 'escape' : options.find((b) => b.id === 'put_away').id;
      },
      async compose({ draft }) {
        return '接入测试' + draft;
      },
      async speak({ line }) {
        window.log.push(line);
        await new Promise((resolve) => {
          window.finishSpeech = resolve;
        });
        window.log.push('spoken');
      },
      async act({ action }) {
        window.log.push(action.id);
        await new Promise((resolve) => {
          window.finishMotion = resolve;
        });
        window.log.push('acted');
      },
    };
  });
  await fullStory(p, click);
  await click('stage');
  await p.fill('#say', 'bad');
  await p.press('#say', 'Enter');
  await p.getByText('失败 · 剧情未变', { exact: true }).waitFor();
  assert.deepEqual(await p.evaluate(() => window.log), ['lin_lan']);
  await p.fill('#say', '存好它');
  await p.press('#say', 'Enter');
  await p.waitForFunction(() => typeof window.finishSpeech === 'function');
  assert.equal(await p.locator('.ending').count(), 0);
  assert.equal(await p.evaluate(() => window.log.includes('close_drawer')), false);
  await p.evaluate(() => window.finishSpeech());
  await p.waitForFunction(() => typeof window.finishMotion === 'function');
  assert.deepEqual(await p.evaluate(() => window.log.slice(2)), ['spoken', 'close_drawer']);
  assert.match(await p.locator('#chapter').innerText(), /空白磁带/);
  assert.equal(await p.locator('.ending').count(), 0);
  await p.evaluate(() => window.finishMotion());
  await p.locator('.ending').waitFor();
  const log = await p.evaluate(() => window.log);
  assert.match(log[1], /^接入测试/);
  assert.deepEqual(log.slice(2), ['spoken', 'close_drawer', 'acted']);
  await click('logs');
  const event = p.waitForEvent('download');
  await click('exportlog');
  const dl = await event;
  const record = JSON.parse(await readFile(await dl.path(), 'utf8'));
  assert.equal(record.rounds.length, 2);
  assert.deepEqual(
    record.rounds.map((a) => a.committed),
    [false, true],
  );
});
test('实际视频的 ended 事件触发结算，错误样片不推进', async (t) => {
  const [p, click] = await launch(t);
  await fullStory(p, click);
  // Use the same silent VP8 canvas capture on every run. Recording it under load
  // can leave a truncated WebM, which tests a second decode error instead of ended.
  const bytes = await readFile(resolve(__dirname, 'clip-fixture.webm'));
  assert.ok(bytes.length>1000);
  for (const valid of [false, true]) {
    await click('motion');
    await click('choose', 2);
    await p.setInputFiles('#clipInput', {
      name: 'test.webm',
      mimeType: 'video/webm',
      buffer: Buffer.from(valid ? bytes : [1, 5, 3]),
    });
    await click('apply');
    await click('stage');
    await p.locator('.suggest button').filter({ hasText: '先收起来' }).click();
    if (!valid) {
      await p.getByText('失败 · 剧情未变', { exact: true }).waitFor();
      assert.equal(await p.locator('.ending').count(), 0);
      continue;
    }
    // Leave time for the caption, video decoding and playback on a busy CPU.
    // Completion itself is still checked against the real media element.
    await p.locator('.ending').waitFor({ timeout: 15000 }).catch(async err=>{
      const status=await p.evaluate(()=>{
        const v=document.querySelector('#host video');
        return v? {time:v.currentTime, ended:v.ended, duration:v.duration,error:v.error?.message,ready:v.readyState} :
          {log:document.querySelector('#take')?.innerText};
      });
      throw Error(err.message+JSON.stringify(status));
    });
    assert.equal(await p.locator('#host video').evaluate((v) => v.ended && v.muted), true);
    await click('logs');
    assert.match(await p.locator('#monitor').innerText(), /样片开始/);
  }
});
test('小屏下排演、动作和剧情页无水平溢出，错误备份被拒绝', async (t) => {
  const [p, click] = await launch(t);
  await p.setViewportSize({ width: 360, height: 780 });
  for (const tab of ['script', 'motion', 'stage', 'script']) {
    await p.locator('#rail [data-cmd="' + tab + '"]').click();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, tab);
  }
  await click('library');
  await p
    .locator('#upload')
    .setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await p.locator('#formError').filter({ hasText: '无法打开工程' }).waitFor();
  await p.locator('#dialog [data-cmd=close]').first().click();
  assert.equal(await p.locator('.sceneCard').count(), 6);
});
