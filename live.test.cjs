'use strict';

// node --test live.test.cjs 或 node live.test.cjs <已构建的 HTML 路径>
// 真实 Chrome → 临时映场服务 → 本机 HTTP 替身。虚拟时钟只推进页面内的模拟演出。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once, EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');

const htmlPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : [path.join(__dirname, 'yingchang.html'), path.join(__dirname, '..', 'yingchang.html')].find((p) =>
      fs.existsSync(p),
    );
const backup = '要不要先做一份备份，再决定听不听？';
const proof = '你每回都在相同的位置停下，后面藏了什么？';
const send = '带子给我寄过来，我想自己听。';
const pause = '等我想一下。';
const reply = (line, branchId = null, delta = 0) => ({
  line,
  emotion: '迟疑',
  branchId,
  delta,
  reason: branchId || '商量备份',
});
const nod = '你点个头就好，我不催你。';
function answer(input) {
  if (input === nod) return { ...reply('我在听。', null, 1), gestureId: 'nod_soft' };
  if (input === proof) return reply('再往后，他叫的是你的小名。', 'proof');
  if (input === send) return reply('好，我这就把它包起来。', 'alone');
  if (input === backup) return reply('我也怕听坏了。你还留着那台老机器吗？', null, 1);
  if (input.startsWith('再聊')) return reply('我还在听。', null, 1);
  return reply('有你陪着，我没那么怕了。');
}

let browser;
before(async () => {
  assert.ok(htmlPath && fs.existsSync(htmlPath), '请先构建 yingchang.html。');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
});
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function stop(server) {
  if (!server?.listening) return;
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}

async function open(t) {
  const calls = [],
    errors = [];
  const dataDir = fs.mkdtempSync(path.join(__dirname, '.live-test-'));
  let studio, page;
  const pending = new EventEmitter();
  const fake = http.createServer(async (req, res) => {
    try {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const request = JSON.parse(Buffer.concat(parts).toString('utf8'));
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(request.model, 'local-actor');
      const payload = JSON.parse(request.messages[1].content);
      calls.push(payload);
      if (payload.input === pause) {
        res.once('close', () => pending.emit('aborted'));
        pending.emit('waiting');
        return;
      }
      const content = JSON.stringify(answer(payload.input));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    } catch (error) {
      errors.push(error.message);
      res.writeHead(500);
      res.end();
    }
  });
  t.after(async () => {
    await page?.context().close();
    await stop(studio);
    await stop(fake);
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
    assert.deepEqual(errors, [], '页面异常、外部请求或模型请求格式错误');
  });
  const remote = await listen(fake);
  const env = { YING_LLM_URL: remote + '/v1/chat/completions', YING_LLM_MODEL: 'local-actor' };
  studio = createServer({ htmlPath, dataDir, env });
  const origin = await listen(studio);
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (err) => errors.push(err.message));
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin + '/')) return route.continue();
    errors.push(url);
    return route.abort();
  });
  const cmd = (name) => page.locator('button[data-cmd="' + name + '"]:visible').first();
  const submit = async () => {
    await page.locator('#editForm button[type=submit]').click();
    await page.locator('#dialog').waitFor({ state: 'hidden' });
  };
  const say = async (line) => {
    await page.locator('#say').fill(line);
    await page.locator('#say').press('Enter');
  };
  const trust = async (value) => {
    const label = page.locator('.worldMonitor .stat').filter({ hasText: '信任' });
    assert.equal(await label.locator('progress').getAttribute('value'), String(value));
  };
  const scene = async (name) => assert.ok((await page.locator('#chapter').innerText()).includes(name), name);
  const speech = async (line) => {
    await say(line);
    await page
      .locator('.subtitle div')
      .filter({ hasText: answer(line).line })
      .waitFor();
  };
  const finish = async () => {
    await page.clock.runFor(10000);
    await cmd('cancel').waitFor({ state: 'hidden' });
  };
  const choose = async (i) => {
    if (await page.locator('#console .hints:not([open])').count()) {
      await page.locator('#console .hints summary').click();
    }
    await page.locator('#console button[data-cmd=try][data-index="' + i + '"]').click();
  };
  const date = Date.UTC(2026, 0, 1);
  await page.clock.install({ time: new Date(date) });
  await page.clock.pauseAt(new Date(date + 60000));
  const [status] = await Promise.all([page.waitForResponse(origin + '/api/status'), page.goto(origin)]);
  assert.deepEqual(await status.json(), { ready: true, model: 'local-actor' });
  await page.locator('#node0').waitFor();
  assert.equal(await page.locator('#chapters .actName').count(), 3);
  await cmd('liveConfig').click();
  assert.equal(await page.locator('#liveRoute').inputValue(), 'server');
  await submit();
  assert.equal(calls.length, 0, '启用本身不应发起演出请求');
  return { page, cmd, submit, calls, say, trust, scene, speech, finish, choose, pending };
}

