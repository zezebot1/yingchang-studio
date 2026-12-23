'use strict';

// node ui.test.cjs [映场单文件路径] 或 node --test ui.test.cjs。使用隔离的离线 Chrome 与 Playwright 虚拟时钟。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const file =
  process.argv[2] ||
  ['yingchang.html', '../yingchang.html', '../../outputs/yingchang.html']
    .map((relative) => path.resolve(__dirname, relative))
    .find((name) => existsSync(name));
assert.ok(file && existsSync(file), '未找到映场。请使用 node ui.test.cjs <yingchang.html 文件路径>');
const url = pathToFileURL(path.resolve(file)).href;
let browser;

before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  if (browser) await browser.close();
});

async function open(t) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 }, offline: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) errors.push('网页外部请求 ' + req.url());
  });
  t.after(async () => {
    await page.context().close();
    assert.deepEqual(errors, [], '网页脚本异常或尝试联网');
  });
  page.setDefaultTimeout(7000);
  const start = Date.UTC(2026, 0, 1);
  await page.clock.install({ time: new Date(start) });
  await page.clock.pauseAt(new Date(start + 60000));
  await page.goto(url);
  const loc = (selector) => page.locator(selector);
  const cmd = (name) => loc('button[data-cmd="' + name + '"]:visible').first();
  const field = (name) => loc('[data-bind="' + name + '"]');
  const text = async (selector, expected) => assert.match(await loc(selector).innerText(), expected);
  const records = async (number) =>
    assert.match(await cmd('logs').innerText(), new RegExp('记录\\s*' + number + '$'));
  const say = async (input) => {
    await loc('#say').fill(input);
    await loc('#say').press('Enter');
  };
  const clickExample = (label) => loc('.suggest button').filter({ hasText: label }).click();
  const apply = () => cmd('apply').first().click();
  const stepUntil = async (predicate, label) => {
    for (let i = 0; i <= 100; i++) {
      if (await predicate()) return;
      await page.clock.runFor(200);
    }
    assert.fail(
      '虚拟时钟推进 20 秒后仍未进入' + label + '，当前状态为 ' + (await loc('#console').innerText()),
    );
  };
  const idle = () => stepUntil(async () => !(await cmd('cancel').count()), '等待输入或结局');
  const motion = () => stepUntil(async () => (await loc('#take').innerText()).includes('动作'), '动作阶段');
  await loc('#node0').waitFor();
  // 工作台默认展示精简分支。此处进入完整剧本，覆盖每个跨场景动作引用。
  await cmd('library').click();
  await loc('#dialog details summary').click();
  await loc('#dialog [data-cmd=starter]').filter({ hasText: '完整分支' }).click();
  await loc('#autosave').filter({ hasText: '已保存' }).waitFor();
  await cmd('stage').click();
  await text('.stageHead h1', /第七秒/);
  return { page, loc, cmd, field, text, say, clickExample, apply, idle, motion, records };
}

test('陪伴 → 一起听，动作中打断、重试、回放和退回', async (t) => {
  const { page, loc, cmd, text, clickExample, idle, motion, records } = await open(t);
  await clickExample('我也怕');
  await text('#console .status', /字幕模拟/);
  await idle();
  await text('#chapter', /别挂电话/);
  await records(1);
  await clickExample('我不挂');
  await text('.subtitle', /那我数到三/);
  assert.equal(await cmd('script').isDisabled(), true);
  await motion();
  await text('#take', /按下播放键/);
  await text('#chapter', /别挂电话/);
  await records(1);
  await cmd('cancel').click();
  await page.clock.runFor(8000);
  await text('#chapter', /别挂电话/);
  assert.match(await loc('#say').inputValue(), /我不挂/);
  await records(2);
  await cmd('logs').click();
  await text('.log article:first-of-type', /已打断.*剧情未变/);
  await cmd('live').click();
  await loc('#say').press('Enter');
  await motion();
  await idle();
  await text('#chapter', /结局.*一起听/);
  await text('.trail', /空白磁带.*别挂电话.*一起听/);
  await records(3);
  await loc('#console [data-cmd="replay"]').click();
  await text('#console .status', /回放/);
  await motion();
  await idle();
  await records(3);
  await text('.subtitle', /你姐呢/);
  await cmd('undo').click();
  await text('#chapter', /别挂电话/);
  await records(2);
  assert.equal(await loc('.suggest button').count(), 3);
});

test('自写台词的多意图和否定不推进，单一关键词推进', async (t) => {
  const { text, say, idle, records } = await open(t);
  for (const [input, reason] of [
    ['我也怕，但为什么要骗我？', /多种意图/],
    ['不要播放', /疑似否定|多种意图/],
  ]) {
    await say(input);
    await idle();
    await text('#chapter', /空白磁带/);
    await text('#monitor', reason);
    await text('#monitor', /剧情未变/);
  }
  await say('可你为什么又停了呢');
  await idle();
  await text('#chapter', /没说完的话/);
  await text('#monitor', /追问.*命中/);
  await records(3);
});

test('切换第二工程，核验前不能试听，阻止无效修改并保留应用后的台词', async (t) => {
  const { page, loc, cmd, text, say, idle, records } = await open(t);
  await cmd('library').click();
  await loc('#dialog details summary').click();
  await loc('#dialog [data-cmd=starter]').filter({ hasText: '旅店失物柜' }).click();
  await cmd('stage').click();
  await text('h1', /旅店失物柜/);
  await say('请播放录音带');
  await idle();
  await text('#chapter', /前台问询/);
  await text('#monitor', /未命中关键词/);
  await cmd('script').click();
  const line = loc('#props [data-field=line]');
  const original = await line.inputValue();
  await line.fill('');
  assert.equal(await line.evaluate((el) => el.validity.valid), false);
  await line.blur();
  assert.equal(await line.inputValue(), original);
  await line.fill('你好，您来找失物吗？');
  await line.blur();
  await loc('#autosave').filter({ hasText: '已保存' }).waitFor();
  await cmd('stage').click();
  await text('.subtitle', /您来找失物吗/);
  await records(0);
  await page.reload();
  await cmd('stage').click();
  await text('h1', /旅店失物柜/);
  await text('.subtitle', /您来找失物吗/);
  assert.equal(await loc('.suggest button').count(), 3);
});

for (const how of ['直接替换', '先清空再逐字输入', '暂时与其他动作重名']) {
  test('修改动作 ID 并保留跨场景引用，' + how, async (t) => {
    const { page, loc, cmd, field, text, apply } = await open(t);
    await cmd('motion').click();
    const id = field('actions.0.id'),
      updated = 'new_play_01';
    assert.equal(await id.inputValue(), 'press_play');
    if (how === '先清空再逐字输入') {
      await id.selectText();
      await id.press('Backspace');
      await id.pressSequentially(updated);
    } else {
      if (how === '暂时与其他动作重名') await id.fill('seal_tape');
      await id.fill(updated);
    }
    await apply();
    await loc('#autosave').filter({ hasText: '已保存' }).waitFor();
    await text('.titleMenu b', /第七秒/);
    await page.reload();
    for (const i of [1, 2]) {
      await loc('#outline .sceneItem[data-index="' + i + '"]').click();
      const ref = async (j) => {
        await loc('#props .pathItem').nth(j).click();
        const action = await loc('#editForm select[name=actionId]').inputValue();
        await loc('#dialog [data-cmd=close]').first().click();
        return action;
      };
      assert.equal(await ref(0), updated, '播放键应引用新 ID');
      assert.equal(await ref(1), 'seal_tape', '信封动作不应受改名影响');
      assert.equal(await ref(2), 'close_drawer');
    }
  });
}
