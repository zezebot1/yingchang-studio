'use strict';

// 真实本机 HTTP 接口和临时 SQLite。仅使用这里的模拟凭据，所有上游请求都在进程内截获。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { crc32, deflateSync } = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('./server.cjs');

const endpoint = 'https://api.meshy.ai/openapi/v2';
const assets = 'https://assets.meshy.ai/mock/tasks/';
const modelId = 'mock-meshy-model';
const rigId = 'mock-meshy-rig';
const env = { MESHY_API_KEY: 'fake-credential-for-local-tests-only' };
const expiry = Date.now() + 3600000;
const fileUrl = (id) => assets + id + '/output/model.glb?Signature=private-signature';
const task = (id, status = 'PENDING', extra = {}) => ({
  id,
  type: id === modelId ? 'image-to-3d' : 'rig',
  status,
  progress: status === 'SUCCEEDED' ? 100 : status === 'IN_PROGRESS' ? 49 : 0,
  expires_at: status === 'SUCCEEDED' ? expiry : null,
  output:
    status !== 'SUCCEEDED'
      ? null
      : id === modelId
        ? { model_urls: { glb: fileUrl(id) } }
        : {
            rigged_character_glb_url: fileUrl(id),
            basic_animations: { walking_glb_url: 'https://example.invalid/walking.glb' },
          },
  ...extra,
});
const accepted = (id) => Response.json(task(id), { status: 202, headers: { 'Retry-After': '7' } });
const finished = (id) => Response.json(task(id, 'SUCCEEDED'));

function png() {
  const chunk = (tag, body) => {
    const name = Buffer.from(tag);
    const n = Buffer.alloc(4),
      check = Buffer.alloc(4);
    n.writeUInt32BE(body.length);
    check.writeUInt32BE(crc32(Buffer.concat([name, body])));
    return Buffer.concat([n, name, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(64, 4);
  header[8] = 8;
  return (
    'data:image/png;base64,' +
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.alloc(65 * 64))),
      chunk('IEND', Buffer.alloc(0)),
    ]).toString('base64')
  );
}
const body = { name: '蓝衣演员', provider: 'meshy', image: png() };
function glb(extra = {}) {
  const spec = JSON.stringify({ asset: { version: '2.0' }, ...extra });
  const json = Buffer.from(spec.padEnd(Math.ceil(spec.length / 4) * 4));
  const head = Buffer.alloc(20);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(json.length + 20, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  return Buffer.concat([head, json]);
}

async function fixture(t, upstream, prepare) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.test-meshy-'));
  let server, origin;
  const calls = [];
  async function stop() {
    if (!server?.listening) return;
    const done = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await done;
  }
  t.after(async () => {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  if (prepare) prepare(path.join(dir, 'yingchang.sqlite'));
  async function restart(settings = env) {
    await stop();
    server = createServer({
      dataDir: dir,
      env: settings,
      avatarFetch: (url, options) => {
        calls.push({ url, ...options });
        return upstream(url, options);
      },
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  }
  await restart();
  const local = (suffix = '', payload, headers = {}) =>
    fetch(origin + '/api/avatars' + suffix, {
      method: payload ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Ying-Client': 'studio', Origin: origin, ...headers },
      body: payload && JSON.stringify(payload),
    });
  async function json(suffix = '', payload, code = payload ? 201 : 200, headers = {}) {
    const res = await local(suffix, payload, headers);
    const raw = await res.text();
    for (const secret of [
      env.MESHY_API_KEY,
      body.image,
      modelId,
      rigId,
      'private-signature',
      'assets.meshy.ai',
      'private-error',
    ])
      assert.ok(!raw.includes(secret), '本机响应泄露了上游信息');
    assert.equal(res.status, code, raw.slice(0, 160));
    const data = JSON.parse(raw);
    if (data.retryAfter) assert.equal(res.headers.get('Retry-After'), String(data.retryAfter));
    if (code >= 400) assert.match(data.error, /[\u4e00-\u9fa5]/);
    return data;
  }
  return { calls, restart, dir, local, json };
}

test('Meshy v2 上传 data URI，重启恢复任务，签名下载不带密钥，旧任务表自动升级', async (t) => {
  let done = false,
    poll = 0;
  const original = glb();
  const { calls, restart, dir, local, json } = await fixture(
    t,
    (url) => {
      if (url === endpoint + '/image-to-3d') return accepted(modelId);
      if (url === endpoint + '/tasks/' + modelId) {
        if (!done) return Response.json(task(modelId, 'IN_PROGRESS'));
        return Response.json(
          task(modelId, 'SUCCEEDED', { output: { model_urls: { glb: fileUrl(modelId) + '-' + ++poll } } }),
        );
      }
      return new Response(original);
    },
    (file) => {
      const db = new DatabaseSync(file);
      db.exec(
        'CREATE TABLE avatar_jobs (token TEXT PRIMARY KEY,provider TEXT NOT NULL,scope TEXT NOT NULL,remote TEXT NOT NULL,name TEXT NOT NULL)',
      );
      db.prepare('INSERT INTO avatar_jobs VALUES(?,?,?,?,?)').run(
        'old-token',
        'company',
        'old-scope',
        'old-job',
        '旧角色',
      );
      db.close();
    },
  );
  assert.deepEqual(await json(), { providers: ['meshy'] });
  const db = new DatabaseSync(path.join(dir, 'yingchang.sqlite'), { readOnly: true });
  try {
    const previous = db.prepare('SELECT * FROM avatar_jobs WHERE token=?').get('old-token');
    assert.equal(previous.name, '旧角色');
    assert.equal(previous.rig_source, null);
  } finally {
    db.close();
  }
  const created = await json('', body);
  assert.deepEqual(created, {
    id: created.id,
    provider: 'meshy',
    kind: 'model',
    name: body.name,
    status: 'queued',
    progress: 0,
    retryAfter: 7,
  });
  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body), {
    image_url: body.image,
    ai_model: 'meshy-7.5',
    should_texture: true,
    texture_model: 'meshy-7',
    pose_mode: 't-pose',
    should_remesh: true,
    target_polycount: 30000,
    target_formats: ['glb'],
  });
  await restart();
  const suffix = '/' + created.id;
  const running = await json(suffix);
  assert.equal(running.progress, 49);
  assert.equal(running.retryAfter, 5);
  assert.equal(running.status, 'running');
  await json(suffix + '/file', undefined, 409);
  await json(suffix + '/rig', {}, 409);
  done = true;
  const ready = await json(suffix);
  assert.equal(ready.expiresAt, expiry);
  assert.equal(ready.fileUrl, '/api/avatars' + suffix + '/file');
  assert.equal(ready.format, 'glb');
  const file = await local(suffix + '/file');
  assert.equal(file.headers.get('content-type'), 'model/gltf-binary');
  assert.match(file.headers.get('content-disposition'), /attachment/);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), original);
  assert.equal(calls.at(-1).url, fileUrl(modelId) + '-2');
  assert.equal(calls.at(-1).headers.Authorization, undefined);
  for (const call of calls) {
    assert.equal(call.redirect, 'error');
    assert.equal(call.credentials, 'omit');
    if (call.url.startsWith(endpoint))
      assert.equal(call.headers.Authorization, 'Bearer ' + env.MESHY_API_KEY);
  }
  for (const filename of fs.readdirSync(dir)) {
    const bytes = fs.readFileSync(path.join(dir, filename));
    for (const secret of [env.MESHY_API_KEY, created.id, body.image, 'private-signature'])
      assert.equal(bytes.includes(secret), false);
  }
});

