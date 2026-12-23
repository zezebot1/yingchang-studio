'use strict';
const { createServer } = require('node:http');
const { arrangeInput } = require('./server.cjs');
const { generate, compile, codexPath } = require('./codex-import.cjs');
const origins = new Set(['http://127.0.0.1:4173', 'http://localhost:4173']);
function createBridge(infer = generate) {
  let busy = false;
  return createServer(async (req, res) => {
    const send = (status, data) => {
      if (res.destroyed) return;
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(data));
    };
    const origin = req.headers.origin;
    if (!origins.has(origin) || req.headers.host !== '127.0.0.1:' + req.socket.localPort)
      return send(403, { error: '仅限本机映场页面。' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    if (req.url === '/ready' && req.method === 'GET')
      return send(200, { name: 'ying-codex-import', available: !!codexPath() });
    if (req.url !== '/arrange') return send(404, { error: '接口不存在。' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type, X-Ying-Client',
      });
      res.end();
      return;
    }
    if (
      req.method !== 'POST' ||
      req.headers['x-ying-client'] !== 'studio' ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')
    )
      return send(403, { error: '不支持此请求。' });
    if (busy) return send(409, { error: 'Codex 正在编排另一份剧本。请稍后再试。' });
    let input;
    try {
      const chunks = [];
      let length = 0;
      for await (const b of req.iterator({ destroyOnReturn: false })) {
        length += b.length;
        if (length > 1024 * 1024) return send(413, { error: '本次提交过大，请精简剧本或动作库。' });
        chunks.push(b);
      }
      input = arrangeInput(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      if (input.actions.length > 200) return send(422, { error: '请最多选择 200 个动作。' });
    } catch (err) {
      return send(400, { error: err.status ? err.message : '请检查剧本和动作格式。' });
    }
    if (busy || res.destroyed) return send(409, { error: '有一份剧本正在编排。' });
    busy = true;
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      const script = await infer(input, controller.signal);
      const data = compile(script, input);
      send(200, data);
    } catch (err) {
      send(422, { error: (err.message || '未能完成编排。').slice(0, 400) });
    } finally {
      busy = false;
    }
  });
}
if (require.main === module) {
  if (!codexPath()) throw Error('未找到 Codex CLI。');
  const server = createBridge();
  server.on('error', (err) => {
    console.error(
      err.code === 'EADDRINUSE' ? 'Codex import port 4174 already in use.' : 'Unable to start Codex import.',
    );
    process.exitCode = 1;
  });
  server.listen(4174, '127.0.0.1', () =>
    console.log('Codex import ready. Open http://127.0.0.1:4173/?view=create&space=story . Ctrl+C to stop.'),
  );
}
module.exports = { createBridge };
