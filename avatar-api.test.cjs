'use strict';

// 本机 HTTP + 临时数据库。所有出站请求由注入的替身捕获，不读取环境凭据。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createServer } = require('./server.cjs');

const image =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=';
const company = 'https://avatar.example.invalid/v1/jobs';
const tripo = 'https://openapi.tripo3d.ai/v3';
const env = {
  YING_AVATAR_URL: company,
  YING_AVATAR_KEY: 'private-company-fixture',
  TRIPO_API_KEY: 'private-tripo-fixture',
};
const body = { name: '小禾', image, provider: 'company' };
const ok = (data) => Response.json(data);
const tripoOk = (data) => ok({ code: 0, data });
const task = { id: 'remote-123', status: 'succeeded', progress: 100, format: '3dgs', driverId: 'actor_123' };

function glb(extra = {}) {
  const text = JSON.stringify({ asset: { version: '2.0' }, ...extra });
  const json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4));
  const head = Buffer.alloc(20);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + json.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  return Buffer.concat([head, json]);
}

async function api(t, upstream, options = {}) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.test-avatar-'));
  const calls = [];
  let server, origin;
  async function stop() {
    if (!server?.listening) return;
    const done = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await done;
  }
  async function restart(settings = env) {
    await stop();
    server = createServer({
      ...options,
      env: settings,
      dataDir: dir,
      avatarFetch: async (url, init) => {
        calls.push({ url, ...init });
        return upstream(url, init);
      },
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  t.after(async () => {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  await restart(options.env || env);
  const fetchLocal = (suffix, payload, headers = {}) =>
    fetch(origin + '/api/avatars' + suffix, {
      method: payload ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Ying-Client': 'studio', Origin: origin, ...headers },
      body: payload && JSON.stringify(payload),
    });
  async function json(suffix, payload, expected = 200, headers = {}) {
    const res = await fetchLocal(suffix, payload, headers);
    const text = await res.text();
    assert.equal(res.status, expected, text.slice(0, 180));
    for (const secret of [
      env.YING_AVATAR_KEY,
      env.TRIPO_API_KEY,
      'remote-123',
      'signature-secret',
      'private-file-token',
    ])
      assert.ok(!text.includes(secret), '不应泄露服务凭据、原始任务编号或签名');
    const data = JSON.parse(text);
    if (expected >= 400) assert.match(data.error, /[\u4e00-\u9fa5]/);
    return data;
  }
  return { calls, restart, dir, fetchLocal, json };
}

test('未配置时不请求任何外部服务，地址只允许 HTTPS 或本机 HTTP', async (t) => {
  const { json, restart, calls } = await api(t, () => assert.fail(), { env: {} });
  assert.deepEqual(await json(''), { providers: [] });
  await json('', body, 503);
  await json('', { ...body, provider: 'tripo' }, 503);
  for (const bad of [
    'http://remote.example.invalid/jobs',
    'https://a:b@provider.invalid/',
    'https://a.invalid/?key=abc',
  ]) {
    await restart({ YING_AVATAR_URL: bad });
    assert.deepEqual(await json(''), { providers: [] });
  }
  await restart({ YING_AVATAR_URL: 'http://127.0.0.1:9000/jobs' });
  assert.deepEqual(await json(''), { providers: ['company'] });
  assert.equal(calls.length, 0);
});

test('公司任务可以重启后继续，原图和签名不入库，私有资产仅由配置的任务路径读取', async (t) => {
  let done = false;
  const file = Buffer.concat([
    Buffer.from(
      'ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float scale_0\nproperty float rot_0\nproperty float opacity\nend_header\n',
    ),
    Buffer.alloc(12),
  ]);
  const { json, calls, restart, dir, fetchLocal } = await api(t, (url, req) => {
    if (req.method === 'POST') return ok({ id: task.id });
    if (url.endsWith('/file')) return new Response(file);
    return ok(
      done
        ? { ...task, fileUrl: 'https://other.invalid/signature-secret' }
        : { id: task.id, progress: 37, status: 'running' },
    );
  });
  assert.deepEqual(await json(''), { providers: ['company', 'tripo'] });
  const created = await json('', body, 201);
  assert.match(created.id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(created, {
    id: created.id,
    provider: 'company',
    name: body.name,
    status: 'queued',
    progress: 0,
  });
  assert.deepEqual(JSON.parse(calls[0].body), { name: body.name, image });
  const suffix = '/' + created.id;
  await restart();
  assert.equal((await json(suffix)).progress, 37);
  await json(suffix + '/file', undefined, 409);
  done = true;
  const info = await json(suffix);
  assert.equal(info.driverId, task.driverId);
  assert.equal(info.format, '3dgs');
  assert.equal(info.fileUrl, '/api/avatars' + suffix + '/file');
  const response = await fetchLocal(suffix + '/file');
  assert.equal(response.headers.get('Content-Type'), 'application/octet-stream');
  assert.match(response.headers.get('Content-Disposition'), /attachment.*avatar\.3dgs/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), file);
  assert.equal(calls[0].url, company);
  assert.equal(calls.at(-1).url, company + '/' + task.id + '/file');
  for (const call of calls) {
    assert.equal(call.redirect, 'error');
    assert.equal(call.headers.Authorization, 'Bearer ' + env.YING_AVATAR_KEY);
    assert.ok(call.url.startsWith(company));
  }
  for (const name of fs.readdirSync(dir)) {
    const db = fs.readFileSync(path.join(dir, name));
    for (const secret of [image, created.id, env.YING_AVATAR_KEY, 'signature-secret'])
      assert.ok(!db.includes(secret));
  }
  const count = calls.length;
  await restart({ ...env, YING_AVATAR_URL: company + '-different' });
  await json(suffix, undefined, 404);
  assert.equal(calls.length, count);
});

test('Tripo v3 按官方流程上传、生成、查进度，下载时刷新签名且不转发认证', async (t) => {
  const signed = 'https://cdn.tripo3d.ai/results/file.glb?token=signature-secret-';
  let phase = 'running',
    poll = 0,
    mode = 'ok';
  const file = glb();
  const { json, fetchLocal, calls } = await api(t, (url) => {
    if (url === tripo + '/files') return tripoOk({ file_token: 'private-file-token' });
    if (url === tripo + '/generation/image-to-model') return tripoOk({ task_id: task.id });
    if (url === tripo + '/tasks/' + task.id) {
      poll++;
      return tripoOk({
        task_id: task.id,
        status: phase,
        type: 'image_to_model',
        progress: 15,
        files_expired: mode === 'expired',
        output:
          phase === 'success'
            ? { model_url: mode === 'wrong' ? 'https://badtripo3d.ai/file' : signed + poll }
            : undefined,
      });
    }
    return new Response(file);
  });
  const created = await json('', { ...body, provider: 'tripo' }, 201);
  const suffix = '/' + created.id;
  assert.equal(created.status, 'queued');
  assert.deepEqual(
    calls.map((c) => c.url),
    [tripo + '/files', tripo + '/generation/image-to-model'],
  );
  const upload = calls[0].body.get('file');
  assert.equal(upload.type, 'image/png');
  assert.equal(Buffer.from(await upload.arrayBuffer()).toString('base64'), image.split(',')[1]);
  assert.deepEqual(JSON.parse(calls[1].body), { input: 'private-file-token', model: 'v3.1-20260211' });
  assert.equal((await json(suffix)).progress, 15);
  phase = 'success';
  const finished = await json(suffix);
  assert.equal(finished.status, 'succeeded');
  assert.equal(finished.progress, 100);
  assert.equal(finished.format, 'glb');
  const result = await fetchLocal(suffix + '/file');
  assert.equal(result.headers.get('Content-Type'), 'model/gltf-binary');
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), file);
  for (const call of calls.slice(0, -1))
    assert.equal(call.headers.Authorization, 'Bearer ' + env.TRIPO_API_KEY);
  assert.equal(calls.at(-1).url, signed + '3');
  assert.equal(calls.at(-1).headers.Authorization, undefined);
  assert.equal(calls.at(-1).redirect, 'error');
  mode = 'wrong';
  await json(suffix + '/file', undefined, 502);
  assert.equal(calls.at(-1).url, tripo + '/tasks/' + task.id);
  mode = 'expired';
  assert.equal((await json(suffix)).status, 'failed');
  await json(suffix + '/file', undefined, 409);
});

test('拒绝跨站、无标记、伪造任务号、任意 URL、非法原图及超限请求', async (t) => {
  const { calls, json } = await api(t, () => assert.fail());
  await json('', body, 403, { Origin: 'https://other.example.invalid' });
  await json('', undefined, 403, { 'X-Ying-Client': '' });
  await json('', body, 403, { 'Sec-Fetch-Site': 'cross-site' });
  await json('', body, 415, { 'Content-Type': 'text/plain' });
  for (const suffix of ['/remote-123', '/00000000-0000-0000-0000-000000000000/file'])
    await json(suffix, undefined, 404);
  for (const invalid of [
    { name: '' },
    { image: 'https://example.invalid/photo' },
    { image: 'data:image/png;base64,AAAA' },
    { image: image.replace('png', 'jpeg') },
    { image: image + '!' },
    { url: company },
    { key: 'abc' },
  ])
    await json('', { ...body, ...invalid }, 422);
  await json('', { ...body, image: 'data:image/png;base64,' + 'A'.repeat(7000000) }, 413);
  assert.equal(calls.length, 0);
});

test('校验上游编号、响应量、错误脱敏、文件类型与外部依赖', async (t) => {
  let response = () => ok({ id: task.id });
  const { calls, json } = await api(t, (url) =>
    url.endsWith('/file') ? response() : url === company ? response() : ok({ ...task, format: 'glb' }),
  );
  for (const reply of [
    () => ok({ id: '../x' }),
    () => ok({ ...task, driverId: env.YING_AVATAR_KEY }),
    () => new Response(env.YING_AVATAR_KEY, { status: 401 }),
    () => new Response('X'.repeat(260000 + 4096)),
    () => new Response('not JSON'),
    () => {
      throw new Error(env.YING_AVATAR_KEY);
    },
  ]) {
    response = reply;
    await json('', body, 502);
  }
  response = () => ok({ id: task.id });
  const { id } = await json('', body, 201);
  for (const reply of [
    () => new Response('not a model'),
    () => new Response(glb({ images: [{ uri: 'https://unknown.invalid/' }] })),
    () => new Response(glb({ extras: { token: env.YING_AVATAR_KEY } })),
    () => new Response(glb(), { headers: { 'content-length': 65 * 1024 * 1024 } }),
  ]) {
    response = reply;
    await json('/' + id + '/file', undefined, 502);
  }
  assert.ok(calls.every((call) => call.redirect === 'error'));
});

test('SPLAT 结构完整才返回给浏览器，拒绝空值、无效尺度和文本冒充的三维文件', async (t) => {
  const splat = Buffer.alloc(32);
  for (const offset of [12, 16, 20]) splat.writeFloatLE(0.01, offset);
  let bytes = splat;
  const { json, fetchLocal } = await api(t, (url) =>
    url.endsWith('/file') ? new Response(bytes) : ok({ ...task, driverId: undefined }),
  );
  const { fileUrl } = await json('', body, 201);
  const suffix = fileUrl.slice('/api/avatars'.length);
  assert.deepEqual(Buffer.from(await (await fetchLocal(suffix)).arrayBuffer()), splat);
  for (const invalid of [Buffer.alloc(32), Buffer.from('not a model'), Buffer.from('ply\nend_header\n')]) {
    bytes = invalid;
    await json(suffix, undefined, 502);
  }
});

test('有驱动编号时允许公司 SDK 的私有二进制，拒绝错误页和伪装成文件的 JSON', async (t) => {
  const proprietary = Buffer.from('SDK-3DGS\u0000\u0001\u0002');
  let response = () => new Response(proprietary);
  const { json, fetchLocal } = await api(t, (url) => (url.endsWith('/file') ? response() : ok(task)));
  const created = await json('', body, 201);
  assert.equal(created.driverId, task.driverId);
  const suffix = '/' + created.id + '/file';
  assert.deepEqual(Buffer.from(await (await fetchLocal(suffix)).arrayBuffer()), proprietary);
  response = () => new Response('<html>错误页面</html>');
  await json(suffix, undefined, 502);
  response = () => ok({ error: 'error' });
  await json(suffix, undefined, 502);
});

test('上游请求超时会收到取消信号，用户可凭原本机编号另行查询', async (t) => {
  let aborted = false;
  const { json } = await api(
    t,
    (_, init) => {
      if (init.method === 'POST') return ok({ id: task.id });
      if (aborted) return ok(task);
      return new Promise((_, reject) =>
        init.signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            reject(new Error('cancelled'));
          },
          { once: true },
        ),
      );
    },
    { timeoutMs: 50 },
  );
  const { id } = await json('', body, 201);
  await json('/' + id, undefined, 504);
  assert.ok(aborted);
  assert.equal((await json('/' + id)).status, 'succeeded');
});
