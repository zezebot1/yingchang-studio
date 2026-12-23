'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { createServer } = require('./server.cjs');
const project = require('./story.json');
const sample = { project, source: '林岚：听我说。', sources: { call: [1, 2] } };
const sourceInput = {
  text: sample.source, title: project.title, actor: project.actor,
  actorId: project.actorId, actions: project.actions, instruction: '保留主要分支'
};

// Windows 要求关闭所有使用数据库的服务后才能清理临时目录。
const cleanups = new WeakMap();
function defer(t, action) {
  if (!cleanups.has(t)) {
    const stack = [];
    cleanups.set(t, stack);
    t.after(async () => {
      for (const clean of stack.reverse()) await clean();
    });
  }
  cleanups.get(t).push(action);
}
function folder(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.test-ying-'));
  defer(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}
async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const close = async () => {
    if (!server.listening) return;
    const closing = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closing;
  };
  defer(t, close);
  return { url: 'http://127.0.0.1:' + server.address().port, close };
}
async function studio(t, options = {}) {
  const dataDir = options.dataDir || folder(t);
  const { url, close } = await listen(t, createServer({ env: {}, ...options, dataDir }));
  const api = async (method, suffix, body, status = 200, headers = {}) => {
    const response = await fetch(url + '/api/' + suffix, {
      method, headers: { 'Content-Type': 'application/json', 'X-Ying-Client': 'studio', Origin: url, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status, status, method + ' ' + suffix + ' ' + (data.error || ''));
    if (status >= 400) assert.match(data.error, /[\u4e00-\u9fa5]/);
    return data;
  };
  return { url, api, close, dataDir, get: (suffix, status) => api('GET', suffix, undefined, status) };
}

test('只提供工作台页面和同源接口，无模型时不请求其他服务', async t => {
  const { url, get, api } = await studio(t);
  for (const pathname of ['/', '/yingchang.html']) {
    const response = await fetch(url + pathname);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>[^<]*映场/);
  }
  assert.equal((await fetch(url + '/data/yingchang.sqlite')).status, 404);
  assert.deepEqual(await get('status'), { ready: false, model: '' });
  assert.match((await api('POST', 'arrange', sourceInput, 503)).error, /YING_LLM_URL/);
  assert.match((await api('POST', 'perform', {}, 503)).error, /YING_LLM_MODEL/);
  assert.equal((await fetch(url + '/api/projects', { method: 'POST', body: '{}' })).status, 403);
  await api('POST', 'projects', sample, 403, { Origin: 'https://invalid.example' });
  await api('GET', 'projects', undefined, 403, { Origin: 'null' });
  assert.deepEqual(await get('projects'), { projects: [] });
});

test('工程、原文和对应关系按版本持久化，重启后仍可读取，归档保留历史', async t => {
  const dir = folder(t);
  const first = await studio(t, { dataDir: dir });
  const v1 = await first.api('POST', 'projects', sample, 201);
  const route = 'projects/' + v1.id;
  assert.equal(v1.revision, 1);
  assert.equal(new Date(v1.updatedAt).toISOString(), v1.updatedAt);
  assert.deepEqual(v1, { ...sample, id: v1.id, revision: 1, updatedAt: v1.updatedAt });
  const another = await first.api('POST', 'projects', { project }, 201);
  assert.notEqual(another.id, v1.id);
  assert.equal(another.source, '');
  const update = { ...sample, revision: 1, project: { ...project, title: '第二稿' }, source: '改稿', sources: { stay: 3 } };
  const v2 = await first.api('PUT', route, update);
  assert.equal(v2.revision, 2);
  assert.equal(v2.id, v1.id);
  await first.close();
  const { api, get, close } = await studio(t, { dataDir: dir });
  assert.deepEqual(await get(route), v2);
  assert.deepEqual(await get(route + '/versions/1'), v1);
  assert.deepEqual(await get(route + '/versions/2'), v2);
  assert.deepEqual(await get(route + '/versions'), { versions: [
    { revision: 2, updatedAt: v2.updatedAt, title: '第二稿' },
    { revision: 1, updatedAt: v1.updatedAt, title: project.title }
  ] });
  const list = (await get('projects')).projects;
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], { id: v1.id, updatedAt: v2.updatedAt, title: '第二稿', revision: 2 });
  await get(route + '/versions/3', 404);
  await api('PUT', route, update, 409);
  await api('DELETE', route, undefined, 400);
  await api('DELETE', route + '?revision=1', undefined, 409);
  assert.deepEqual(await api('DELETE', route + '?revision=2'), { ok: true });
  await get(route, 404);
  await get(route + '/versions/1', 404);
  await api('PUT', route, { ...sample, revision: 2 }, 404);
  assert.equal((await get('projects')).projects.length, 1);
  await close();
  const db = new DatabaseSync(path.join(dir, 'yingchang.sqlite'), { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) AS total FROM versions WHERE id=?').get(v1.id).total, 2);
  } finally { db.close(); }
});

