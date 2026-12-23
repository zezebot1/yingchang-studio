'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ai = require('./runtime-ai.js');

const scene = {
  actor: '小林',
  chapter: '雨夜',
  goal: '再谈那封信',
  facts: '信还没寄。',
  mode: 'free',
  context: '这封信我还没想好。',
  input: '要不先排练一下怎么开口？',
  options: [
    { id: 'wait', name: '等一晚', line: '明天再说。', example: '先别急。', action: '', emotion: '克制' },
    { id: 'mail', name: '寄出', line: '这就寄吧。', example: '寄吧。', action: '封信', emotion: '平静' },
  ],
  gestures: [{ id: 'nod', label: '点头' }],
  autoMotion: true,
  history: [],
  values: [{ name: '信任', value: 3 }],
  pulse: '信任',
};
const text = { title: '开口之前', aim: '排练道歉的第一句', beat: '她试了一句开场白，请你听听语气。' };
const anchor = '回到这封信今天寄不寄的问题。';
const context = (turn) => ({
  ...scene,
  detour: {
    phase: turn === 0 ? 'available' : turn < 3 ? 'active' : 'closing',
    ...(turn ? text : { title: '', aim: '', beat: '' }),
    turn,
    returnTo: anchor,
  },
});
const answer = {
  line: '让我试试。这样开头你愿意听吗？',
  emotion: '犹豫',
  branchId: null,
  delta: 0,
  reason: '试着排练',
};
const reply = (step, extra = {}) => ({ ...answer, detour: { step, ...text }, ...extra });
const pack = (body) => ({ choices: [{ message: { content: JSON.stringify(body) }, finish_reason: 'stop' }] });

test('无支线配置时保持旧协议，严格请求也不增加字段或提示', () => {
  for (const mode of ['free', 'guided']) {
    const data = { ...scene, mode };
    for (const strict of [true, false]) {
      const body = ai.requestBody(data, 'mock', strict);
      assert.doesNotMatch(JSON.stringify(body), /detour|returnTo|开一段短支线/);
      assert.deepEqual(JSON.parse(body.messages[1].content), data);
      assert.equal(Object.hasOwn(ai.outputSchema(data).properties, 'detour'), false);
    }
    assert.deepEqual(ai.decode(pack(answer), data), answer);
    assert.throws(() => ai.proposal(reply('open'), data), /字段/);
    assert.throws(() => ai.proposal({ ...answer, detour: null }, data), /字段/);
  }
  assert.throws(() => ai.validate({ ...context(0), mode: 'guided' }), /开放即兴/);
});

test('回归锚点、进度和轮次严格匹配，拒绝伪造上下文和附加剧情操作', () => {
  for (const turn of [0, 1, 2, 3]) {
    const data = context(turn);
    const before = structuredClone(data);
    assert.deepEqual(ai.validate(data), data);
    assert.deepEqual(ai.validate(ai.validate(data)), data);
    for (const patch of [
      { phase: 'next' },
      { turn: -1 },
      { turn: 4 },
      { turn: 1.5 },
      { turn: String(turn) },
      { turn: turn ? 0 : 1 },
      { returnTo: '  ' },
      { returnTo: null },
      { returnTo: '长'.repeat(3001) },
      { title: turn ? '' : '提前开启' },
      { beat: turn ? '   ' : ' ' },
      { aim: null },
      { actionId: 'mail' },
    ])
      assert.throws(() => ai.validate({ ...data, detour: { ...data.detour, ...patch } }));
    assert.deepEqual(data, before);
  }
  for (const detour of [null, {}, [], false, 'open', undefined])
    assert.throws(() => ai.validate({ ...scene, detour }));
});

test('结构化输出按阶段裁剪步骤，保留真实候选，玩家内容只进入用户消息', () => {
  for (const [turn, allowed] of [
    [0, ['open']],
    [1, ['continue', 'return']],
    [2, ['continue', 'return']],
    [3, ['return']],
  ]) {
    const data = context(turn);
    const body = ai.requestBody(data, 'mock', true);
    const schema = body.response_format.json_schema.schema;
    assert.deepEqual(schema, ai.outputSchema(data));
    assert.ok(schema.required.includes('detour'));
    assert.deepEqual(schema.properties.branchId.enum, ['wait', 'mail', null]);
    assert.deepEqual(schema.properties.gestureId.enum, ['nod', null]);
    const d = schema.properties.detour;
    assert.deepEqual(d.type, turn === 3 ? 'object' : ['object', 'null']);
    assert.deepEqual(d.properties.step.enum, allowed);
    assert.equal(d.additionalProperties, false);
    assert.deepEqual(d.required, ['step', 'title', 'aim', 'beat']);
    assert.deepEqual(
      ['title', 'aim', 'beat'].map((k) => d.properties[k].maxLength),
      [36, 160, 240],
    );
    const prompt = body.messages[0].content;
    assert.match(prompt, /detour 必填/);
    assert.match(prompt, new RegExp('当前 ' + data.detour.phase));
    assert.doesNotMatch(prompt, /五个必填|六个必填|恰好五个字段/);
    for (const value of [anchor, data.input, text.aim]) assert.ok(!prompt.includes(value));
    assert.deepEqual(JSON.parse(body.messages[1].content), data);
    assert.equal(ai.requestBody(data, 'mock').response_format, undefined);
  }
  const closed = ai.outputSchema({ ...context(3), options: [] });
  assert.equal(closed.properties.detour.type, 'object');
});

