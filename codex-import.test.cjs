'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { render, outputSchema, compile } = require('./codex-import.cjs');
const { createBridge } = require('./codex-bridge.cjs');
const input = {
  text: '有人按门铃。',
  actor: '林岚',
  actions: [
    { id: 'nod_soft', label: '轻轻点头', ms: 1200, use: 'gesture', from: '桌前', to: '桌前', shot: 'face' },
    { id: 'sample', label: '未完成动作', ms: 1200, use: 'preview', from: '桌前', to: '桌前', shot: 'face' },
  ],
};
const source = {
  title: '晚安',
  actor: '林岚',
  setup: input.text,
  chapters: [
    {
      title: '来客',
      goal: '辨认访客',
      scenes: [
        {
          name: '猫眼',
          ending: false,
          line: '你在家吗？',
          choices: [
            { option: '看看窗外', emotion: '紧张', reply: '好。', actionId: 'nod_soft', target: '窗边' },
          ],
        },
        { name: '窗边', ending: true, line: '雨停了。', choices: [] },
      ],
    },
  ],
};
test('动作受库限制，模型结果通过同一导入器再按演员动作绑定', () => {
  const s = outputSchema(input);
  const items = s.properties.chapters.items.properties.scenes.items.properties.choices.items;
  assert.deepEqual(items.properties.actionId.enum, ['', 'nod_soft']);
  const data = compile(render(source, input), input);
  assert.equal(data.project.nodes[0].branches[0].actionId, 'nod_soft');
  assert.equal(data.project.nodes[0].mode, 'free');
  const invalid = structuredClone(source);
  invalid.chapters[0].scenes[0].choices[0].actionId = 'sample';
  assert.throws(() => render(invalid, input), /库外/);
});
test('仅工作台点击发送触发模型，拒绝其它站点，空文本和并发请求', async (t) => {
  let calls = 0,
    finish;
  const hold = new Promise((r) => {
    finish = r;
  });
  const srv = createBridge(async () => {
    calls++;
    await hold;
    return render(source, input);
  });
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => {
    finish();
    srv.closeAllConnections();
    srv.close();
  });
  const url = 'http://127.0.0.1:' + srv.address().port;
  const headers = {
    Origin: 'http://127.0.0.1:4173',
    'X-Ying-Client': 'studio',
    'Content-Type': 'application/json',
  };
  const post = (body, h = headers) =>
    fetch(url + '/arrange', { method: 'POST', headers: h, body: JSON.stringify(body) });
  assert.equal((await post(input, { ...headers, Origin: 'https://example.invalid' })).status, 403);
  assert.equal((await post(input, { ...headers, 'X-Ying-Client': '' })).status, 403);
  assert.equal((await post({ ...input, text: '' })).status, 400);
  assert.equal(calls, 0);
  const first = post(input);
  for (let i = 0; i < 30 && !calls; i++) await new Promise((r) => setTimeout(r, 8));
  assert.equal(calls, 1);
  assert.equal((await post(input)).status, 409);
  finish();
  const response = await first;
  assert.equal(response.status, 200);
  assert.equal((await response.json()).project.nodes.length, 2);
  assert.equal(calls, 1);
});
test('编排服务允许连续台词、指定口播后动作和无额外回应的选择', () => {
  const raw = structuredClone(source),
    scenes = raw.chapters[0].scenes;
  scenes.unshift(
    { name: '门铃', line: '别出声。', ending: false, choices: [], next: '走廊', actionId: 'nod_soft' },
    { name: '走廊', line: '又有人敲门。', ending: false, choices: [], next: '猫眼' },
  );
  scenes[2].choices[0].reply = '';
  const data = compile(render(raw, input), input);
  assert.deepEqual(
    data.project.nodes.map((n) => n.kind),
    ['dialogue', 'dialogue', 'choice', undefined],
  );
  assert.equal(data.project.nodes[0].branches[0].actionId, 'nod_soft');
  assert.equal(data.project.nodes[2].branches[0].direct, true);
});