test('分镜按节点和版本保存，支持 PNG、JPEG 和 WebP，保留布局及默认画面开关', async t => {
  const { api, get } = await studio(t);
  // 三份 1×1 空白画布编码，用于检查数据容器。
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWJiYGBgAAAAAP//XRcpzQAAAAZJREFUAwAADwADJDd96QAAAABJRU5ErkJggg==';
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJVAA//Z';
  const webp = 'data:image/webp;base64,UklGRkAAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAAFZQOCAYAAAAMAEAnQEqAQABAAFAJiWkAANwAP79NmgA';
  const stills = { call: png, stay: jpeg, truth: webp };
  const positions = { call: { x: 80, y: -5 } };
  const first = await api('POST', 'projects', {
    ...sample, art: false,
    stills: { ...stills, removed: '忽略已删除节点' },
    positions: { ...positions, missing: { x: 0, y: 0 } }
  }, 201);
  assert.deepEqual(first.stills, stills);
  assert.deepEqual(first.positions, positions);
  assert.equal(first.art, false);
  const route = 'projects/' + first.id;
  const second = await api('PUT', route, { ...sample, revision: 1, stills: {}, art: true });
  assert.deepEqual(second.stills, {});
  assert.equal(second.art, true);
  assert.deepEqual(await get(route + '/versions/1'), first);
  for (const bad of [null, 7, 'https://invalid.example/frame.png', 'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/png;base64,QUJD', png + ' ', jpeg.replace('jpeg', 'png')]) {
    await api('PUT', route, { ...sample, revision: 2, stills: { call: bad } }, 422);
  }
  await api('POST', 'projects', { ...sample, stills: [] }, 400);
  const over = 'data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024 + 1).toString('base64');
  await api('POST', 'projects', { ...sample, stills: { call: over } }, 413);
  const full = 'data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024).toString('base64');
  await api('POST', 'projects', { ...sample, stills: { call: full, stay: full, truth: full } }, 413);
  assert.deepEqual(await get(route), second);
});

test('同一版本的两次并发保存只能写入一次', async t => {
  const left = await studio(t);
  const right = await studio(t, { dataDir: left.dataDir });
  const original = await left.api('POST', 'projects', sample, 201);
  const route = 'projects/' + original.id;
  const responses = await Promise.all([left, right].map(({ url }, i) => fetch(url + '/api/' + route, {
    method: 'PUT', headers: { 'X-Ying-Client': 'studio', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...sample, revision: 1, source: String(i) })
  })));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const stored = await right.get(route);
  assert.equal(stored.revision, 2);
  assert.equal(stored.source, String(responses.findIndex(r => r.ok)));
  await Promise.all(responses.map(r => r.json()));
});

test('拒绝不完整工程、错误格式和超长原文，保留已有版本', async t => {
  const { api, get } = await studio(t);
  await api('POST', 'projects', '{', 400);
  await api('POST', 'projects', [], 400);
  await api('POST', 'projects', { ...sample, source: '长'.repeat(200001) }, 400);
  await api('POST', 'projects', { ...sample, sources: [] }, 400);
  await api('POST', 'projects', { ...sample, sources: { tooLarge: 'x'.repeat(8 * 1024 * 1024) } }, 413);
  const saved = await api('POST', 'projects', sample, 201);
  const route = 'projects/' + saved.id;
  await api('PUT', route, { project }, 400);
  await api('PUT', route, { project: { ...project, nodes: [] }, revision: 1 }, 422);
  assert.deepEqual(await get(route), saved);
});

test('编排接口只向指定的本地替身提交文本和动作，验证结果，不回传密钥', async t => {
  const key = 'fixture-secret-' + Date.now();
  const calls = [];
  let mode = 'ok';
  const fake = await listen(t, http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ path: req.url, authOK: req.headers.authorization === 'Bearer ' + key, body: JSON.parse(body) });
    if (mode === 'timeout') return;
    if (mode === 'unauthorized') { res.writeHead(401); return res.end(key); }
    if (mode === 'invalid') return res.end(JSON.stringify({ choices: [{ message: { content: key } }] }));
    if (mode === 'redirect') { res.writeHead(307, { Location: '/elsewhere' }); return res.end(); }
    const result = {
      title: project.title, actor: project.actor, setup: project.setup,
      nodes: project.nodes.map(n => ({
        id: n.id, name: n.name, line: n.line, ending: n.ending, source: sample.source,
        branches: n.branches.map(({ name, example, keywords, line, emotion, actionId, to }) =>
          ({ name, example, keywords, line, emotion, actionId, to }))
      }))
    };
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  }));
  const env = { YING_LLM_URL: fake.url + '/v1/chat/completions', YING_LLM_MODEL: 'test-writer', YING_LLM_KEY: key };
  const { get, api } = await studio(t, { env });
  assert.deepEqual(await get('status'), { ready: true, model: 'test-writer' });
  await api('POST', 'arrange', { text: '甲'.repeat(40001) }, 400);
  await api('POST', 'arrange', { ...sourceInput, actions: [{}] }, 422);
  await api('POST', 'arrange', { ...sourceInput, expandRoutes: 'true' }, 400);
  assert.equal(calls.length, 0);
  const data = await api('POST', 'arrange', sourceInput);
  assert.equal(data.project.title, project.title);
  assert.ok(data.sources && Array.isArray(data.warnings));
  assert.equal(JSON.stringify(data).includes(key), false);
  assert.equal(calls[0].path, '/v1/chat/completions');
  assert.ok(calls[0].authOK);
  assert.equal(calls[0].body.model, 'test-writer');
  assert.ok(Array.isArray(calls[0].body.messages));
  assert.ok(JSON.stringify(calls[0].body).includes(sample.source));
  await api('POST', 'arrange', { ...sourceInput, expandRoutes:true });
  assert.deepEqual(calls.at(-1).body,require('./model.js').requestBody({...sourceInput,expandRoutes:true},'test-writer'));
  assert.notDeepEqual(calls.at(-1).body,calls[0].body);
  assert.deepEqual(await get('projects'), { projects: [] });
  for (mode of ['unauthorized', 'invalid', 'redirect']) {
    const failure = await api('POST', 'arrange', sourceInput, 502);
    assert.equal(JSON.stringify(failure).includes(key), false);
  }
  assert.equal(calls.length, 5);
  mode = 'timeout';
  const short = await studio(t, { env, timeoutMs: 100 });
  await short.api('POST', 'arrange', sourceInput, 504);
});

