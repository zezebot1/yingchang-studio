'use strict';

// node --test workflow-ui.test.cjs
// Real browser, isolated local service, SQLite and IndexedDB. Meshy requests end in
// the injected in-process stub. Only the optional chat stub listens on loopback.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');
const check = require('./schema.js');

const here = (name) => path.join(__dirname, name);
const htmlPath =
  process.env.YING_FILE ||
  process.argv[2] ||
  [here('yingchang.html'), here('../yingchang.html')].find(fs.existsSync);
const photo = here('wf-body.jpg'),
  video = [here('lan/nod_soft.mp4'), here('../lan/nod_soft.mp4')].find(fs.existsSync);
const api = 'https://api.meshy.ai/openapi/v2',
  modelId = 'local-model-37',
  rigId = 'local-rig-81';
const key = 'fake-meshy-ui-credential',
  chatKey = 'fake-chat-ui-credential';
const asset = (id) =>
  'https://assets.meshy.ai/mock/tasks/' + id + '/output/model.glb?Signature=private-fixture';
const command = (p, word) => p.locator('[data-wf="' + word + '"]:visible').first();
const playMotion = (p, name) => p.locator('[data-wf=preview][data-value="' + name + '"]:visible').first();
const actorReady = (p) =>
  p
    .locator('.wvstatus')
    .filter({ hasText: /[1-9]\d* 根骨骼/ })
    .waitFor();
async function preview(p, id) {
  await actorReady(p);
  const button = playMotion(p, id);
  const before = await button.locator('.wtriangle').innerHTML();
  await button.click();
  const changed = ({ id, before, playing }) => {
    const icon = document.querySelector('.motionRoom [data-wf=preview][data-value="' + id + '"] .wtriangle');
    return !!icon && (icon.innerHTML !== before) === playing;
  };
  await p.waitForFunction(changed, { id, before, playing: true });
  await p.waitForFunction(changed, { id, before, playing: false });
}
const send = async (p, text) => {
  await p.locator('.wcompose textarea').fill(text);
  await command(p, 'send').click();
  await command(p, 'apply').waitFor();
};
let browser;
before(async () => {
  assert.ok(htmlPath && fs.existsSync(htmlPath), '请先构建工作台。');
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
});
after(async () => browser?.close());

function meshy(log, errors) {
  const task = (id, done) =>
    Response.json(
      {
        id,
        type: id === modelId ? 'image-to-3d' : 'rig',
        status: done ? 'SUCCEEDED' : 'PENDING',
        progress: done ? 100 : 0,
        expires_at: done ? Date.now() + 3600000 : null,
        output: !done
          ? null
          : id === modelId
            ? { model_urls: { glb: asset(id) } }
            : { rigged_character_glb_url: asset(id) },
      },
      { status: done ? 200 : 202, headers: { 'Retry-After': '1' } },
    );
  return async (url, options) => {
    const { method, headers } = options;
    if (url.startsWith(api + '/') && headers.Authorization !== 'Bearer ' + key)
      errors.push('任务请求凭据不正确');
    if (method === 'POST' && [api + '/image-to-3d', api + '/rigging'].includes(url)) {
      const id = url.endsWith('/rigging') ? rigId : modelId;
      log.submissions.push({ id, body: JSON.parse(options.body) });
      return task(id, false);
    }
    for (const id of [modelId, rigId]) {
      if (method === 'GET' && url === api + '/tasks/' + id) return task(id, true);
      if (method === 'GET' && url === asset(id)) {
        if (headers.Authorization) errors.push('签名地址收到凭据');
        log.downloads.push(id);
        const file = id === modelId ? 'lan-static.glb' : 'lan-rig.glb';
        return new Response(fs.readFileSync(here(file)), { headers: { 'Content-Type': 'model/gltf-binary' } });
      }
    }
    errors.push('出现意料之外的建模请求');
    return new Response(null, { status: 404 });
  };
}

