'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const check = require('./schema.js');
const line = '我知道了。';
const branch = (to, actionId = '', id = '0') => ({
  id,
  name: '询问',
  example: '问他',
  keywords: '先问, 再问，追问',
  line,
  emotion: '平静',
  actionId,
  to,
});
const node = (id, branches = [], pose = '站') => ({
  id,
  name: '大厅',
  line,
  pose,
  ending: branches.length === 0,
  branches,
});
const action = { id: '1-', label: '坐', from: '站', to: '坐', shot: 'keep', ms: 300 };
function make(nodes = [node('1', [branch('2', '1-')]), node('2', [], '坐')]) {
  return {
    version: 1,
    title: '剧本',
    actor: '陈',
    actorId: '3_a-B',
    setup: '晚上',
    nodes,
    actions: [{ ...action }],
  };
}
function bad(p, pattern) {
  const messages = check(p);
  assert.ok(messages.length && messages.length <= 10);
  assert.match(messages.join(' '), pattern);
}

test('首节点为起点，允许可退出循环、局部重复分支编号和未用动作，原数据不变', () => {
  const p = make([node('1', [branch('2')]), node('2', [branch('1'), branch('3', '', 'a')]), node('3')]);
  const snapshot = JSON.stringify(p);
  assert.deepEqual(check(p), []);
  assert.equal(JSON.stringify(p), snapshot);
  p.actions = [];
  assert.deepEqual(check(p), []);
  assert.deepEqual(check(make()), []);
  assert.deepEqual(check(make([node('__proto__', [branch('constructor')]), node('constructor')])), []);
});

test('拒绝重复编号、缺失目标和断开的动作', () => {
  bad(make([node('a'), node('a')]), /重复/);
  bad(make([node('a', [branch('b'), branch('b')]), node('b')]), /重复/);
  bad({ ...make(), actions: [action, action] }, /重复/);
  bad(make([node('a', [branch('b')])]), /目标节点不存在/);
  bad({ ...make(), actions: [] }, /动作不存在/);
  bad(make([node('a', [branch('b')]), node('b', [], '坐')]), /姿态/);
  for (const key of ['from', 'to']) bad({ ...make(), actions: [{ ...action, [key]: '走' }] }, /姿态/);
});

test('区分无出口的循环、不可达节点和无效结局', () => {
  bad(make([node('a', [branch('a')]), node('b')]), /起点没有可达结局/);
  bad(make([node('a', [branch('b'), branch('c', '', 'x')]), node('b', [branch('b')]), node('c')]), /通往结局/);
  bad(make([node('a'), node('b')]), /不可达/);
  bad(make([{ ...node('a'), ending: false }]), /至少需要一个分支/);
  bad(make([{ ...node('a', [branch('a')]), ending: true }]), /结局不能/);
});

test('时长、镜头、文本和编号按规范校验', () => {
  for (const ms of [299, 12001, 500.5, NaN, '1000']) bad({ ...make(), actions: [{ ...action, ms }] }, /时长/);
  for (const shot of ['face', 'play', 'mail', 'keep']) {
    assert.deepEqual(check({ ...make(), actions: [{ ...action, shot, ms: 12000 }] }), []);
  }
  bad({ ...make(), actions: [{ ...action, shot: 'invalid' }] }, /镜头/);
  for (const actorId of ['不', 'hello world', '', ' ', 'a/']) bad({ ...make(), actorId }, /编号/);
  for (const keywords of ['', '  ', 'A,,B', '，', 5, []]) {
    const p = make();
    p.nodes[0].branches[0].keywords = keywords;
    bad(p, /关键词/);
  }
  const p = make();
  p.title = '字'.repeat(300);
  p.setup = p.nodes[0].line = p.nodes[0].branches[0].keywords = '字'.repeat(1500);
  assert.deepEqual(check(p), []);
  bad({ ...p, title: p.title + '字' }, /300/);
  bad({ ...p, setup: p.setup + '字' }, /1500/);
  p.nodes[0].pose = ' ';
  bad(p, /姿态/);
});

