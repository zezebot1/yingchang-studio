'use strict';

// 真实 Chrome、临时工作台服务和本机模型替身。手动完成数字人接口的 Promise，不依赖播放计时。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');
const checkProject = require('./schema.js');

const htmlPath =
  process.env.YING_FILE ||
  process.argv[2] ||
  [path.join(__dirname, 'yingchang.html'), path.join(__dirname, '..', 'yingchang.html')].find(fs.existsSync);
const action = (id, label, use, pose = '桌前') => ({
  id,
  label,
  use,
  from: pose,
  to: pose,
  ms: 900,
  shot: 'face',
});
const nod = action('nod_desk_07', '轻轻点头', 'gesture');
const seal = action('seal_letter', '封好信封', 'plot');
const branch = (id, to, name, line, actionId, delta) => ({
  id,
  to,
  name,
  line,
  actionId,
  example: name,
  keywords: name,
  emotion: '平静',
  effect: { key: 'trust', delta },
});
const project = {
  version: 1,
  title: '一封迟到的信',
  actor: '闻秋',
  actorId: 'wen_qiu',
  setup: '旧同学请你帮她回信。',
  variables: [{ id: 'trust', name: '信任', initial: 3 }],
  actions: [
    nod,
    seal,
    action('nod_standing', '站着点头', 'gesture', '门口'),
    action('preview_nod', '点头预演', 'preview'),
  ],
  nodes: [
    {
      id: 'ask',
      name: '沉默的信纸',
      line: '你能陪我吗？',
      ending: false,
      mode: 'free',
      pulse: 'trust',
      pose: '桌前',
      branches: [branch('together', 'read', '一起读', '我们一起读。', '', 2)],
    },
    {
      id: 'read',
      name: '落款之前',
      line: '这就封起来吗？',
      ending: false,
      mode: 'guided',
      pose: '桌前',
      branches: [
        branch('seal', 'end', '封好它', '好，我来封。', seal.id, -1),
        branch('wait', 'ask', '再想想', '那就再看看吧。', '', 0),
      ],
    },
    { id: 'end', name: '明日投递', line: '明早我会去邮局。', ending: true, pose: '桌前', branches: [] },
  ],
};
const stay = { input: '我愿意等你。', line: '那我就放心了。', branchId: null, delta: 1, gestureId: nod.id };
const advance = {
  input: '让我和你一块看看吧。',
  line: '好，我们一起看这封信。',
  branchId: 'together',
  delta: 0,
  gestureId: nod.id,
};
const guided = {
  input: '是写给你的老朋友吗？',
  line: '嗯，是我的同桌。',
  branchId: null,
  delta: 0,
  gestureId: nod.id,
};
const finish = { input: '信写好了，可以封口了。', line: '那我这就把信封好。', branchId: 'seal', delta: 0 };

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

function installBridge() {
  // 允许已中断的接口迟到返回，以验证旧轮次无法提交或影响下一轮。
  window.events = [];
  window.pending = [];
  const wait = (event, signal) =>
    new Promise((resolve, reject) => {
      const index = window.pending.push({ resolve, reject }) - 1;
      window.events.push(event);
      signal.addEventListener('abort', () => window.events.push(['abort', index]), { once: true });
    });
  window.sevenBridge = {
    mount(el, actor) {
      window.events.push(['mount', el.id, actor]);
    },
    speak({ actor, line, emotion }, signal) {
      return wait(['speak', actor, line, emotion], signal);
    },
    act({ actor, action }, signal) {
      return wait(['act', actor, action], signal);
    },
  };
}