async function canvas(t, dialogue = false) {
  const dir = fs.mkdtempSync(here('.test-wf-ui-'));
  const servers = [],
    errors = [],
    log = { submissions: [], downloads: [], chats: [], writes: [] };
  const env = { MESHY_API_KEY: key };
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 940 },
    locale: 'zh-CN',
    serviceWorkers: 'block',
  });
  t.after(async () => {
    await ctx.close();
    for (const server of servers.reverse()) {
      const done = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await done;
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    assert.deepEqual(errors, []);
  });
  const listen = async (server) => {
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  };
  if (dialogue) {
    const host = await listen(
      http.createServer(async (req, res) => {
        if (
          req.method !== 'POST' ||
          req.url !== '/v1/chat/completions' ||
          req.headers.authorization !== 'Bearer ' + chatKey
        )
          errors.push('对话接口地址或鉴权不正确');
        const chunks = [];
        for await (const part of req) chunks.push(part);
        log.chats.push(JSON.parse(Buffer.concat(chunks)));
        const result = {
          reply: '拟改为《星间晚邮》，保留已有选择。',
          project: null,
          edits: [{ op: 'rename', title: '星间晚邮' }],
          intents: [{ type: 'step', step: 'story' }],
        };
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }],
          }),
        );
      }),
    );
    Object.assign(env, {
      YING_LLM_URL: host + '/v1/chat/completions',
      YING_LLM_MODEL: 'test-text',
      YING_LLM_KEY: chatKey,
    });
  }
  const origin = await listen(createServer({ htmlPath, env, dataDir: dir, avatarFetch: meshy(log, errors) }));
  await ctx.route('**/*', (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (/^https?:$/.test(url.protocol) && url.origin !== origin) {
      errors.push('页面尝试访问外站 ' + url.hostname);
      return route.abort();
    }
    if (req.method() === 'POST') log.writes.push(url.pathname);
    if ([key, chatKey].some((x) => JSON.stringify(req.headers()).includes(x)))
      errors.push('浏览器收到服务凭据');
    return route.continue();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(18000);
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 260)));
  const [status] = await Promise.all([
    p.waitForResponse(origin + '/api/status'),
    p.goto(origin + '/?view=canvas'),
  ]);
  assert.equal((await status.json()).ready, dialogue);
  await command(p, 'new').waitFor();
  return { p, log };
}

// Observe the saved copy rather than mutating app state or assuming a debounce delay.
async function saved(p, accept = () => true, reason = '等待本机草稿') {
  const until = Date.now() + 14000;
  do {
    const doc = await p.evaluate(async () => {
      const key = localStorage.getItem('yc-studio-last-2');
      if (!key) return null;
      const item = await window.Vault.load(key);
      if (!item?.flow) return null;
      return {
        key,
        project: item.project,
        moves: item.flow.direction?.find((d) => d.id === 'opening')?.moves || [],
        custom: item.flow.custom || [],
        selected: item.flow.selected,
        notes: item.flow.notes,
      };
    });
    if (doc && accept(doc)) {
      assert.deepEqual(check(doc.project), []);
      return doc;
    }
    await wait(100);
  } while (Date.now() < until);
  assert.fail(reason + '超时。' + (await p.locator('body').innerText()).slice(-500));
}
async function reload(p) {
  await p.reload();
  await command(p, 'new').waitFor();
  return saved(p);
}
async function template(p) {
  await command(p, 'scriptSpace').click();
  await command(p, 'template').click();
  return saved(p, (d) => d.project.nodes.length > 3 && d.project.actions.length >= 5, '模板载入');
}
async function demo(p) {
  await actorReady(p);
  await command(p, 'useCast').click();
}
async function opening(p) {
  await command(p, 'rain').click();
  await command(p, 'startStory').click();
  await p.click('[data-us=opening]');
}

