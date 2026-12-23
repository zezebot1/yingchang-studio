'use strict';

// 真实 Chrome → 临时映场服务 → 进程内建模替身。浏览器不会跨域访问建模厂商。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');

const htmlPath =
  process.env.YING_FILE ||
  process.argv[2] ||
  [path.join(__dirname, 'yingchang.html'), path.join(__dirname, '..', 'yingchang.html')].find(fs.existsSync);
const endpoint = 'https://company.example.invalid/avatars';
const key = 'ui-test-fake-credential';
const actorId = 'tea_house_actor';
const actorName = '槐花树下的小满';
const glbPath = path.join(__dirname, 'lan.glb');
const glbFile = () => ({ name: 'local-model.glb', mimeType: 'model/gltf-binary', buffer: localModel() });
let browser;
before(async () => {
  assert.ok(htmlPath && fs.existsSync(htmlPath), '请先构建工作台');
  browser = await chromium.launch({
    headless: true,
    channel: 'chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
});
after(async () => browser?.close());

function localModel() {
  if (fs.existsSync(glbPath)) return fs.readFileSync(glbPath);
  // 打包分发后不要求另附样片。以单个独立三角面测试同一下载与加载流程。
  const points = new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0]);
  const spec = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, 0], max: [1, 1, 0] },
    ],
    bufferViews: [{ buffer: 0, byteLength: points.byteLength }],
    buffers: [{ byteLength: points.byteLength }],
  });
  const json = Buffer.from(spec.padEnd(Math.ceil(spec.length / 4) * 4));
  const head = Buffer.alloc(20);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + points.byteLength, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(points.byteLength);
  bin.write('BIN', 4);
  return Buffer.concat([head, json, bin, Buffer.from(points.buffer)]);
}

async function studio(t, configured = true, mobile = false) {
  const dataDir = fs.mkdtempSync(path.join(__dirname, '.test-avatar-ui-'));
  const errors = [];
  const mock = { calls: [], status: 'running', progress: 37, requests: [], invalid: false, format: 'glb' };
  const server = createServer({
    htmlPath,
    dataDir,
    env: configured ? { YING_AVATAR_URL: endpoint, YING_AVATAR_KEY: key } : {},
    async avatarFetch(url, init) {
      mock.calls.push([url, init.method]);
      if (init.headers.Authorization !== 'Bearer ' + key) errors.push('公司服务未收到正确凭据');
      if (url === endpoint && init.method === 'POST') {
        const body = JSON.parse(init.body);
        mock.requests.push({ name: body.name, image: body.image.slice(0, 24) });
        return Response.json({ id: 'company_task', status: 'queued' });
      }
      if (url === endpoint + '/company_task')
        return Response.json({
          id: 'company_task',
          status: mock.status,
          progress: mock.progress,
          format: mock.format,
          driverId: actorId,
        });
      if (url === endpoint + '/company_task/file') {
        if (mock.format === '3dgs') return new Response(Buffer.from('SDK-3DGS\x00\x01\x02'));
        return new Response(mock.invalid ? Buffer.from('garbled data') : localModel());
      }
      errors.push('意外的建模请求');
      return new Response(null, { status: 400 });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 },
    locale: 'zh-CN',
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
  });
  t.after(async () => {
    await context.close();
    const done = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await done;
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3 });
    assert.deepEqual(errors, []);
  });
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin && /^https?:/.test(url.protocol)) {
      errors.push('浏览器发起跨域请求 ' + url.hostname);
      return route.abort();
    }
    if (JSON.stringify(request.headers()).includes(key)) errors.push('密钥出现在浏览器请求头中');
    return route.continue();
  });
  const p = await context.newPage();
  p.setDefaultTimeout(18000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    // 用户点击外部建模入口时仅记下目标地址，不打开第三方网页。
    window.externalLinks = [];
    window.open = (url) => {
      window.externalLinks.push(String(url));
      return null;
    };
    document.addEventListener(
      'click',
      (e) => {
        const a = e.target.closest('a[href]');
        if (a && /^https?:/.test(a.protocol) && a.origin !== location.origin) {
          window.externalLinks.push(a.href);
          e.preventDefault();
        }
      },
      true,
    );
  });
  await Promise.all([
    p.waitForResponse((r) => r.url() === origin + '/api/avatars' && r.request().method() === 'GET'),
    p.goto(origin + '/?view=avatars'),
  ]);
  await p.locator('#avProvider').waitFor();
  const card = p.locator('#avCards .avCard').filter({ hasText: actorName }).first();
  async function photo() {
    const png = await p.evaluate(() => {
      // 合成色块只用于测试浏览器图片解码和文件选择，不读取本机照片。
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#6346ba';
      g.fillRect(0, 0, 512, 512);
      return c.toDataURL('image/png').split(',')[1];
    });
    await p.setInputFiles('#avFile', {
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    });
    await p.locator('#avPhoto').waitFor();
    await p.fill('#avName', actorName);
  }
  async function create() {
    await photo();
    assert.equal(mock.calls.length, 0);
    assert.ok(!(await p.isChecked('#avConsent')));
    await p.check('#avConsent');
    const [response] = await Promise.all([
      p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === origin + '/api/avatars'),
      p.click('#avGenerate'),
    ]);
    assert.equal(response.status(), 201);
    assert.equal(mock.requests.length, 1);
    assert.equal(mock.requests[0].name, actorName);
    assert.match(mock.requests[0].image, /^data:image\/(png|jpeg);base64,/);
    await card.waitFor();
    const view = await response.json();
    assert.equal(view.status, 'queued');
    assert.equal(JSON.stringify(view).includes(key), false);
    return origin + '/api/avatars/' + view.id;
  }
  return { p, mock, card, photo, create };
}