test('缺项、异常类型和超大数组不会崩溃或刷屏', () => {
  for (const p of [
    undefined,
    null,
    [],
    7,
    {},
    make([]),
    make([null]),
    make([node('a', [null])]),
    { ...make(), version: '1' },
    { ...make(), invalid: true },
    make(Array(500).fill(null)),
    { ...make(), nodes: new Array(1001) },
    { ...make(), actions: new Array(2001) },
    { ...make(), nodes: [node('a', new Array(201))] },
  ])
    bad(p, /[\u4e00-\u9fff]/);
  const p = make();
  delete p.nodes[0].branches[0].actionId;
  bad(p, /动作编号/);
  const many = Array.from({ length: 200 }, (_, i) => branch('0', '', String(i)));
  bad(make(Array.from({ length: 51 }, (_, i) => node(String(i), many))), /10000/);
});

test('支持一千个节点的连续路径，不依赖递归', () => {
  const nodes = Array.from({ length: 1000 }, (_, i) =>
    node(String(i), i === 999 ? [] : [branch(String(i + 1))]),
  );
  assert.deepEqual(check(make(nodes)), []);
});

function expanded() {
  const p = make();
  p.chapters = [
    { id: 'c1', title: '门外', goal: '请客人进门' },
    { id: 'c2', title: '待写', goal: '' },
  ];
  p.variables = [{ id: 'trust', name: '信任', initial: 0 }];
  const [start, end] = p.nodes;
  Object.assign(start, {
    chapterId: 'c1',
    mode: 'free',
    pulse: 'trust',
    facts: '屋里有人。',
    goal: '了解来意',
  });
  Object.assign(end, { chapterId: 'c1', pulse: '', facts: '', goal: '' });
  start.branches.push({
    ...start.branches[0],
    id: 'alt',
    gate: { key: 'trust', min: 10 },
    effect: { key: 'trust', delta: -10 },
  });
  return p;
}

test('分章后允许预留空章，变量上下界、三种模式与旧稿均通过且不改原对象', () => {
  const p = expanded();
  const before = structuredClone(p);
  assert.deepEqual(check(p), []);
  assert.deepEqual(p, before);
  for (const mode of ['free', 'fixed', 'guided']) {
    p.nodes[0].mode = mode;
    p.nodes[0].facts = '字'.repeat(1500);
    assert.deepEqual(check(p), []);
  }
  p.nodes[0].branches[1].gate.min = 0;
  p.nodes[0].branches[1].effect.delta = 10;
  p.variables[0].initial = 10;
  assert.deepEqual(check(p), []);
  assert.deepEqual(check({ ...make(), variables: [] }), []);
  assert.deepEqual(check(make()), []);
});
function withGestures(count = 1) {
  const p = expanded();
  const ids = Array.from({ length: count }, (_, i) => 'nod_' + i);
  p.actions.push(...ids.map((id) => ({ ...action, id, label: '点头', to: '站' })));
  p.nodes[0].gestures = ids;
  return p;
}

test('动作用途可选，通用表演和预览动作即使没有被引用也必须回到原姿态', () => {
  const p = make();
  p.actions[0].use = 'plot';
  assert.deepEqual(check(p), []);
  for (const use of ['gesture', 'preview']) {
    bad({ ...p, actions: [...p.actions, { ...action, id: 'unused', use }] }, /起止姿态/);
    assert.deepEqual(check({ ...p, actions: [...p.actions, { ...action, id: 'unused', use, to: '站' }] }), []);
  }
  for (const use of ['Plot', 'other', '', null, 0, [], {}, undefined])
    bad({ ...p, actions: [{ ...action, use }] }, /动作用途/);
});

test('只允许作者把非剧情的同姿态动作加入即兴列表，空数组明确关闭动作', () => {
  const p = withGestures(2);
  p.actions[1].use = 'gesture';
  p.actions[2].use = 'preview';
  assert.deepEqual(check(p), []);
  p.actions[2].use = 'plot';
  bad(p, /剧情动作.*不能用作即兴动作/);
  p.nodes[0].gestures = [];
  assert.deepEqual(check(p), []);
  assert.deepEqual(p.nodes[0].gestures, []);
});

test('旧稿和空即兴动作列表不受影响，自由对话最多允许 12 个不同动作', () => {
  const old = make();
  assert.deepEqual(check(old), []);
  for (const n of old.nodes) n.gestures = [];
  assert.deepEqual(check(old), []);
  const p = withGestures(12);
  const before = structuredClone(p);
  assert.deepEqual(check(p), []);
  assert.deepEqual(p, before);
  bad(withGestures(13), /即兴动作数量不能超过 12/);
});