test('从空白画布打开完整模板、适应画面、带动作试演并回到画布。新建保留原草稿', async (t) => {
  const { p, log } = await canvas(t);
  const book = await template(p);
  await command(p, 'fit').click();
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await p.locator('.wnode,.wsteps').count(), 0);
  assert.ok((await p.locator('.uscene:visible').count()) > 1);
  assert.ok((await p.locator('.ulinks path[data-kind=story]').count()) > 0);
  assert.ok(
    await p.evaluate(() => {
      const area = document.querySelector('.warea').getBoundingClientRect();
      return [...document.querySelectorAll('.uscene')].every((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= area.left - 1 &&
          r.right <= area.right + 1 &&
          r.top >= area.top - 1 &&
          r.bottom <= area.bottom + 1
        );
      });
    }),
    '适应全屏应覆盖当前章节',
  );
  await command(p, 'play').click();
  await p.locator('.actorReady #avatarStage canvas').waitFor();
  const start = book.project.nodes[0];
  const branch = start.branches.find((b) => b.actionId && !b.gate && !b.requires);
  assert.ok(branch, '模板第一场需有能直接试演的动作选项。');
  const next = book.project.nodes.find((n) => n.id === branch.to);
  await p.locator('#say').fill(branch.example);
  await p.locator('#say').press('Enter');
  await p.getByText('角色动作', { exact: true }).waitFor();
  assert.ok((await p.locator('#chapter').innerText()).includes(start.name));
  await p.locator('#chapter').filter({ hasText: next.name }).waitFor();
  await p.locator('[data-cmd=flow]:visible').first().click();
  await command(p, 'fit').waitFor();
  const restored = await reload(p);
  assert.equal(restored.key, book.key);
  assert.deepEqual(restored.project, book.project);
  await command(p, 'new').click();
  const empty = await saved(p, (d) => d.key !== book.key, '创建另一张画布');
  assert.ok(empty.project.nodes.length < book.project.nodes.length);
  assert.equal(await p.evaluate(async (id) => !!(await Vault.load(id)), book.key), true);
  assert.equal((await reload(p)).key, empty.key);
  assert.equal(log.submissions.length, 0);
});

test('上传照片、建模和绑骨各自确认，下载静态与骨骼 GLB 后可预览，刷新不重复提交', async (t) => {
  const { p, log } = await canvas(t);
  await p.setInputFiles('#wphoto', photo);
  await command(p, 'generate').click();
  await command(p, 'confirmGenerate').waitFor();
  assert.equal(log.submissions.length, 0);
  await command(p, 'confirmGenerate').click();
  await p.locator('.wvstatus').filter({ hasText: '静态网格' }).waitFor();
  await command(p, 'rig').waitFor();
  await command(p, 'rig').click();
  await command(p, 'confirmRig').waitFor();
  assert.deepEqual(
    log.submissions.map((x) => x.id),
    [modelId],
  );
  assert.match(log.submissions[0].body.image_url, /^data:image\/(?:jpeg|png|webp);base64,/);
  assert.deepEqual(log.downloads, [modelId]);
  await command(p, 'confirmRig').click();
  await actorReady(p);
  assert.equal(await playMotion(p, 'nod_soft').count(), 0);
  await command(p, 'useCast').click();
  await opening(p);
  await command(p, 'motions').click();
  assert.deepEqual(
    log.submissions.map((x) => x.id),
    [modelId, rigId],
  );
  assert.equal(log.submissions[1].body.input_task_id, modelId);
  assert.deepEqual(log.downloads, [modelId, rigId]);
  await preview(p, 'nod_soft');
  await p.keyboard.press('Escape');
  const pick = p.locator('[data-player-move][value=nod_soft]');
  assert.equal(await pick.isChecked(), true);
  await pick.click();
  await p.click('[data-unify=save]');
  await saved(p, (d) => d.moves.length && !d.moves.includes('nod_soft'), '取消勾选点头');
  await pick.click();
  await p.click('[data-unify=save]');
  await saved(p, (d) => d.moves.includes('nod_soft'), '重新勾选点头');
  await reload(p);
  await command(p, 'motions').click();
  await actorReady(p);
  await playMotion(p, 'nod_soft').waitFor();
  assert.equal(log.submissions.length, 2);
  assert.equal(log.writes.filter((s) => s === '/api/avatars' || s.endsWith('/rig')).length, 2);
  const visible = await p.locator('body').innerText();
  for (const secret of [modelId, rigId, key, 'private-fixture']) assert.ok(!visible.includes(secret));
});

