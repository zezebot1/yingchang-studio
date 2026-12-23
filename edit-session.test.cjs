'use strict';

// node --test edit-session.test.cjs。每项使用独立的浏览器上下文，所有接口请求均由路由拦截。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const src = pathToFileURL(path.join(__dirname, 'yingchang.html')).href;
const endpoint = 'https://actor-a.invalid/v1/chat/completions';
const nextPath = 'https://actor-a.invalid/v2/chat/completions';
const other = 'https://actor-b.invalid/v1/chat/completions';
const token = 'fixture-only-session-token';
const response = { line: '让我再想一想。', emotion: '迟疑', branchId: null, delta: 0, reason: '留在本场' };
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
});

async function studio(t) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 920 },
    locale: 'zh-CN',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  const calls = [];
  t.after(async () => {
    await page.context().close();
    assert.deepEqual(errors, [], '不应出现页面异常或未预期的外部请求');
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url === src || url.startsWith('blob:')) return route.continue();
    if (![endpoint, nextPath, other].includes(url) || !['OPTIONS', 'POST'].includes(req.method())) {
      errors.push(req.method() + ' ' + url);
      return route.abort();
    }
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'Content-Type, Authorization',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = req.postDataJSON();
    calls.push({
      url,
      authorization: (await req.allHeaders()).authorization,
      model: body.model,
      input: JSON.parse(body.messages[1].content).input,
    });
    if (req.postData().includes(token)) errors.push('密钥出现在请求正文中');
    return route.fulfill({
      headers,
      json: {
        choices: [
          {
            message: { content: JSON.stringify({ ...response, line: response.line + calls.length }) },
            finish_reason: 'stop',
          },
        ],
      },
    });
  });
  const date = Date.UTC(2026, 0, 1);
  await page.clock.install({ time: new Date(date) });
  await page.clock.pauseAt(new Date(date + 60000));
  await page.goto(src);
  await page.locator('#node0').waitFor();
  const cmd = (name) =>
    page
      .locator('button[data-cmd="' + name + '"]:visible')
      .first()
      .click();
  const field = (name) => page.locator('#editForm [name="' + name + '"]');
  const submit = () => page.locator('#editForm button[type=submit]').click();
  const stat = async (name, value) => {
    const el = page.locator('.worldMonitor .stat').filter({ hasText: name });
    assert.equal(await el.locator('progress').getAttribute('value'), String(value));
    assert.equal(await el.locator('em').innerText(), value + ' / 10');
  };
  const finish = async () => {
    await page.clock.runFor(12000);
    await page.locator('#say').waitFor();
    assert.equal(await page.locator('[data-cmd=undo]').isEnabled(), true);
  };
  const configure = async (url, model, key) => {
    await cmd('liveConfig');
    assert.equal(await page.locator('#liveRoute').inputValue(), 'direct');
    assert.equal(await field('token').inputValue(), '', '重开表单不可回显密钥');
    if (url) await field('url').fill(url);
    else assert.equal(await field('url').inputValue(), endpoint);
    if (model) await field('model').fill(model);
    if (key) await field('token').fill(key);
    await submit();
    await page.locator('#dialog').waitFor({ state: 'hidden' });
    await page.locator('#top .liveOn').waitFor();
  };
  return { page, cmd, field, submit, stat, finish, configure, calls };
}