test('自创办法停留并加信任，追问跨章后可寄出，退回恢复场次和状态', async (t) => {
  const { page, cmd, calls, trust, scene, speech, finish } = await open(t);
  await cmd('stage').click();
  await trust(3);
  await speech(backup);
  await trust(3);
  assert.equal(calls[0].mode, 'free');
  assert.equal(calls[0].pulse, '信任');
  assert.deepEqual(calls[0].history, []);
  assert.deepEqual(calls[0].values, [{ name: '信任', value: 3 }]);
  await finish();
  await scene('空白磁带');
  await trust(4);
  await speech(proof);
  assert.deepEqual(calls[1].history, [{ input: backup, line: answer(backup).line, chapter: calls[0].chapter }]);
  await trust(4);
  await finish();
  await scene('没说完的话');
  await trust(3);
  await speech(send);
  assert.ok(calls[2].options.some((b) => b.id === 'alone' && b.action === '装入信封'));
  assert.equal(calls[2].history.length, 2);
  assert.match(calls[2].chapter, /抉择/);
  await finish();
  assert.equal(await page.locator('.ending h2').innerText(), '寄出的秘密');
  await cmd('undo').click();
  await scene('没说完的话');
  await trust(3);
  await cmd('undo').click();
  await scene('空白磁带');
  await trust(4);
  await cmd('undo').click();
  await trust(3);
  assert.equal(calls.length, 3);
});

test('低信任时不提供寄出出口，替身越权选中会被拒绝，失败轮不污染历史', async (t) => {
  const { page, cmd, calls, say, trust, scene, speech, finish } = await open(t);
  await cmd('stage').click();
  await speech(proof);
  await finish();
  await scene('没说完的话');
  await trust(2);
  const mail = page.locator('.suggest button').filter({ hasText: '寄给我' });
  assert.equal(await mail.count(), 0);
  const [result] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/perform')),
    say(send),
  ]);
  assert.equal(result.status(), 502);
  assert.ok(!calls[1].options.some((b) => b.id === 'alone'));
  await page.locator('#say').waitFor();
  await trust(2);
  await scene('没说完的话');
  await speech(backup);
  assert.deepEqual(
    calls[2].history.map((h) => h.input),
    [proof],
  );
  await finish();
  await trust(3);
  assert.equal(await mail.count(), 1);
});

test('等待回复时打断会取消模型请求，示例不调用模型，自由对话只改变台词', async (t) => {
  const { cmd, calls, say, trust, scene, speech, finish, choose, pending } = await open(t);
  await cmd('stage').click();
  const stalled = once(pending, 'waiting', { signal: AbortSignal.timeout(5000) });
  await say(pause);
  await stalled;
  const aborted = once(pending, 'aborted', { signal: AbortSignal.timeout(5000) });
  await cmd('cancel').click();
  await aborted;
  await scene('空白磁带');
  await trust(3);
  await choose(0);
  await finish();
  assert.equal(calls.length, 1);
  await scene('别挂电话');
  await trust(5);
  await speech('你现在心情好些了吗？');
  assert.equal(calls[1].mode, 'guided');
  assert.equal(calls[1].pulse, '');
  assert.equal(calls[1].history.length, 1);
  assert.match(calls[1].history[0].input, /我也怕/);
  await finish();
  await scene('别挂电话');
  await trust(5);
});

test('固定演出使用本地分支，启用模型后手动输入也不发送', async (t) => {
  const { page, cmd, calls, submit, say, trust, scene, finish } = await open(t);
  await cmd('mode').click();
  await page.locator('#editForm input[name="mode"][value="fixed"]').check();
  await submit();
  await cmd('stage').click();
  await say('为什么会停在第七秒？');
  await page.locator('.subtitle div').filter({ hasText: '第八秒' }).waitFor();
  await finish();
  await scene('没说完的话');
  await trust(2);
  assert.equal(calls.length, 0);
});