async function open(t) {
  assert.ok(htmlPath && fs.existsSync(htmlPath), '需要已构建的 yingchang.html');
  assert.deepEqual(checkProject(project), []);
  assert.ok(project.nodes.every((n) => !Object.hasOwn(n, 'gestures')));
  const errors = [],
    requests = [],
    calls = [];
  const dataDir = fs.mkdtempSync(path.join(__dirname, '.auto-test-'));
  let studio, browser, nextReply;
  const model = http.createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/v1/chat/completions');
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert.equal(body.model, 'test-actor');
      const data = JSON.parse(body.messages[1].content);
      calls.push(data);
      assert.equal(data.input, nextReply.input, '同一轮只能请求一次模型');
      const { input, ...reply } = nextReply;
      nextReply = null;
      const content = JSON.stringify({ ...reply, emotion: '释然', reason: '回应朋友' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));
    } catch (e) {
      errors.push(e.message);
      res.writeHead(500).end();
    }
  });
  t.after(async () => {
    await browser?.close();
    await Promise.all([stop(studio), stop(model)]);
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
    assert.deepEqual(errors, []);
  });
  const env = { YING_LLM_URL: (await listen(model)) + '/v1/chat/completions', YING_LLM_MODEL: 'test-actor' };
  studio = createServer({ htmlPath: path.resolve(htmlPath), dataDir, env });
  const origin = await listen(studio);
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(installBridge);
  await p.route('**/*', (route) => {
    const request = route.request();
    if (request.url() === origin + '/api/perform') requests.push(request.postDataJSON());
    if (request.url().startsWith(origin + '/')) return route.continue();
    errors.push(request.url());
    return route.abort();
  });
  const click = (name) =>
    p
      .locator('button[data-cmd="' + name + '"]:visible')
      .first()
      .click();
  const [status] = await Promise.all([p.waitForResponse(origin + '/api/status'), p.goto(origin)]);
  assert.deepEqual(await status.json(), { model: 'test-actor', ready: true });
  await p.locator('#node0').waitFor();
  await click('library');
  await p.locator('#upload').setInputFiles({
    name: 'automatic.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await p.locator('#node0').filter({ hasText: project.nodes[0].name }).waitFor();
  await click('liveConfig');
  assert.equal(await p.inputValue('#liveRoute'), 'server');
  await p.click('#editForm button[type=submit]');
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await click('stage');
  const events = () => p.evaluate(() => window.events);
  const settle = (index, fail = false) =>
    p.evaluate(
      ([i, fail]) => {
        const wait = window.pending[i];
        if (fail) wait.reject(Error('数字人动作播放失败'));
        else wait.resolve();
      },
      [index, fail],
    );
  const scene = async (index, trust) => {
    assert.ok((await p.innerText('#chapter')).includes(project.nodes[index].name));
    assert.equal(await p.getAttribute('.worldMonitor .stat progress', 'value'), String(trust));
  };
  await scene(0, 3);
  assert.deepEqual(await events(), [['mount', 'host', project.actorId]]);
  assert.equal(calls.length, 0);

  async function send(reply, mode, status = 200) {
    const count = calls.length;
    nextReply = reply;
    await p.fill('#say', reply.input);
    const [response] = await Promise.all([
      p.waitForResponse(origin + '/api/perform'),
      p.press('#say', 'Enter'),
    ]);
    assert.equal(requests.length, count + 1);
    assert.equal(calls.length, count + 1);
    const data = calls.at(-1);
    assert.deepEqual(requests.at(-1), data);
    assert.equal(data.mode, mode);
    assert.equal(data.autoMotion, true);
    assert.deepEqual(data.gestures, [{ id: nod.id, label: nod.label }]);
    assert.equal(response.status(), status);
    return data;
  }
  async function startAction(reply, mode, action = nod) {
    const before = await events();
    const index = await p.evaluate(() => window.pending.length);
    const data = await send(reply, mode);
    await p.waitForFunction((i) => window.pending.length > i, index);
    const speech = ['speak', project.actorId, reply.line, '释然'];
    assert.deepEqual(await events(), [...before, speech], '台词播完前绝不能执行动作');
    await settle(index);
    await p.waitForFunction((i) => window.pending.length > i + 1, index);
    assert.deepEqual(await events(), [...before, speech, ['act', project.actorId, action]]);
    assert.ok((await p.innerText('#take')).includes(action.label));
    return { index: index + 1, data };
  }
  const idle = () => p.locator('[data-cmd=cancel]:visible').waitFor({ state: 'hidden' });
  return { p, click, scene, events, startAction, settle, send, idle, calls, requests };
}

test('无逐场名单时，一次模型回复驱动自由留场、无绑定转场和引导留场，剧情动作不能叠加', async (t) => {
  const { p, scene, events, startAction, settle, send, idle, calls, requests } = await open(t);
  const first = await startAction(stay, 'free');
  await scene(0, 3);
  await settle(first.index);
  await idle();
  await scene(0, 4);
  const route = await startAction(advance, 'free');
  assert.equal(route.data.options.find((b) => b.id === advance.branchId).action, '');
  await scene(0, 4);
  await settle(route.index);
  await idle();
  await scene(1, 6);
  const here = await startAction(guided, 'guided');
  await settle(here.index);
  await idle();
  await scene(1, 6);
  const before = await events();
  await send({ ...finish, input: '先点头再封信。', gestureId: nod.id }, 'guided', 502);
  await idle();
  await scene(1, 6);
  assert.deepEqual(await events(), before, '叠加动作的错误回复不应启动演出');
  const last = await startAction(finish, 'guided', seal);
  assert.equal(last.data.options.find((b) => b.id === finish.branchId).action, seal.label);
  assert.deepEqual(
    last.data.history.map((h) => h.input),
    [stay.input, advance.input, guided.input],
  );
  await scene(1, 6);
  await settle(last.index);
  await p.locator('.ending').waitFor();
  await scene(2, 5);
  assert.deepEqual(
    (await events()).filter((e) => e[0] === 'act').map((e) => e[2].id),
    [nod.id, nod.id, nod.id, seal.id],
  );
  assert.equal(calls.length, 5);
  assert.equal(requests.length, 5);
});

test('自动动作被打断或失败均不推进，不污染记忆，旧动作迟到完成也不会抢先提交', async (t) => {
  const { p, click, scene, events, startAction, settle, idle, calls } = await open(t);
  const interrupted = await startAction(advance, 'free');
  await click('cancel');
  await idle();
  assert.deepEqual((await events()).at(-1), ['abort', interrupted.index]);
  assert.equal(await p.inputValue('#say'), advance.input);
  await scene(0, 3);
  const failed = await startAction(advance, 'free');
  assert.deepEqual(failed.data.history, []);
  await settle(interrupted.index);
  await scene(0, 3);
  assert.equal(await p.locator('[data-cmd=cancel]').isVisible(), true);
  await settle(failed.index, true);
  await idle();
  await scene(0, 3);
  assert.equal(await p.inputValue('#say'), advance.input);
  const retry = await startAction(advance, 'free');
  assert.deepEqual(retry.data.history, []);
  await settle(retry.index);
  await idle();
  await scene(1, 5);
  assert.equal(calls.length, 3);
});

test('模型不能点用名单以外的动作，有候选时也允许只说话', async (t) => {
  const { p, scene, events, settle, send, idle, calls } = await open(t);
  const before = await events();
  for (const action of project.actions.slice(1)) {
    await send({ ...stay, gestureId: action.id }, 'free', 502);
    await idle();
    assert.deepEqual(await events(), before);
    await scene(0, 3);
  }
  const plain = { ...stay, gestureId: null };
  const data = await send(plain, 'free');
  assert.deepEqual(data.history, []);
  await p.waitForFunction(() => window.pending.length === 1);
  await scene(0, 3);
  await settle(0);
  await idle();
  await scene(0, 4);
  assert.deepEqual(await events(), [...before, ['speak', project.actorId, plain.line, '释然']]);
  assert.equal(calls.length, 4);
});