test('绑骨只引用源模型的上游任务，原模型和骨骼版分别可读，重复提交和重启不产生第二笔任务', async (t) => {
  let rig = glb({ skins: [{ joints: [0] }], nodes: [{}] });
  let pending = true;
  const { json, calls, local, restart } = await fixture(t, (url) => {
    if (url === endpoint + '/image-to-3d') return accepted(modelId);
    if (url === endpoint + '/tasks/' + modelId) return finished(modelId);
    if (url === endpoint + '/rigging') return accepted(rigId);
    if (url === endpoint + '/tasks/' + rigId)
      return pending ? Response.json(task(rigId, 'IN_PROGRESS')) : finished(rigId);
    if (url === fileUrl(rigId)) return new Response(rig);
    return new Response(null, { status: 404 });
  });
  const model = await json('', body);
  const submit = '/' + model.id + '/rig';
  const child = await json(submit, {});
  assert.notEqual(child.id, model.id);
  assert.deepEqual(child, { ...model, id: child.id, kind: 'rig' });
  assert.equal(calls.at(-1).url, endpoint + '/rigging');
  assert.deepEqual(JSON.parse(calls.at(-1).body), {
    input_task_id: modelId,
    animation_type: 'biped',
    skeleton_template: 'mixamo',
  });
  assert.equal((await json(submit, {})).id, child.id);
  await restart();
  pending = false;
  const retrieved = await json(submit, {});
  assert.equal(retrieved.id, child.id);
  assert.equal(retrieved.status, 'succeeded');
  assert.equal((await json('/' + model.id)).kind, 'model');
  assert.equal((await json('/' + child.id)).kind, 'rig');
  await json('/' + child.id + '/rig', {}, 409);
  const file = await local('/' + child.id + '/file');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), rig);
  assert.equal(calls.at(-1).headers.Authorization, undefined);
  rig = glb();
  assert.match((await json('/' + child.id + '/file', undefined, 502)).error, /骨骼/);
  assert.equal(calls.filter((call) => call.url === endpoint + '/rigging').length, 1);
});