test('未改动的动作草稿不能覆盖从侧栏保存的新状态名和初值', async (t) => {
  const { page, cmd, field, submit, stat } = await studio(t);
  await cmd('motion');
  await page.locator('.editorForm [data-bind$=".id"]').waitFor();
  await cmd('variables');
  await page.locator('.vList [data-cmd=variableEdit]').first().click();
  assert.equal(await field('name').inputValue(), '信任');
  await field('name').fill('信赖程度');
  await field('initial').fill('7');
  await submit();
  await page.locator('.vList').filter({ hasText: '信赖程度' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('body.motion .stageHead [data-cmd=apply]').click();
  await page.locator('#node0').waitFor();
  await cmd('variables');
  await page.locator('.vList [data-cmd=variableEdit]').first().click();
  assert.equal(await field('name').inputValue(), '信赖程度');
  assert.equal(await field('initial').inputValue(), '7');
  await page.keyboard.press('Escape');
  await cmd('stage');
  await stat('信赖程度', 7);
});

test('试演中新增状态后保留当前进度，退回时恢复原状态并补上新初值，点章节返回剧情图', async (t) => {
  const { page, cmd, field, submit, stat, finish } = await studio(t);
  await cmd('stage');
  await stat('信任', 3);
  const hints = page.locator('#console .hints:not([open]) summary');
  if (await hints.count()) await hints.click();
  await page.locator('#console [data-cmd=try][data-index="0"]').click();
  await finish();
  assert.match(await page.locator('#chapter').innerText(), /别挂电话/);
  await stat('信任', 5);
  await cmd('variables');
  await page.locator('#dialog .seasonButtons [data-cmd=variableEdit]').click();
  await field('name').fill('共鸣');
  await field('initial').fill('8');
  await submit();
  await page.locator('.vList').filter({ hasText: '共鸣' }).waitFor();
  await page.keyboard.press('Escape');
  await stat('共鸣', 8);
  await stat('信任', 5);
  await cmd('undo');
  assert.match(await page.locator('#chapter').innerText(), /空白磁带/);
  await stat('信任', 3);
  await stat('共鸣', 8);
  await cmd('chapters');
  await page.locator('#chapterList .chOpen').filter({ hasText: '抉择' }).click();
  await page.locator('body.script #node1:not(.muted)').waitFor();
  assert.equal(await page.locator('#rail .on').getAttribute('data-cmd'), 'script');
  assert.match(await page.locator('#chapters .actName.on').innerText(), /抉择/);
  assert.equal(await page.locator('#props [data-field=name]').inputValue(), '别挂电话');
  assert.equal(await page.locator('#say').count(), 0);
});

test('切换沉浸、按 Esc 退出、修改演出模型及恢复本地规则均保留未发送台词', async (t) => {
  const { page, cmd, calls, configure } = await studio(t);
  await cmd('stage');
  const draft = '  等一下，先让我和她说两句。';
  const input = page.locator('#say');
  await input.fill(draft);
  for (const escape of [false, true]) {
    await cmd('focus');
    await page.locator('body.focus #say').waitFor();
    assert.equal(await input.inputValue(), draft);
    if (escape) await page.keyboard.press('Escape');
    else await cmd('focus');
    await page.locator('body.performing:not(.focus) #say').waitFor();
    assert.equal(await input.inputValue(), draft);
  }
  await configure(endpoint, 'actor-one');
  assert.equal(await input.inputValue(), draft);
  await configure(null, 'actor-two');
  assert.equal(await input.inputValue(), draft);
  await cmd('liveConfig');
  await cmd('localOnly');
  assert.equal(await input.inputValue(), draft);
  assert.deepEqual(calls, [], '编辑设置不应发送台词');
});

test('直连重开同一接口不回显密钥，留空仍可使用，切换服务后不转发旧密钥', async (t) => {
  const { page, cmd, configure, calls, finish } = await studio(t);
  await cmd('stage');
  const say = async (line) => {
    const expected = response.line + (calls.length + 1);
    await page.locator('#say').fill(line);
    await page.locator('#say').press('Enter');
    await page.locator('.subtitle div').filter({ hasText: expected }).waitFor();
    await finish();
  };
  await configure(endpoint, 'actor-one', token);
  await say('可以慢慢说。');
  await configure();
  await say('我还在听。');
  await configure(nextPath, 'actor-one');
  await say('再说一点吧。');
  await configure(endpoint, 'actor-one', token);
  await say('我准备好了。');
  await configure(other, 'actor-two');
  await say('今天不急。');
  const authorization = 'Bearer ' + token;
  assert.deepEqual(calls, [
    { url: endpoint, authorization, model: 'actor-one', input: '可以慢慢说。' },
    { url: endpoint, authorization, model: 'actor-one', input: '我还在听。' },
    { url: nextPath, authorization: undefined, model: 'actor-one', input: '再说一点吧。' },
    { url: endpoint, authorization, model: 'actor-one', input: '我准备好了。' },
    { url: other, authorization: undefined, model: 'actor-two', input: '今天不急。' },
  ]);
});

test('放弃样片绑定或替换不会影响正式动作，保存新动作编号时样片跟随', async (t) => {
  const { page, cmd } = await studio(t);
  const area = page.locator('#clipArea');
  const id = page.locator('.editorForm [data-bind$=".id"]');
  // 只检验文件与动作的绑定关系，不触发视频播放。
  const attach = async (name) => {
    await page.setInputFiles('#clipInput', { name, mimeType: 'video/mp4', buffer: Buffer.from('binding') });
    await area.filter({ hasText: name }).waitFor();
  };
  await cmd('motion');
  await attach('unsaved.mp4');
  await cmd('discard');
  await cmd('motion');
  assert.doesNotMatch(await area.innerText(), /unsaved/);
  assert.equal(await area.locator('[data-cmd=detach]').count(), 0);
  await attach('saved.mp4');
  await cmd('apply');
  await cmd('motion');
  assert.match(await area.innerText(), /saved\.mp4/);
  await attach('replacement.mp4');
  await cmd('discard');
  await cmd('motion');
  assert.match(await area.innerText(), /saved\.mp4/);
  assert.doesNotMatch(await area.innerText(), /replacement/);
  await id.fill('new_clip_action');
  assert.match(await area.innerText(), /saved\.mp4/);
  await cmd('apply');
  await page.locator('#node0').waitFor();
  await cmd('motion');
  assert.equal(await id.inputValue(), 'new_clip_action');
  assert.match(await area.innerText(), /saved\.mp4/);
});

test('新手从帮助进入，批量导入只提取动作，跳过已有编号，确认前不写入工程', async (t) => {
  const { page, cmd } = await studio(t);
  await cmd('help');
  await page.click('.guideStart [data-cmd=motion]');
  const names = page.locator('.navItem');
  const n = await names.count();
  await cmd('catalog');
  const choose = (rows) =>
    page
      .locator('#catalogFile')
      .setInputFiles({
        name: 'backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ project: { title: '不能替换', actions: rows } })),
      });
  const peek = page.locator('#catalogPreview');
  const nod = { id: 'nod_soft', label: '安静点头', use: 'gesture' };
  await choose([nod, nod]);
  await page.locator('.catalogError').waitFor();
  assert.match(await peek.innerText(), /重复/);
  assert.equal(await page.locator('[data-cmd=addCatalog]').isDisabled(), true);
  await choose([{ id: 'press_play', label: '重复的 ID' }, nod]);
  await page.locator('.catalogRows').waitFor();
  assert.match(await peek.innerText(), /新增 1 项.*跳过 1 项/);
  assert.equal(await names.count(), n);
  await cmd('addCatalog');
  assert.equal(await names.count(), n + 1);
  assert.match(await page.locator('.usedIn').innerText(), /可供 [1-9]/);
  await cmd('help');
  await page.click('.guideStart [data-cmd=import]');
  assert.match(await page.locator('#toast').innerText(), /先保存动作/);
  assert.equal(await names.count(), n + 1);
  await cmd('discard');
  await cmd('motion');
  assert.equal(await names.count(), n);
  await cmd('catalog');
  await choose([nod]);
  await page.locator('.catalogRows').waitFor();
  await cmd('addCatalog');
  await cmd('apply');
  await cmd('motion');
  assert.equal(await names.count(), n + 1);
  assert.match(await page.locator('.navItem.on').innerText(), /安静点头/);
  assert.match(await page.locator('.titleMenu').innerText(), /第七秒/);
});
test('草稿跨项保存时定位到具体错误，手动指定范围在对话模式切换后保持不变', async (t) => {
  const { page, cmd, submit } = await studio(t);
  await cmd('motion');
  for (const [key, value, correct] of [
    ['label', '', '按下播放键'],
    ['ms', '1', '1800'],
  ]) {
    const selector = '[data-bind="actions.0.' + key + '"]';
    await page.locator(selector).fill(value);
    await page.locator('.navItem').nth(1).click();
    await cmd('apply');
    assert.ok(await page.locator(selector + '[aria-invalid=true]:focus').count());
    await page.locator(selector).fill(correct);
  }
  await cmd('apply');
  await cmd('mode');
  await page.click('#gestureBox summary');
  await page.click('[data-policy=custom]');
  await page.fill('[name=gestureName]', '点头');
  await page.fill('[name=gestureKey]', 'nod');
  await submit();
  for (const mode of ['guided', 'free']) {
    await cmd('mode');
    await page.check('[name=mode][value=' + mode + ']');
    assert.equal(await page.locator('#gestureBox input:checked').inputValue(), 'nod');
    await submit();
  }
  await cmd('mode');
  assert.equal(await page.locator('#gestureBox [aria-pressed=true]').getAttribute('data-policy'), 'custom');
  assert.equal(await page.locator('#gestureBox input:checked').inputValue(), 'nod');
});
test('数字人动作清单按角色读取，关闭弹窗会取消，确认后才能复用', async (t) => {
  const { page, cmd } = await studio(t);
  await page.addInitScript(() => {
    window.requests = [];
    window.sevenBridge = {
      listActions({ actor }, signal) {
        window.requests.push(actor);
        if (window.requests.length === 1)
          return new Promise((resolve) =>
            signal.addEventListener('abort', () => {
              window.cancelled = true;
              resolve([{ id: 'late', label: '不采用' }]);
            }),
          );
        return [{ id: 'gesture_wave', label: '挥手', use: 'gesture' }];
      },
    };
  });
  await page.reload();
  await cmd('motion');
  await cmd('catalog');
  await cmd('sdkCatalog');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.cancelled);
  await cmd('catalog');
  await cmd('sdkCatalog');
  await cmd('addCatalog');
  assert.match(await page.locator('.navItem.on').innerText(), /挥手/);
  assert.doesNotMatch(await page.locator('.navList').innerText(), /不采用/);
  const req = await page.evaluate(() => window.requests);
  assert.ok(req[0] && req.length === 2 && req[0] === req[1]);
});