async function assertLoaded(p, name) {
  await p.waitForFunction(
    (n) =>
      document.querySelector('#avActor')?.textContent === n && !document.querySelector('#avCast')?.disabled,
    name,
  );
  await p.locator('#avViewport canvas[aria-label="数字人三维视窗"]').waitFor();
  assert.equal(await p.isHidden('#avLoading'), true);
  assert.equal(await p.isHidden('#avNotice'), true);
  if (fs.existsSync(glbPath)) await p.locator('#avActions button[data-av="motion"]').first().waitFor();
}

test('未配置公司服务时只能手动建模，切换 Tripo 不自动发送图片，主动提交后保留待导入卡片', async (t) => {
  const { p, mock, photo, card } = await studio(t, false, true);
  assert.equal(await p.inputValue('#avProvider'), 'company');
  await photo();
  await p.check('#avConsent');
  assert.equal(await p.isDisabled('#avGenerate'), true);
  await p.selectOption('#avProvider', 'tripo');
  assert.equal(await p.isChecked('#avConsent'), false);
  assert.equal((await p.evaluate(() => window.externalLinks)).length, 0);
  await p.check('#avConsent');
  await p.click('#avGenerate');
  await card.waitFor();
  assert.ok((await p.evaluate(() => window.externalLinks)).some((url) => /tripo3d\.ai/i.test(url)));
  await p.reload();
  await card.waitFor();
  assert.match(await card.innerText(), /待导入/);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-av=attach]')]);
  await chooser.setFiles(glbFile());
  await assertLoaded(p, actorName);
  assert.equal(await p.locator('#avCards .avCard').count(), 2);
  assert.match(await card.innerText(), /可用/);
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.equal(mock.calls.length, 0);
});

test('未配置生成服务仍可导入本机 GLB、切换视角、重载后进入试演', async (t) => {
  const { p, mock } = await studio(t, false);
  await p.setInputFiles('#avImport', glbFile());
  await assertLoaded(p, 'local-model');
  await p.click('#avPort');
  assert.equal(await p.getAttribute('#avPort', 'aria-pressed'), 'true');
  await p.click('#avSpin');
  assert.equal(await p.getAttribute('#avSpin', 'aria-pressed'), 'true');
  await p.reload();
  await p.locator('#avCards .avCard').filter({ hasText: 'local-model' }).click();
  await assertLoaded(p, 'local-model');
  if (fs.existsSync(glbPath)) {
    const motion = p.locator('#avActions [data-av=motion]').first();
    await motion.click();
    await p.locator('#avActions .playing').waitFor();
    await p.locator('#avActions .playing').waitFor({ state: 'hidden', timeout: 30000 });
  }
  await p.click('#avCast');
  await p.locator('#node0').waitFor();
  await p.locator('[data-cmd=stage]:visible').first().click();
  await p.locator('.stage.actorReady #avatarStage canvas').waitFor();
  assert.equal(mock.calls.length, 0);
});