test('同一模型并发绑骨仅提交一次，明确失败后可以主动重试并保留原任务', async (t) => {
  let release,
    started,
    count = 0;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const seen = new Promise((resolve) => {
    started = resolve;
  });
  const { json } = await fixture(t, async (url) => {
    if (url === endpoint + '/image-to-3d') return accepted(modelId);
    if (url === endpoint + '/tasks/' + modelId) return finished(modelId);
    if (url === endpoint + '/rigging') {
      count++;
      started();
      await blocked;
      return accepted(rigId + count);
    }
    return Response.json(task(rigId + '1', 'FAILED', { task_error: { message: 'private-error' } }));
  });
  const suffix = '/' + (await json('', body)).id + '/rig';
  const first = json(suffix, {});
  await seen;
  try {
    await json(suffix, {}, 409);
  } finally {
    release();
  }
  const { id } = await first;
  assert.equal(count, 1);
  const failed = await json('/' + id);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /绑骨/);
  assert.notEqual((await json(suffix, {})).id, id);
  assert.equal(count, 2);
  assert.equal((await json('/' + id)).status, 'failed');
});

test('未配置、跨来源、其他服务、伪造编号及更换凭据均不能通过绑骨接口引用第三方资产', async (t) => {
  const { calls, restart, json } = await fixture(t, (url) =>
    url.startsWith(endpoint) ? accepted(modelId) : Response.json({ id: 'company-id' }),
  );
  await restart({});
  assert.deepEqual(await json(), { providers: [] });
  await json('', body, 503);
  await restart({ ...env, YING_AVATAR_URL: 'https://mock.invalid/models' });
  const model = await json('', body);
  const company = await json('', { ...body, provider: 'company' });
  const suffix = '/' + model.id + '/rig';
  await json(suffix, {}, 403, { Origin: 'https://other.invalid' });
  await json(suffix, {}, 403, { 'X-Ying-Client': '' });
  await json(suffix, {}, 403, { 'Sec-Fetch-Site': 'cross-site' });
  await json(suffix, {}, 415, { 'Content-Type': 'text/plain' });
  await json(suffix, undefined, 404);
  await json('/' + company.id + '/rig', {}, 409);
  await json('/00000000-0000-0000-0000-000000000000/rig', {}, 404);
  await json('/' + modelId + '/rig', {}, 404);
  for (const field of ['model_url', 'input_task_id', 'api_key', 'provider'])
    await json(suffix, { [field]: 'invalid' }, 422);
  await json('', { ...body, image: 'https://example.invalid/photo.png' }, 422);
  await restart({ MESHY_API_KEY: 'new-credential-only-for-tests' });
  await json(suffix, {}, 404);
  await json('/' + model.id, undefined, 404);
  assert.equal(calls.length, 2);
});

test('仅允许官方 HTTPS 资产主机，严格校验任务和过期时间，错误信息脱敏', async (t) => {
  let changed = {};
  const { json, calls } = await fixture(t, (url) =>
    url.endsWith('/image-to-3d') ? accepted(modelId) : Response.json(task(modelId, 'SUCCEEDED', changed)),
  );
  const suffix = '/' + (await json('', body)).id;
  for (const url of [
    'http://assets.meshy.ai/m.glb',
    'https://assets.meshy.ai.invalid/m.glb',
    'https://other.meshy.ai/m.glb',
    'https://user:pass@assets.meshy.ai/m.glb',
    'https://assets.meshy.ai:8443/m.glb',
    'https://cdn.tripo3d.ai/m.glb',
  ]) {
    changed = { output: { model_urls: { glb: url } } };
    await json(suffix + '/file', undefined, 502);
  }
  for (const invalid of [
    { type: 'rig' },
    { id: 'different' },
    { status: 'UNKNOWN' },
    { progress: 102 },
    { expires_at: 'never' },
    { metadata: env.MESHY_API_KEY },
  ]) {
    changed = invalid;
    await json(suffix, undefined, 502);
  }
  for (const failure of [{ output: null }, { expires_at: Date.now() - 1 }, { status: 'CANCELED' }]) {
    changed = failure;
    assert.equal((await json(suffix)).status, 'failed');
    await json(suffix + '/file', undefined, 409);
    await json(suffix + '/rig', {}, 409);
  }
  assert.ok(calls.every((call) => call.url.startsWith(endpoint)));
});

test('下载拒绝坏文件、超限、自带外部贴图、泄露凭据与重定向，认证错误不回显响应内容', async (t) => {
  let response,
    urlFailure = false;
  const { json } = await fixture(t, (url) => {
    if (url.endsWith('/image-to-3d'))
      return urlFailure ? new Response('private-error', { status: 401 }) : accepted(modelId);
    if (url.startsWith(endpoint)) return finished(modelId);
    return response;
  });
  const suffix = '/' + (await json('', body)).id + '/file';
  for (const failure of [
    new Response('not a model'),
    new Response(glb(), { headers: { 'content-length': 65 * 1024 * 1024 } }),
    new Response(glb({ images: [{ uri: 'https://outside.invalid/texture' }] })),
    new Response(glb({ extras: { key: env.MESHY_API_KEY } })),
    Response.redirect('https://outside.invalid/'),
  ]) {
    response = failure;
    await json(suffix, undefined, 502);
  }
  urlFailure = true;
  assert.match((await json('', body, 502)).error, /认证/);
});