test('林岚动作库和本地对话可连续创作三章、增加支线、改名。确认前不改旧稿，刷新保留', async (t) => {
  const { p, log } = await canvas(t);
  await demo(p);
  const old = await saved(p);
  await send(p, '写一个火星失联的三章互动剧本');
  assert.match(await p.locator('body').innerText(), /本地工具/);
  assert.equal((await saved(p)).project.title, old.project.title);
  await command(p, 'apply').click();
  const draft = await saved(p, (d) => d.project.setup.includes('火星失联'), '应用三章草案');
  assert.equal(draft.project.chapters.length, 3);
  assert.equal(draft.project.nodes[0].mode, 'free');
  assert.equal(new Set(draft.project.nodes.filter((n) => n.route).map((n) => n.route)).size, 2);
  assert.ok(draft.project.actions.some((a) => a.id === 'nod_soft'));
  assert.ok(draft.project.nodes.some((n) => n.branches.some((b) => b.actionId === 'nod_soft')));
  await send(p, '加一条寻找证人的支线');
  assert.deepEqual((await saved(p)).project, draft.project);
  await command(p, 'apply').click();
  const extra = await saved(p, (d) => d.project.nodes.some((n) => n.route === '寻找证人'), '应用支线');
  assert.equal(extra.project.nodes.length, draft.project.nodes.length + 2);
  await send(p, '改名为《轨道月台》');
  await command(p, 'apply').click();
  const renamed = await saved(p, (d) => d.project.title === '轨道月台', '应用新名称');
  assert.deepEqual(renamed.project, { ...extra.project, title: '轨道月台' });
  const restored = await reload(p);
  assert.deepEqual(restored.project, renamed.project);
  assert.equal(await command(p, 'apply').count(), 0);
  assert.equal(log.submissions.length, 0);
});

test('已配置的本机对话接口收到当前剧本，局改只有在画布确认后才生效', async (t) => {
  const { p, log } = await canvas(t, true);
  const book = await template(p);
  await command(p, 'mode').filter({ hasText: '对话模型' }).waitFor();
  const text = '只把剧名改成星间晚邮。';
  await send(p, text);
  assert.equal(log.chats.length, 1);
  const request = log.chats[0];
  assert.equal(request.model, 'test-text');
  const body = JSON.parse(request.messages.at(-1).content);
  assert.equal(body.message, text);
  assert.equal(body.project.title, book.project.title);
  assert.equal(body.actorId, book.project.actorId);
  assert.deepEqual((await saved(p)).project, book.project);
  await command(p, 'apply').click();
  const doc = await saved(p, (d) => d.project.title === '星间晚邮', '模型提案应用');
  assert.deepEqual(doc.project, { ...book.project, title: '星间晚邮' });
  assert.equal(log.writes.filter((s) => s === '/api/workflow/chat').length, 1);
});

test(
  '上传真实点头视频在本机识别，确认后才保存到本项目，刷新仍能访问动作',
  {
    skip: !fs.existsSync(video) && '未附带本地演出样片',
    timeout: 70000,
  },
  async (t) => {
    const { p, log } = await canvas(t);
    await demo(p);
    const id = 'capture_' + createHash('sha256').update(fs.readFileSync(video)).digest('hex').slice(0, 20);
    await opening(p);
    await command(p, 'motions').click();
    await p.setInputFiles('#wvideo', video);
    await command(p, 'keep').waitFor({ timeout: 35000 });
    assert.equal((await saved(p)).custom.length, 0);
    await command(p, 'keep').click();
    const kept = await saved(p, (d) => d.custom.some((c) => c.id === id), '视频提取结果保存');
    const capture = kept.custom.find((c) => c.id === id);
    assert.ok(capture.frames.length > 10);
    assert.ok(capture.frames.some((f) => Math.abs(f[1]) > 5));
    await preview(p, id);
    assert.deepEqual((await reload(p)).custom, kept.custom);
    await command(p, 'motions').click();
    await playMotion(p, id).waitFor();
    assert.equal(log.writes.length, 0, '视频与捕获轨迹应留在本机。');
  },
);