test('开场、推进、收束与出口组合逐项验证，未推进的活跃支线拒绝空回复', () => {
  for (const turn of [0, 1, 2, 3]) {
    for (const step of [undefined, null, 'open', 'continue', 'return', 'jump']) {
      for (const branchId of [null, 'wait']) {
        const r = step == null ? { ...answer, branchId } : reply(step, { branchId });
        if (step === null) r.detour = null;
        const valid =
          turn === 0
            ? step == null || (step === 'open' && branchId === null)
            : turn === 3
              ? step === 'return'
              : step === 'return' ||
                (step === 'continue' && branchId === null) ||
                (step == null && branchId !== null);
        const decode = () => ai.decode(pack(r), context(turn));
        if (!valid) assert.throws(decode, /支线/);
        else {
          const parsed = decode();
          assert.deepEqual(parsed, step == null ? { ...answer, branchId } : r);
          assert.deepEqual(ai.proposal(parsed, context(turn)), parsed);
        }
      }
    }
  }
});

test('同轮可选动作和微调信任，不能绕过正式出口、动作与状态规则', () => {
  const open = reply('open', { delta: 1, gestureId: 'nod' });
  assert.deepEqual(ai.proposal(open, context(0)), open);
  const close = reply('return', { branchId: 'wait', gestureId: 'nod' });
  assert.deepEqual(ai.proposal(close, context(3)), close);
  for (const change of [
    { gestureId: 'missing' },
    { branchId: 'hidden' },
    { branchId: 'mail' },
    { delta: 1 },
    { actionId: 'nod' },
    { to: 'secret' },
    { values: [] },
  ])
    assert.throws(() => ai.proposal({ ...close, ...change }, context(3)));
  assert.throws(() => ai.proposal(open, { ...context(0), pulse: '' }));
  const manual = { ...context(3), options: [], pulse: '' };
  delete manual.gestures;
  delete manual.autoMotion;
  assert.deepEqual(ai.outputSchema(manual).properties.branchId.enum, [null]);
  assert.equal(ai.outputSchema(manual).properties.gestureId, undefined);
  assert.deepEqual(ai.proposal(reply('return'), manual), reply('return'));
  assert.throws(() => ai.proposal(close, manual));
});

test('支线字段只接收限长非空文本，保持原数据，拒绝嵌套指令和错误结构', () => {
  const r = reply('open');
  for (const [key, max] of [
    ['title', 36],
    ['aim', 160],
    ['beat', 240],
  ]) {
    const patched = (value) => ({ ...r, detour: { ...r.detour, [key]: value } });
    const padded = patched('  有变化  ');
    assert.equal(ai.proposal(padded, context(0)).detour[key], '有变化');
    assert.equal(padded.detour[key], '  有变化  ');
    assert.doesNotThrow(() => ai.proposal(patched('🌙'.repeat(max)), context(0)));
    for (const invalid of [' ', null, false, 7, [], {}, '🌙'.repeat(max + 1), '\x01'])
      assert.throws(() => ai.proposal(patched(invalid), context(0)));
  }
  for (const invalid of [
    { ...r.detour, actionId: 'open' },
    [],
    'open',
    { step: 'open' },
    { ...text, step: ['open'] },
  ])
    assert.throws(() => ai.proposal({ ...r, detour: invalid }, context(0)));
});

test('支线状态仅从已完成记录推导，撤销、回放、中断和返回同场都不会串线', () => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('./detour.js'), 'utf8'), sandbox);
  const node = { id: 'here', name: '雨夜', mode: 'free', line: scene.context, goal: scene.goal };
  const rounds = [];
  const get = (returning = false) => sandbox.detourInput(node, returning, rounds).detour;
  const commit = (step) => {
    const r = { source: 'here', branch: '', status: 'completed' };
    sandbox.finishDetour(r, { step, ...text }, node, rounds);
    rounds.push(r);
  };
  assert.equal(get().phase, 'available');
  commit('open');
  for (const status of ['aborted', 'failed', 'pending'])
    rounds.push({ status, branch: 'mail', source: 'here' });
  assert.equal(get().turn, 1);
  assert.equal(get(true).phase, 'closing');
  assert.equal(get().phase, 'active');
  commit('continue');
  assert.equal(get().turn, 2);
  commit('continue');
  assert.equal(get().phase, 'closing');
  commit('return');
  assert.equal(get().phase, 'available');
  rounds.pop();
  assert.equal(get().phase, 'closing');
  rounds.push({ source: 'here', status: 'completed', branch: 'self' });
  assert.equal(get().phase, 'available');
  assert.equal(sandbox.detourInput({ ...node, mode: 'guided' }, false, rounds).detour, undefined);
});