test('图片仅在确认后提交，刷新恢复同一任务，成功下载模型后可将角色用于作品', async (t) => {
  const { p, mock, card, create } = await studio(t);
  const url = await create();
  await p.locator('#avProgress').getByText('37%').waitFor();
  mock.status = 'succeeded';
  mock.progress = 100;
  const downloaded = p.waitForResponse((r) => r.url() === url + '/file');
  await p.reload();
  await card.waitFor();
  assert.equal((await downloaded).status(), 200);
  assert.equal(mock.requests.length, 1);
  await assertLoaded(p, actorName);
  await castWithDriver(p);
});

async function castWithDriver(p) {
  await p.click('#avCast');
  await p.locator('#node0').waitFor();
  const click = (cmd) =>
    p
      .locator('[data-cmd="' + cmd + '"]:visible')
      .first()
      .click();
  await click('info');
  assert.equal(await p.inputValue('#editForm [name=actor]'), actorName);
  assert.equal(await p.inputValue('#editForm [name=actorId]'), actorId);
}

test('自研私有 3DGS 不冒充网页可见模型，允许带驱动编号移交自研播放器', async (t) => {
  const { p, mock, create } = await studio(t);
  mock.format = '3dgs';
  mock.status = 'succeeded';
  mock.progress = 100;
  await create();
  await p
    .locator('#avLoading')
    .getByText(/自研|驱动|播放器/)
    .waitFor();
  assert.equal(await p.locator('#avViewport canvas').count(), 0);
  assert.equal(await p.isDisabled('#avCast'), false);
  await castWithDriver(p);
  assert.equal(mock.requests.length, 1);
});

test('模型文件损坏时不会误标为可用，也不会在后台重新扣费建模', async (t) => {
  const { p, mock, card, create } = await studio(t);
  mock.invalid = true;
  mock.status = 'succeeded';
  mock.progress = 100;
  const [download] = await Promise.all([
    p.waitForResponse((r) => /\/api\/avatars\/[^/]+\/file$/.test(r.url())),
    create(),
  ]);
  assert.equal(download.status(), 502);
  assert.equal(mock.requests.length, 1);
  await p.locator('#avProgress').getByText(/重试/).waitFor();
  assert.doesNotMatch(await card.innerText(), /可用/);
  assert.equal(await p.isDisabled('#avCast'), true);
  mock.invalid = false;
  await p.click('[data-av=refresh]');
  await assertLoaded(p, actorName);
  assert.equal(mock.requests.length, 1);
});

test('本地文件格式错误不覆盖原先角色，远端任务失败保留重试入口', async (t) => {
  const { p, mock, card, create } = await studio(t);
  await p.setInputFiles('#avImport', {
    name: 'broken.glb',
    mimeType: 'model/gltf-binary',
    buffer: Buffer.from('bad'),
  });
  await p.locator('#avNotice').getByText(/GLB/).waitFor();
  assert.equal(await p.locator('#avCards .avCard').count(), 1);
  await p.setInputFiles('#avFile', {
    name: 'invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('bad'),
  });
  await p.locator('#avNotice').getByText(/图片/).waitFor();
  assert.equal(await p.isDisabled('#avGenerate'), true);
  assert.equal(mock.calls.length, 0);
  mock.status = 'failed';
  await create();
  await p.locator('[data-av=again]').waitFor();
  assert.match(await card.innerText(), /失败/);
  assert.equal(await p.isDisabled('#avCast'), true);
  assert.equal(mock.requests.length, 1);
});
