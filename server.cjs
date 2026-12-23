'use strict';

const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const checkProject = require('./schema.js');
const { createAvatarApi, AvatarError } = require('./avatar-api.cjs');

const MAX_BYTES = 8 * 1024 * 1024;
const HOST = '127.0.0.1';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireValid(condition, message, status = 400) {
  if (!condition) throw new ApiError(status, message);
}
function revision(value) {
  requireValid(Number.isSafeInteger(value) && value > 0, '请提供正确的工程版本号。');
  return value;
}
function stillImages(nodes, stills) {
  requireValid(isObject(stills), '分镜图片应按节点编号保存。');
  const entries = [];
  for (const { id } of nodes) {
    if (!Object.hasOwn(stills, id)) continue;
    const value = stills[id];
    const header = typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.exec(value);
    const invalid = '节点「' + id + '」的分镜必须是有效的 PNG、JPEG 或 WebP 图片。';
    requireValid(header, invalid, 422);
    const encoded = value.slice(header[0].length);
    const bytes = Buffer.from(encoded, 'base64');
    requireValid(bytes.length <= 2 * 1024 * 1024, '节点「' + id + '」的分镜图片超过 2 MiB。', 413);
    requireValid(bytes.toString('base64') === encoded, invalid, 422);
    const type = header[1].toLowerCase();
    // 校验容器签名与声明类型，完整解码由前端浏览器处理。
    const matches = type === 'png'
      ? bytes.length >= 33 && bytes.toString('hex', 0, 16) === '89504e470d0a1a0a0000000d49484452'
      : type === 'jpeg'
        ? bytes.length >= 8 && bytes.toString('hex', 0, 3) === 'ffd8ff' && bytes.lastIndexOf(Buffer.from([255, 217])) > 3
        : bytes.length >= 20 && bytes.toString('latin1', 0, 4) === 'RIFF'
          && bytes.toString('latin1', 8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16))
          && bytes.readUInt32LE(4) <= bytes.length - 8;
    requireValid(matches, invalid, 422);
    entries.push([id, value]);
  }
  return Object.fromEntries(entries);
}
function snapshot(body) {
  const { project, source = '', sources = {} } = body;
  const problems = checkProject(project);
  requireValid(!problems.length, problems.join('\n'), 422);
  requireValid(typeof source === 'string' && source.length <= 200000, '剧本原文必须为 20 万字符以内的文本。');
  requireValid(isObject(sources), '原文对应信息必须是对象。');
  const extra = {};
  if (body.flow) { const flow=require('./workflow-pack.js').clean(body.flow); if(flow)extra.flow=flow; }
  if (body.stills !== undefined) extra.stills = stillImages(project.nodes, body.stills);
  try {
    if (typeof body.art === 'boolean') extra.art = body.art;
    if (isObject(body.positions)) extra.positions = Object.fromEntries(project.nodes
      .filter(n=> ['x','y'].every(k=>Number.isFinite(body.positions[n.id]?.[k]) && Math.abs(body.positions[n.id][k])<1000000))
      .map(n=>[n.id,{x:body.positions[n.id].x,y:body.positions[n.id].y}]));
    return JSON.stringify({ project, source, sources, ...extra });
  } catch {
    throw new ApiError(400, '原文对应信息嵌套过深。');
  }
}

function openStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'yingchang.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, revision INTEGER NOT NULL, archivedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT NOT NULL REFERENCES projects(id), revision INTEGER NOT NULL,
      updatedAt TEXT NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY (id, revision)
    );
  `);
  const list = db.prepare(`
    SELECT v.id, v.title, v.revision, v.updatedAt FROM versions v
    JOIN projects p ON p.id=v.id AND p.revision=v.revision
    WHERE p.archivedAt IS NULL ORDER BY v.updatedAt DESC, v.rowid DESC`);
  const current = db.prepare('SELECT revision FROM projects WHERE id=? AND archivedAt IS NULL');
  const history = db.prepare(`
    SELECT revision, updatedAt, title FROM versions WHERE id=? ORDER BY revision DESC`);
  const get = db.prepare('SELECT updatedAt, payload FROM versions WHERE id=? AND revision=?');
  const create = db.prepare('INSERT INTO projects (id,revision) VALUES (?,1)');
  const update = db.prepare('UPDATE projects SET revision=? WHERE id=?');
  const archive = db.prepare('UPDATE projects SET archivedAt=? WHERE id=?');
  const insert = db.prepare('INSERT INTO versions (id,revision,updatedAt,title,payload) VALUES (?,?,?,?,?)');

  function head(id) {
    const row = current.get(id);
    requireValid(row, '找不到工程，可能已经归档。', 404);
    return row.revision;
  }
  function read(id, number) {
    const latest = head(id);
    const rev = number == null ? latest : revision(number);
    const row = get.get(id, rev);
    requireValid(row, '找不到这个历史版本。', 404);
    return { id, revision: rev, updatedAt: row.updatedAt, ...JSON.parse(row.payload) };
  }
  // 版本比对与写入在同一个写事务中，两个窗口同时保存只能有一个成功。
  function write(id, expected, payload, title) {
    const key = id || randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try {
      const updatedAt = new Date().toISOString();
      let rev = 1;
      if (id) {
        requireValid(head(id) === expected, '工程已有新版本，请先保留本地修改，再打开最新版本。', 409);
        rev = expected + 1;
        if (payload) update.run(rev, id);
        else archive.run(updatedAt, id);
      } else {
        create.run(key);
      }
      if (payload) insert.run(key, rev, updatedAt, title, payload);
      const result = payload ? read(key, rev) : { ok: true };
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return {
    db,
    close: () => db.close(),
    list: () => ({ projects: list.all() }),
    versions(id) {
      head(id);
      return { versions: history.all(id) };
    },
    read,
    save(id, body) {
      const expected = id ? revision(body.revision) : null;
      const payload = snapshot(body);
      return write(id, expected, payload, body.project.title);
    },
    archive(id, rev) {
      return write(id, revision(rev), null);
    }
  };
}

function modelConfig(env) {
  const model = (env.YING_LLM_MODEL || '').trim();
  const key = (env.YING_LLM_KEY || '').trim();
  if (!model || (key && model.includes(key))) return null;
  try {
    const url = new URL(env.YING_LLM_URL);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return { url, model, key, structured:env.YING_STRUCTURED_OUTPUT==='1' };
  } catch {
    return null;
  }
}
function arrangeInput(body) {
  const { text, title = '', actor = '', actorId = '', actions = [], instruction = '' } = body;
  requireValid(typeof text === 'string' && text.trim() && text.length <= 40000, '请填写剧本原文，每次最多 4 万字符。');
  requireValid(typeof instruction === 'string' && instruction.length <= 1500, '编排要求最多 1500 个字符。');
  requireValid([title, actor, actorId].every(v => typeof v === 'string' && v.length <= 300),
    '作品名称、角色名和数字人 ID 都应为 300 字符以内的文本。');
  requireValid(!actorId || /^[a-zA-Z0-9_-]+$/.test(actorId), '数字人 ID 只能使用英文字母、数字、下划线和短横线。');
  const errors = checkProject({
    version: 1, title: '校验', actor: '角色', actorId: 'actor', setup: '场景', actions,
    nodes: [{ id: 'end', name: '结局', line: '结束', ending: true, pose: '站', branches: [] }]
  });
  requireValid(!errors.length, errors.join('\n'), 422);
  if (Object.hasOwn(body, 'expandRoutes')) requireValid(typeof body.expandRoutes === 'boolean', '扩写多支线须为布尔值。');
  return { text, title, actor, actorId, actions, instruction, ...(body.expandRoutes ? {expandRoutes:true} : {}) };
}
async function collect(stream) {
  let size = 0;
  const chunks = [];
  for await (const chunk of stream) {
    size += chunk.byteLength;
    requireValid(size <= MAX_BYTES, '数据量超过 8 MiB，请缩小后重试。', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}
async function queryModel(config, body, res, timeoutMs, performing, workflow = false) {
  if (workflow && !config) {
    try { return require('./workflow-agent.js').local(body); }
    catch (error) { throw new ApiError(422, error.message); }
  }
  requireValid(config, '尚未配置模型。请在启动服务前设置 YING_LLM_URL 和 YING_LLM_MODEL，按需设置密钥，再重启服务。', 503);
  const codec = workflow ? require('./workflow-agent.js') : performing ? require('./runtime-ai.js') : require('./model.js');
  let input;
  if (performing || workflow) {
    try { input = codec.validate(body); }
    catch (error) { throw new ApiError(422, error.message); }
  } else {
    input = arrangeInput(body);
  }
  const { model, url, key } = config;
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  res.once('close', stop);
  try {
    const response = await fetch(url, {
      method: 'POST', headers, body: JSON.stringify(codec.requestBody(input, model, performing && config.structured)),
      redirect: 'error', signal: controller.signal
    });
    if (!response.ok) {
      await response.body?.cancel();
      const message = {
        401: '模型接口未通过认证，请检查服务端密钥。',
        403: '当前账号没有使用该模型的权限。',
        404: '请检查模型名称和完整的 chat/completions 地址。',
        429: '模型调用过于频繁或额度不足，请稍后再试。'
      }[response.status];
      throw new ApiError(502, message || '模型服务拒绝了请求，请检查服务端配置。');
    }
    const raw = await collect(response.body);
    try {
      const result = codec.decode(JSON.parse(raw), input);
      if (!result || (!performing && (!workflow || result.project!==null) && checkProject(result.project).length) || (key && JSON.stringify(result).includes(key))) {
        throw new Error();
      }
      return result;
    } catch {
      throw new ApiError(502, performing
        ? '模型回复未通过本轮对话校验，未推进剧情。请重试。'
        : '模型回复未通过剧本校验，请缩短原文或调整编排要求后重试。');
    }
  } catch (error) {
    if (controller.signal.aborted) throw new ApiError(504, performing
      ? '角色回复超时，本轮没有推进剧情。请稍后重试。'
      : '模型编排超时，请缩短剧本后重试。');
    if (error instanceof ApiError && error.status === 413) throw new ApiError(502, '模型回复超过 8 MiB。');
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, '无法连接指定模型，请检查接口地址和服务状态。');
  } finally {
    clearTimeout(timer);
    res.off('close', stop);
  }
}

function guard(req) {
  const port = req.socket.localPort;
  const host = req.headers.host;
  const valid = [HOST, 'localhost'].some(h => host === h + ':' + port || (port === 80 && host === h));
  requireValid(valid, '请通过本机地址访问工作台。', 403);
  const base = new URL('http://' + host);
  const origin = req.headers.origin;
  requireValid(origin === undefined || origin === base.origin, '不接受跨站请求。', 403);
  if (req.method !== 'GET') {
    requireValid(req.headers['x-ying-client'] === 'studio', '写入请求缺少工作台标记。', 403);
  }
  const target = new URL(req.url, base);
  requireValid(target.origin === base.origin, '地址不正确。', 400);
  return target;
}
async function readBody(req) {
  requireValid(!(Number(req.headers['content-length']) > MAX_BYTES), '数据量超过 8 MiB。', 413);
  const raw = await collect(req.iterator({ destroyOnReturn: false }));
  let body;
  try { body = JSON.parse(raw); } catch { throw new ApiError(400, '无法读取 JSON 数据。'); }
  requireValid(isObject(body), '请求正文必须是 JSON 对象。');
  return body;
}
function json(res, status, data) {
  if (res.destroyed) return;
  const text = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(text);
}

function createServer(options = {}) {
  const { env = process.env, htmlPath = path.join(__dirname, 'yingchang.html'), timeoutMs = 120000 } = options;
  const config = modelConfig(env);
  const store = openStore(options.dataDir || env.YING_DATA_DIR || path.join(__dirname, 'data'));
  const avatars = createAvatarApi({ db: store.db, env, timeoutMs, fetchImpl: options.avatarFetch });
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    try {
      const { pathname, searchParams } = guard(req);
      const method = req.method;
      if (method === 'GET' && (pathname === '/' || pathname === '/yingchang.html')) {
        const file = await fs.promises.readFile(htmlPath).catch(() => {
          throw new ApiError(503, '未找到 yingchang.html，请先运行 node build.cjs。');
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(file);
      }
      if (method==='GET' && pathname==='/api/workflow/assets') {
        return json(res,200,{samples:['static','rig'].filter(id=>fs.existsSync(path.join(__dirname,'lan-'+id+'.glb')))});
      }
      if (method==='GET' && ['/samples/lan-static.glb','/samples/lan-rig.glb'].includes(pathname)) {
        const bytes=await fs.promises.readFile(path.join(__dirname,path.basename(pathname))).catch(()=>null);
        requireValid(bytes,'未安装示例角色。',404);
        res.writeHead(200,{'Content-Type':'model/gltf-binary'});return res.end(bytes);
      }
      if (method === 'GET' && pathname.startsWith('/motion/')) {
        const types = new Map([
          ['/motion/vision_bundle.mjs','text/javascript; charset=utf-8'],
          ['/motion/wasm/vision_wasm_internal.js','text/javascript; charset=utf-8'],
          ['/motion/wasm/vision_wasm_internal.wasm','application/wasm'],
          ['/motion/face_landmarker.task','application/octet-stream']
        ]);
        requireValid(types.has(pathname), '资源不存在。', 404);
        const file = await fs.promises.readFile(path.join(__dirname,pathname.slice(1))).catch(()=>null);
        requireValid(file, '未安装视频动作识别资源。',404);
        res.writeHead(200, { 'Content-Type': types.get(pathname), 'Cache-Control':'private, max-age=86400' });
        return res.end(file);
      }
      if (method === 'POST' && pathname === '/api/workflow/chat') {
        return json(res, 200, await queryModel(config, await readBody(req), res, timeoutMs, false, true));
      }
      if (method === 'GET' && pathname === '/api/status') {
        return json(res, 200, { model: config?.model || '', ready: !!config });
      }
      if (pathname === '/api/avatars' || pathname.startsWith('/api/avatars/')) {
        return await avatars({ req, res, pathname, readBody, json });
      }
      if (method === 'POST' && (pathname === '/api/arrange' || pathname === '/api/perform')) {
        const performing = pathname === '/api/perform';
        const deadline = performing ? Math.min(24000, timeoutMs) : timeoutMs;
        return json(res, 200, await queryModel(config, await readBody(req), res, deadline, performing));
      }
      if (pathname === '/api/projects') {
        if (method === 'GET') return json(res, 200, store.list());
        if (method === 'POST') return json(res, 201, store.save(null, await readBody(req)));
      }
      const match = /^\/api\/projects\/([\w-]+)(?:\/(versions)(?:\/(\d+))?)?$/.exec(pathname);
      if (match) {
        const [, id, versions, number] = match;
        if (method === 'GET') {
          return json(res, 200, versions && !number ? store.versions(id) : store.read(id, number && Number(number)));
        }
        if (!versions && method === 'PUT') return json(res, 200, store.save(id, await readBody(req)));
        if (!versions && method === 'DELETE') {
          const rev = searchParams.get('revision');
          requireValid(/^[1-9]\d*$/.test(rev), '归档前请提供正确的版本号。');
          return json(res, 200, store.archive(id, Number(rev)));
        }
      }
      throw new ApiError(404, '未找到此接口。');
    } catch (error) {
      req.resume();
      if (error instanceof ApiError || error instanceof AvatarError) return json(res, error.status, { error: error.message });
      json(res, 500, { error: '本地服务处理失败，请检查数据目录是否可写或稍后重试。' });
    }
  });
  server.once('close', store.close);
  return server;
}

module.exports = { createServer, arrangeInput };
function localEnvironment() {
  const env = {...process.env};
  // Optional Windows user-scope vault. Never send a credential to the browser or write it to the project.
  if (process.platform === 'win32' && !env.MESHY_API_KEY && env.LOCALAPPDATA &&
      fs.existsSync(path.join(env.LOCALAPPDATA,'Yingchang','meshy.dpapi'))) {
    try {
      const {execFileSync}=require('node:child_process');
      const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
      env.MESHY_API_KEY=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',
        "$p=Join-Path $env:LOCALAPPDATA 'Yingchang/meshy.dpapi'; $s=Get-Content -LiteralPath $p | ConvertTo-SecureString; [Console]::Write(([System.Net.NetworkCredential]::new([String]::Empty, $s)).Password)"],
        {env:Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase()!=='psmodulepath')),timeout:10000, windowsHide:true,stdio:['ignore','pipe','ignore'],encoding:'utf8'}).trim();
    } catch { console.warn('本机 Meshy 凭据未解锁。'); }
  }
  return env;
}
if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('PORT 应为 0 至 65535 之间的整数。');
    process.exitCode = 1;
  } else {
    try {
      const alongside = path.join(__dirname, 'yingchang.html');
      const server = createServer({env:localEnvironment(),htmlPath: fs.existsSync(alongside) ? alongside : path.join(__dirname,'..','yingchang.html')});
      server.on('error', () => {
        console.error('本地服务启动失败，请检查端口是否已被占用。');
        process.exitCode = 1;
      });
      server.listen(port, HOST, () => console.log('映场已启动 http://' + HOST + ':' + server.address().port + '/?view=canvas'));
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
    } catch {
      console.error('无法打开工程库，请检查 YING_DATA_DIR 目录权限和 Node.js 版本。');
      process.exitCode = 1;
    }
  }
}
