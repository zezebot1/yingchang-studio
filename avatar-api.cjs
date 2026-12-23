'use strict';

// 本机的随机任务编号是读取凭据。数据库只保存它的摘要，原图、密钥和临时下载地址不落盘。
const { randomUUID, createHash, createHmac } = require('node:crypto');
const { Buffer } = require('node:buffer');
const TRIPO = 'https://openapi.tripo3d.ai/v3';
const MESHY = 'https://api.meshy.ai/openapi/v2';
const IMAGE_LIMIT = 5 * 1024 * 1024;
const FILE_LIMIT = 64 * 1024 * 1024;
const JSON_LIMIT = 256 * 1024;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const record = (x) => x && typeof x === 'object' && !Array.isArray(x);
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,300}$/.test(id);
const badReply = '建模服务返回的任务数据无效，请检查服务配置。';

class AvatarError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function verify(ok, message = badReply, status = 502) {
  if (!ok) throw new AvatarError(status, message);
}

function configuration(env) {
  const configs = new Map();
  const credential = (key) => typeof key === 'string' && /^[\x21-\x7e]{1,4096}$/.test(key);
  function register(name, endpoint, key) {
    const scope = digest(JSON.stringify([name, endpoint, key]));
    configs.set(name, { name, endpoint, key, scope });
  }
  const companyKey = (env.YING_AVATAR_KEY || '').trim();
  if (env.YING_AVATAR_URL && (!companyKey || credential(companyKey))) {
    try {
      const url = new URL(env.YING_AVATAR_URL);
      const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
      const secure = url.protocol === 'https:' || (loopback && url.protocol === 'http:');
      if (secure && !url.username && !url.password && !url.search && !url.hash)
        register('company', url.href.replace(/\/+$/, ''), companyKey);
    } catch {
      /* 地址无效时不发布该服务，不回显地址或凭据。 */
    }
  }
  const tripoKey = (env.TRIPO_API_KEY || '').trim();
  if (credential(tripoKey)) register('tripo', TRIPO, tripoKey);
  const meshyKey = (env.MESHY_API_KEY || '').trim();
  if (credential(meshyKey)) register('meshy', MESHY, meshyKey);
  return configs;
}

function readImage(value) {
  const invalid = '请选择 PNG 或 JPEG 格式的有效图片。';
  const match = typeof value === 'string' && /^data:image\/(png|jpeg);base64,/i.exec(value);
  verify(match, invalid, 422);
  const encoded = value.slice(match[0].length);
  verify(encoded.length <= Math.ceil(IMAGE_LIMIT / 3) * 4, '原图不能超过 5 MiB。', 413);
  const bytes = Buffer.from(encoded, 'base64');
  verify(bytes.length <= IMAGE_LIMIT, '原图不能超过 5 MiB。', 413);
  verify(bytes.toString('base64') === encoded, invalid, 422);
  const type = match[1].toLowerCase();
  if (type === 'png') {
    verify(
      bytes.length >= 45 &&
        bytes.toString('hex', 0, 16) === '89504e470d0a1a0a0000000d49484452' &&
        bytes.readUInt32BE(16) &&
        bytes.readUInt32BE(20) &&
        bytes.toString('hex', bytes.length - 12) === '0000000049454e44ae426082',
      invalid,
      422,
    );
  } else {
    verify(
      bytes.length >= 12 &&
        bytes.toString('hex', 0, 3) === 'ffd8ff' &&
        bytes.readUInt16BE(bytes.length - 2) === 0xffd9,
      invalid,
      422,
    );
  }
  return { bytes, type };
}

async function readBounded(response, max) {
  const message = max === FILE_LIMIT ? '建模结果超过 64 MiB。' : '建模服务返回的信息过大。';
  verify(response.body);
  verify(Number(response.headers.get('content-length')) <= max, message);
  const chunks = [];
  let size = 0;
  for await (const piece of response.body) {
    size += piece.byteLength;
    verify(size <= max, message);
    chunks.push(piece);
  }
  verify(size > 0, '建模服务未返回文件内容。');
  return Buffer.concat(chunks, size);
}