test('即兴语音结束前可以打断，回放不重复加分或向模型发送请求', async (t) => {
  const { page, cmd, calls, trust, scene, speech, finish } = await open(t);
  await cmd('stage').click();
  await speech(backup);
  await cmd('cancel').click();
  await page.clock.runFor(10000);
  await scene('空白磁带');
  await trust(3);
  await speech(backup);
  assert.deepEqual(calls[1].history, []);
  await finish();
  await trust(4);
  await cmd('replay').click();
  await page
    .locator('.subtitle div')
    .filter({ hasText: answer(backup).line })
    .waitFor();
  await finish();
  assert.equal(calls.length, 2);
  await trust(4);
  await cmd('undo').click();
  await trust(3);
});

test('仅发送最近十二轮，信任不会超过上限', async (t) => {
  const { cmd, calls, trust, speech, finish } = await open(t);
  await cmd('stage').click();
  for (let i = 1; i <= 14; i++) {
    await speech('再聊' + i);
    await finish();
  }
  await trust(10);
  assert.deepEqual(
    calls.at(-1).history.map((h) => h.input),
    Array.from({ length: 12 }, (_, i) => '再聊' + (i + 2)),
  );
});
test('钉住关键对话，十二轮后仍可回忆并转成可编辑的正式分支', async (t) => {
  const { page, cmd, calls, speech, finish, submit } = await open(t);
  await cmd('stage').click();
  await speech(backup);
  await finish();
  await cmd('logs').click();
  await cmd('pin').click();
  await cmd('live').click();
  for (let k = 1; k <= 13; k++) {
    await speech('再聊' + k);
    await finish();
  }
  assert.equal(calls.at(-1).history.length, 12);
  assert.equal(calls.at(-1).history[0].input, backup);
  await cmd('logs').click();
  await page.locator('[data-cmd=capture]').last().click();
  assert.equal(await page.locator('[name=example]').inputValue(), backup);
  assert.equal(await page.locator('[name=to]').inputValue(), 'call');
  await submit();
  assert.equal(await page.locator('.pathItem').count(), 3);
  assert.equal(await page.locator('.edgeTag').count(), 7);
});

async function configureGesture(ctx, manual = false) {
  const { cmd, page, submit } = ctx;
  await cmd('mode').click();
  await page.locator('#gestureBox summary').click();
  if (manual) await page.click('[data-policy=custom]');
  await page.fill('[name=gestureName]', '轻轻点头');
  await page.fill('[name=gestureKey]', 'nod_soft');
  await submit();
}
test('即兴时先说完再点头，打断不改状态，成功后留在本场，写入分支时保留动作', async (t) => {
  const ctx = await open(t);
  const { page, cmd, submit, calls, trust, scene, speech, finish } = ctx;
  await configureGesture(ctx);
  await cmd('stage').click();
  for (const cancel of [true, false]) {
    await speech(nod);
    assert.deepEqual(calls.at(-1).gestures, [{ id: 'nod_soft', label: '轻轻点头' }]);
    assert.deepEqual(calls.at(-1).history, []);
    await trust(3);
    await page.clock.runFor(1620);
    assert.match(await page.locator('#take').innerText(), /轻轻点头/);
    await trust(3);
    if (cancel) await cmd('cancel').click();
    await finish();
    await trust(cancel ? 3 : 4);
    await scene('空白磁带');
  }
  await cmd('logs').click();
  await cmd('capture').click();
  assert.equal(await page.locator('[name=actionId]').inputValue(), 'nod_soft');
  await submit();
  assert.equal(await page.locator('.pathItem').count(), 3);
  assert.equal(await page.locator('.sceneItem').count(), 6);
});
test('未授权动作无法执行，重命名会同步勾选，场景切回固定模式后撤销许可', async (t) => {
  const ctx = await open(t);
  const { page, cmd, submit, trust, scene, say } = ctx;
  await cmd('stage').click();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/perform')),
    say(nod),
  ]);
  assert.equal(response.status(), 502);
  await page.locator('#say').waitFor();
  await trust(3);
  await scene('空白磁带');
  await cmd('script').click();
  await configureGesture(ctx, true);
  await cmd('motion').click();
  await page.locator('.navItem').last().click();
  await page.locator('.editorForm [data-bind$=".id"]').fill('nod_updated');
  await cmd('apply').click();
  await cmd('mode').click();
  assert.equal(await page.locator('#gestureBox :checked').inputValue(), 'nod_updated');
  await page.check('[name=mode][value=fixed]');
  await submit();
  await cmd('mode').click();
  await page.check('[name=mode][value=free]');
  assert.equal(await page.locator('#gestureBox input:checked').inputValue(), 'nod_updated');
});