test('即兴动作必须是无重复的有效动作编号数组，且每个动作均须存在', () => {
  const p = withGestures();
  const n = p.nodes[0];
  for (const value of [null, 'nod_0', {}, undefined]) {
    n.gestures = value;
    bad(p, /即兴动作列表必须是数组/);
  }
  for (const id of ['', ' ', 42, null, {}, ['nod_0'], '点头', 'a'.repeat(301)]) {
    n.gestures = ['nod_0', id];
    bad(p, /即兴动作编号/);
  }
  n.gestures = ['nod_0', 'nod_0'];
  bad(p, /即兴动作编号重复/);
  n.gestures = ['nod_0', 'missing'];
  bad(p, /即兴动作不存在/);
});

test('有即兴动作的场景必须明确指定对话模式且不是结局，动作两端都需匹配当前姿态', () => {
  const p = withGestures(2);
  const [start, end] = p.nodes;
  delete start.mode;
  bad(p, /自由对话/);
  start.mode = 'fixed';
  assert.deepEqual(check(p), []);
  start.mode = 'guided';
  assert.deepEqual(check(p), []);
  start.mode = 'free';
  p.actions.push({ ...action, id: 'sit_nod', from: end.pose, to: end.pose });
  Object.assign(end, { mode: 'free', gestures: ['sit_nod'] });
  bad(p, /非结局/);
  delete end.gestures;
  for (const key of ['from', 'to']) {
    p.actions[2][key] = '坐';
    bad(p, /即兴动作.*起止姿态/);
    p.actions[2][key] = start.pose;
  }
  assert.deepEqual(check(p), []);
});

test('章节和变量的引用完整，拒绝重号、超量和错误类型', () => {
  const p = expanded();
  for (const [key, n] of [
    ['chapters', 100],
    ['variables', 20],
  ]) {
    const list = Array.from({ length: n }, (_, i) => ({ ...p[key][0], id: i ? 'x' + i : p[key][0].id }));
    assert.deepEqual(check({ ...p, [key]: list }), []);
    bad({ ...p, [key]: [...list, list[0]] }, /超过/);
    bad({ ...p, [key]: [list[0], list[0]] }, /重复/);
    bad({ ...p, [key]: null }, /数组/);
  }
  bad({ ...p, chapters: [] }, /章节/);
  bad({ ...make(), chapters: p.chapters }, /未指定章节/);
  bad({ ...p, variables: [] }, /变量不存在/);
  for (const [key, value, pattern] of [
    ['mode', 'talk', /模式/],
    ['pulse', 'missing', /即兴变量不存在/],
    ['chapterId', 'missing', /章节编号不存在/],
    ['goal', false, /目标/],
    ['facts', '字'.repeat(1501), /1500/],
  ]) {
    const q = expanded();
    q.nodes[0][key] = value;
    bad(q, pattern);
  }
  delete p.chapters;
  bad(p, /章节编号不存在/);
});
test('所有分支都有门槛时阻止保存，条件或变化的变量和值必须完整', () => {
  const p = expanded();
  const [plain, locked] = p.nodes[0].branches;
  plain.gate = { key: 'trust', min: 0 };
  bad(p, /无条件分支/);
  delete plain.gate;
  for (const [obj, field, pattern] of [
    [p.variables[0], 'initial', /初值/],
    [locked.gate, 'min', /下限/],
    [locked.effect, 'delta', /变化量/],
  ]) {
    const saved = obj[field];
    for (const invalid of [11, field === 'delta' ? -11 : -1, 0.1, null, '1', undefined]) {
      obj[field] = invalid;
      bad(p, pattern);
    }
    obj[field] = saved;
  }
  for (const key of ['gate', 'effect']) {
    const saved = locked[key];
    locked[key] = { ...saved, key: 'unknown' };
    bad(p, /变量不存在/);
    locked[key] = null;
    bad(p, /对象/);
    locked[key] = { ...saved, other: 1 };
    bad(p, /未定义的字段/);
    locked[key] = saved;
  }
  assert.deepEqual(check(p), []);
});