function checkFile(bytes, format, driverId, contentType, needsRig = false) {
  const invalid = '模型文件无效或包含外部依赖，请导出独立 GLB 文件。';
  if (format === '3dgs') {
    // 已绑定驱动的公司资产可以是 SDK 私有二进制，作为附件交付，浏览器不解释为网页。
    if (driverId) {
      verify(
        !/^(?:text\/|application\/(?:json|xml|xhtml\+xml))/i.test(contentType || '') &&
          !/^\s*(?:<!doctype\s+html|<html\b)/i.test(bytes.toString('utf8', 0, 128)),
        '公司建模服务未返回数字人二进制文件。',
      );
      return;
    }
    // 与工作台的加载器保持一致。标准高斯 PLY 有头部，SPLAT 每个高斯占 32 字节。
    const message = '需要标准二进制 3DGS PLY 或 SPLAT 文件。';
    const header = bytes.toString('latin1', 0, 8192);
    if (header.startsWith('ply')) {
      const count = Number(header.match(/element vertex (\d+)/)?.[1]);
      const end = header.indexOf('end_header');
      verify(
        count > 0 &&
          count <= 2200000 &&
          end > 0 &&
          bytes.length > end + 11 &&
          ['format binary_little_endian', 'scale_0', 'rot_0', 'opacity'].every(
            (s) => header.indexOf(s) >= 0 && header.indexOf(s) < end,
          ),
        message,
      );
      return;
    }
    verify(bytes.length % 32 === 0, message);
    for (let i = 0; i < bytes.length; i += 32) {
      for (let n = 0; n < 6; n++) {
        const value = bytes.readFloatLE(i + n * 4);
        verify(Number.isFinite(value) && Math.abs(value) <= 1e6 && (n < 3 || value > 0), message);
      }
    }
    return;
  }
  verify(
    bytes.length > 20 &&
      bytes.toString('latin1', 0, 4) === 'glTF' &&
      bytes.readUInt32LE(4) === 2 &&
      bytes.readUInt32LE(8) === bytes.length &&
      bytes.toString('latin1', 16, 20) === 'JSON',
    invalid,
  );
  const len = bytes.readUInt32LE(12);
  verify(len > 0 && len <= 8 * 1024 * 1024 && len % 4 === 0 && 20 + len <= bytes.length, invalid);
  let data;
  try {
    data = JSON.parse(bytes.toString('utf8', 20, 20 + len));
  } catch {
    throw new AvatarError(502, invalid);
  }
  verify(data?.asset?.version === '2.0', invalid);
  for (const items of [data.images, data.buffers]) {
    if (items === undefined) continue;
    verify(Array.isArray(items) && items.every((x) => record(x) && x.uri == null), invalid);
  }
  if (needsRig) {
    verify(
      Array.isArray(data.nodes) &&
        Array.isArray(data.skins) &&
        data.skins.some(
          (skin) =>
            Array.isArray(skin?.joints) &&
            skin.joints.length > 0 &&
            skin.joints.every((index) => Number.isInteger(index) && record(data.nodes[index])),
        ),
      'Meshy 绑骨结果缺少有效骨骼，请检查原模型。',
    );
  }
}

function assetUrl(value, provider = 'tripo') {
  // 文件必须来自当前供应商的 HTTPS 资产主机。前端和公司任务均不能指定下载主机。
  verify(typeof value === 'string' && value.length <= 16384);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new AvatarError(502, badReply);
  }
  verify(
    url.protocol === 'https:' &&
      (provider === 'meshy' ? url.hostname === 'assets.meshy.ai' : url.hostname.endsWith('.tripo3d.ai')) &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash,
    '建模结果下载地址不在允许范围内。',
  );
  return url.href;
}