test('运行时对话仅向本机替身传递本场信息，校验即兴、新办法、出口和状态上限', async t => {
  const key = 'temporary-fixture-token-' + Date.now();
  const calls = [];
  const scene = {
    actor: '林岚', chapter: '旧磁带', goal: '决定磁带去向', facts: '磁带还没放过。', mode: 'free',
    context: '你能陪我听完吗？', input: '先把磁带做个备份呢？',
    options: [{ id: 'play', name: '一起听', example: '一起听完吧。', line: '好。', emotion: '释然', action: '按下播放键' }],
    history: [{ input: '我有点怕。', line: '我也是。', chapter: '旧磁带' }],
    values: [{ name: '信任', value: 1 }], pulse: '信任'
  };
  const stay = { line: '我也怕把它听坏。你还留着那台老机器吗？', emotion: '松动', branchId: null, delta: 1, reason: '提议先备份' };
  const advance = { line: '好，那我按了。', emotion: '释然', branchId: 'play', delta: 0, reason: '同意一起听' };
  let output = stay;
  const provider = await listen(t, http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    calls.push({ authOK: req.headers.authorization === 'Bearer ' + key, url: req.url, body });
    if (output === null) return;
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(output) } }] }));
  }));
  const env = { YING_LLM_URL: provider.url + '/v1/chat/completions', YING_LLM_MODEL: 'fixture-actor', YING_LLM_KEY: key };
  const { api, get } = await studio(t, { env });
  await api('POST', 'perform', scene, 403, { Origin: 'https://invalid.example' });
  await api('POST', 'perform', scene, 403, { 'X-Ying-Client': '' });
  await api('POST', 'perform', { ...scene, history: Array(13).fill(scene.history[0]) }, 422);
  await api('POST', 'perform', { ...scene, write: { 信任: 10 } }, 422);
  assert.equal(calls.length, 0);
  assert.deepEqual(await api('POST', 'perform', scene), stay);
  assert.equal(calls[0].authOK, true);
  assert.equal(calls[0].body.model, env.YING_LLM_MODEL);
  assert.equal(calls[0].url, '/v1/chat/completions');
  assert.deepEqual(JSON.parse(calls[0].body.messages[1].content), scene);
  assert.equal(calls[0].body.response_format,undefined);
  const strictStudio=await studio(t,{env:{...env,YING_STRUCTURED_OUTPUT:'1'}});
  assert.deepEqual(await strictStudio.api('POST','perform',scene),stay);
  assert.deepEqual(calls.at(-1).body.response_format.json_schema.schema,require('./runtime-ai.js').outputSchema(scene));
  assert.equal(JSON.stringify(calls[0].body).includes(key), false);
  await api('POST', 'perform', { ...scene, mode: 'guided' }, 502);
  output = advance;
  assert.deepEqual(await api('POST', 'perform', { ...scene, input: '好，按下播放键吧。', mode: 'guided' }), advance);
  for (output of [
    { ...advance, branchId: 'skip' }, { ...advance, delta: 1 }, { ...stay, to: 'ending' },
    { ...stay, actionId: 'play' }, { ...stay, delta: 5 }, { ...stay, line: '凭据为 ' + key }
  ]) {
    const error = await api('POST', 'perform', scene, 502);
    assert.ok(!JSON.stringify(error).includes(key));
  }
  assert.deepEqual(await get('projects'), { projects: [] });
  output = null;
  const impatient = await studio(t, { env, timeoutMs: 100 });
  await impatient.api('POST', 'perform', scene, 504);
});