// 只有持有原始任务编号的客户端才能找回同一个子任务。数据库不保存任一本机编号原文。
function rigId(parent, remote) {
  const bytes = createHmac('sha256', parent)
    .update('meshy/rig/' + remote)
    .digest();
  bytes[6] = (bytes[6] & 15) | 0x80;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const hex = bytes.toString('hex', 0, 16);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function meshyFile(row, data) {
  return row.rig_source ? data.output?.rigged_character_glb_url : data.output?.model_urls?.glb;
}
function meshyStatus(row, data, retryAfter) {
  const rig = !!row.rig_source;
  verify(data.id === row.remote && data.type === (rig ? 'rig' : 'image-to-3d'));
  const phases = {
    PENDING: 'queued',
    IN_PROGRESS: 'running',
    SUCCEEDED: 'succeeded',
    FAILED: 'failed',
    CANCELED: 'failed',
  };
  verify(typeof data.status === 'string' && Object.hasOwn(phases, data.status));
  const status = phases[data.status];
  const progress = data.progress ?? 0;
  verify(Number.isFinite(progress) && progress >= 0 && progress <= 100);
  const result = { kind: rig ? 'rig' : 'model', status, progress: Math.round(progress) };
  if (status === 'queued' || status === 'running') result.retryAfter = retryAfter;
  if (status === 'failed')
    result.error =
      data.status === 'CANCELED'
        ? 'Meshy 任务已取消。'
        : rig
          ? '自动绑骨失败。请检查人物是否全身可见、四肢清晰。'
          : 'Meshy 未完成建模，请检查原图和服务状态。';
  if (status === 'succeeded') {
    result.progress = 100;
    if (data.expires_at != null) {
      verify(Number.isSafeInteger(data.expires_at) && data.expires_at > 0);
      result.expiresAt = data.expires_at;
      if (data.expires_at <= Date.now())
        return { ...result, status: 'failed', error: 'Meshy 文件已过期，请使用已下载的资产。' };
    }
    const url = meshyFile(row, data);
    if (!url)
      return {
        ...result,
        status: 'failed',
        error: rig ? 'Meshy 未返回绑骨后的 GLB。' : 'Meshy 未返回 GLB 模型。',
      };
    assetUrl(url, 'meshy');
    result.format = 'glb';
  }
  return result;
}

function statusOf(row, data) {
  const tripo = row.provider === 'tripo';
  const remote = tripo ? data.task_id : data.id;
  verify(remote === row.remote);
  if (tripo) verify(!data.type || data.type === 'image_to_model');
  const expired = tripo && (data.files_expired === true || data.status === 'expired');
  const failed = expired || ['failed', 'banned', 'cancelled', 'canceled'].includes(data.status);
  const status = failed ? 'failed' : tripo && data.status === 'success' ? 'succeeded' : data.status;
  verify(['queued', 'running', 'succeeded', 'failed'].includes(status));
  const progress = status === 'succeeded' ? 100 : (data.progress ?? 0);
  verify(Number.isFinite(progress) && progress >= 0 && progress <= 100);
  const result = { status, progress: Math.round(progress) };
  if (failed)
    result.error = expired ? '生成文件已过期，请重新生成。' : '建模任务未完成，请检查原图或服务状态。';
  if (status === 'succeeded') {
    result.format = tripo ? 'glb' : data.format;
    verify(['glb', '3dgs'].includes(result.format));
    if (!tripo && data.driverId != null && data.driverId !== '') {
      verify(validId(data.driverId));
      result.driverId = data.driverId;
    }
    if (tripo) assetUrl(data.output?.model_url);
  }
  return result;
}

function createAvatarApi({ db, env, timeoutMs, fetchImpl = fetch }) {
  const providers = configuration(env);
  db.exec(
    'CREATE TABLE IF NOT EXISTS avatar_jobs (token TEXT PRIMARY KEY, provider TEXT NOT NULL, scope TEXT NOT NULL, remote TEXT NOT NULL, name TEXT NOT NULL, rig_source TEXT)',
  );
  if (
    !db
      .prepare('PRAGMA table_info(avatar_jobs)')
      .all()
      .some((column) => column.name === 'rig_source')
  )
    db.exec('ALTER TABLE avatar_jobs ADD COLUMN rig_source TEXT');
  db.exec(
    'CREATE INDEX IF NOT EXISTS avatar_rig_source ON avatar_jobs(rig_source) WHERE rig_source IS NOT NULL',
  );
  const add = db.prepare(
    'INSERT INTO avatar_jobs (token, provider, scope, remote, name, rig_source) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const find = db.prepare('SELECT provider, scope, remote, name, rig_source FROM avatar_jobs WHERE token=?');
  const lastRig = db.prepare(
    'SELECT provider, scope, remote, name, rig_source FROM avatar_jobs WHERE rig_source=? ORDER BY rowid DESC LIMIT 1',
  );
  const submitting = new Set();
  const noSecrets = (value) => {
    for (const { key } of providers.values()) {
      if (key && value.includes(key)) throw new AvatarError(502, '建模服务返回了敏感内容，已停止处理。');
    }
  };

  async function perform(req, res, pathname, body) {
    const starting = req.method === 'POST' && pathname === '/api/avatars';
    const match = /^\/api\/avatars\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/file|\/rig)?$/.exec(
      pathname,
    );
    const downloading = match?.[2] === '/file';
    const rigging = req.method === 'POST' && match?.[2] === '/rig';
    verify(
      starting || rigging || (req.method === 'GET' && match && match[2] !== '/rig'),
      '未找到此任务。',
      404,
    );
    const id = starting ? randomUUID() : match[1];
    const row = starting ? { provider: body.provider, name: body.name } : find.get(digest(id));
    verify(row, '未找到此任务。', 404);
    const config = providers.get(row.provider);
    verify(config, '未配置所选建模服务，请检查本机服务设置。', 503);
    verify(starting || config.scope === row.scope, '未找到此任务。', 404);
    const tripo = config.name === 'tripo';
    const meshy = config.name === 'meshy';
    let retryAfter = 5;
    if (rigging) {
      verify(meshy && !row.rig_source, '仅支持对 Meshy 生成的原始模型绑骨。', 409);
      verify(!Object.keys(body).length, '绑骨只需当前模型的本机任务编号。', 422);
      verify(!submitting.has(id), '正在提交绑骨任务，请稍后再试。', 409);
      submitting.add(id);
    }
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    const timer = setTimeout(stop, Math.min(timeoutMs, downloading ? 120000 : 60000));
    res.once('close', stop);

    async function request(url, options = {}, asset = false) {
      const headers = { ...options.headers };
      if (!asset && config.key) headers.Authorization = 'Bearer ' + config.key;
      const response = await fetchImpl(url, {
        ...options,
        headers,
        redirect: 'error',
        credentials: 'omit',
        signal: ctl.signal,
      });
      if (!response.ok) {
        const message = {
          401: '建模服务认证失败，请检查服务端密钥。',
          402: '建模账户余额不足，请检查可用额度。',
          403: '当前账号无权执行该建模请求。',
          404: '建模任务或资源不存在，可能已过期。',
          429: '建模服务繁忙或额度不足，请稍后再试。',
        }[response.status];
        throw new AvatarError(502, message || '建模服务拒绝了请求，请检查原图和服务配置。');
      }
      return response;
    }
    async function api(path, payload) {
      const options =
        payload instanceof FormData
          ? { method: 'POST', body: payload }
          : payload
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
              }
            : { method: 'GET' };
      const response = await request(config.endpoint + path, options);
      if (meshy) {
        const hint = Number(response.headers.get('retry-after'));
        retryAfter = Number.isSafeInteger(hint) && hint > 0 && hint <= 3600 ? hint : 5;
      }
      const data = JSON.parse((await readBounded(response, JSON_LIMIT)).toString('utf8'));
      verify(record(data));
      noSecrets(JSON.stringify(data));
      if (tripo) {
        verify(data.code === 0 && record(data.data), 'Tripo 任务失败，请检查服务配置和账户额度。');
        return data.data;
      }
      return data;
    }
    const info = (data, job = row, localId = id) => {
      const state = meshy ? meshyStatus(job, data, retryAfter) : statusOf(job, data);
      const result = { id: localId, provider: job.provider, name: job.name, ...state };
      if (result.status === 'succeeded') result.fileUrl = '/api/avatars/' + localId + '/file';
      return result;
    };
    async function startRig() {
      const source = digest(id);
      const previous = lastRig.get(source);
      if (previous) {
        verify(previous.provider === 'meshy' && previous.scope === config.scope && validId(previous.remote));
        const prior = await api('/tasks/' + previous.remote);
        const existing = info(prior, previous, rigId(id, previous.remote));
        // 重试丢失的提交响应时复用已受理的任务。仅在明确失败或取消后允许重新付费提交。
        if (!['FAILED', 'CANCELED'].includes(prior.status)) return existing;
      }
      const model = info(await api('/tasks/' + row.remote));
      verify(model.status === 'succeeded', '原模型尚未完成或已过期，暂时无法绑骨。', 409);
      const data = await api('/rigging', {
        input_task_id: row.remote,
        animation_type: 'biped',
        skeleton_template: 'mixamo',
      });
      verify(validId(data.id) && data.id !== row.remote);
      const child = { ...row, remote: data.id, rig_source: source };
      const childId = rigId(id, child.remote);
      const result = info(data, child, childId);
      add.run(digest(childId), child.provider, config.scope, child.remote, child.name, source);
      return result;
    }
    try {
      if (starting) {
        verify(
          Object.keys(body).every((k) => ['provider', 'name', 'image'].includes(k)),
          '只支持提供建模服务、角色名称和原图。',
          422,
        );
        verify(
          typeof row.name === 'string' &&
            row.name.trim() &&
            [...row.name].length <= 300 &&
            !/[\x00-\x1f\x7f]/.test(row.name),
          '请填写 1 至 300 个字符的角色名。',
          422,
        );
        row.name = row.name.trim();
        const { bytes, type } = readImage(body.image);
        let data;
        if (meshy) {
          data = await api('/image-to-3d', {
            image_url: body.image,
            ai_model: 'meshy-7.5',
            should_texture: true,
            texture_model: 'meshy-7',
            pose_mode: 't-pose',
            should_remesh: true,
            target_polycount: 30000,
            target_formats: ['glb'],
          });
          row.remote = data.id;
        } else if (tripo) {
          const form = new FormData();
          form.append('file', new Blob([bytes], { type: 'image/' + type }), 'portrait.' + type);
          const uploaded = await api('/files', form);
          verify(validId(uploaded.file_token));
          data = await api('/generation/image-to-model', {
            input: uploaded.file_token,
            model: 'v3.1-20260211',
          });
          row.remote = data.task_id;
        } else {
          data = await api('', { name: row.name, image: body.image });
          row.remote = data.id;
        }
        verify(validId(row.remote));
        const result = info({ status: 'queued', ...data });
        add.run(digest(id), row.provider, config.scope, row.remote, row.name, null);
        return result;
      }
      verify(validId(row.remote));
      if (rigging) return await startRig();
      // 下载前重新查询任务以获得当下有效的签名地址，不向浏览器泄露其内容。
      const path = (tripo || meshy ? '/tasks/' : '/') + row.remote;
      const data = await api(path);
      const result = info(data);
      if (!downloading) return result;
      verify(result.status === 'succeeded', '任务尚未完成或结果已经失效。', 409);
      const url = meshy
        ? assetUrl(meshyFile(row, data), 'meshy')
        : tripo
          ? assetUrl(data.output.model_url)
          : config.endpoint + path + '/file';
      const response = await request(url, { method: 'GET' }, tripo || meshy);
      const bytes = await readBounded(response, FILE_LIMIT);
      noSecrets(bytes);
      checkFile(
        bytes,
        result.format,
        result.driverId,
        response.headers.get('content-type'),
        result.kind === 'rig',
      );
      return { bytes, format: result.format };
    } catch (err) {
      if (err instanceof AvatarError) throw err;
      if (ctl.signal.aborted) throw new AvatarError(504, '建模服务响应超时，请稍后查询。');
      throw new AvatarError(502, '无法读取建模服务结果，请检查服务状态。');
    } finally {
      if (rigging) submitting.delete(id);
      clearTimeout(timer);
      res.off('close', stop);
      ctl.abort();
    }
  }

  return async function handle({ req, res, pathname, readBody, json }) {
    verify(
      req.headers['x-ying-client'] === 'studio' &&
        (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'),
      '请从本机工作台访问建模服务。',
      403,
    );
    if (req.method === 'GET' && pathname === '/api/avatars')
      return json(res, 200, { providers: [...providers.keys()] });
    const starting = req.method === 'POST';
    if (starting)
      verify(
        /^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''),
        '建模请求需使用 JSON 格式。',
        415,
      );
    const result = await perform(req, res, pathname, starting ? await readBody(req) : undefined);
    if (res.destroyed) return;
    if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
    if (!result.bytes) return json(res, starting ? 201 : 200, result);
    res.writeHead(200, {
      'Content-Type': result.format === 'glb' ? 'model/gltf-binary' : 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="avatar.' + result.format + '"',
      'Content-Length': result.bytes.length,
    });
    res.end(result.bytes);
  };
}

module.exports = { AvatarError, createAvatarApi };
