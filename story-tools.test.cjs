'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const check = require('./schema.js');
const runtime = require('./story-runtime.js');
let serial = 0;
const tools = vm.runInNewContext(
  fs.readFileSync(require.resolve('./story-tools.js'), 'utf8') + '\nStoryTools',
  {
    uid: () => 'id_' + ++serial,
    copy: structuredClone,
    openingStory: { words: (text) => text },
    setSeason(p) {
      if (p.chapters?.length) return;
      p.chapters = [{ id: 'ch1', title: '第一章', goal: '' }];
      for (const n of p.nodes) n.chapterId = 'ch1';
    },
  },
);
const start = {
  version: 1,
  title: '来信',
  actor: '晴',
  actorId: 'avatar',
  setup: '来信',
  actions: [],
  nodes: [{ id: 'start', name: '开场', line: '找你。', pose: '站立', ending: true, branches: [] }],
};
function scene(from, name) {
  return {
    from,
    nextName: name,
    nextLine: name + '的台词',
    line: '去' + name + '。',
    example: '去' + name,
    title: name,
    route: '回忆',
  };
}
test('只有一个起点的工程可扩展为跨章路线，沿用姿态并保护原始稿', () => {
  const first = tools.extend(start, scene('start', '海湾'), true);
  assert.equal(first.p.chapters.length, 2);
  assert.equal(first.from.ending, false);
  assert.equal(first.scene.pose, '站立');
  assert.equal(first.scene.chapterId, first.p.chapters[1].id);
  assert.equal(first.scene.route, '回忆');
  assert.equal(first.from.branches[0].to, first.scene.id);
  assert.equal(first.scene.ending, true);
  assert.equal(start.nodes.length, 1);
  assert.equal(start.nodes[0].ending, true);
  assert.deepEqual(check(first.p), []);
  const second = tools.extend(
    first.p,
    { ...scene(first.scene.id, '水塔'), chapterId: first.scene.chapterId },
    false,
  );
  assert.equal(second.scene.chapterId, first.scene.chapterId);
  assert.deepEqual(check(second.p), []);
});
test('前置经历与变量门槛共同约束跨章选项。演出后修改状态，清空规则保留路线和变量', () => {
  const a = tools.extend(start, scene('start', '海湾'), true);
  const b = tools.extend(a.p, scene(a.scene.id, '避雨'), true);
  const c = tools.extend(
    b.p,
    {
      ...scene(a.scene.id, '乘船'),
      requires: 'start',
      gateKey: '+new',
      min: '4',
      effectKey: '+new',
      delta: '-2',
      stateName: '信任',
      stateInitial: '3',
    },
    true,
  );
  const route = c.from.branches[1],
    key = c.p.variables[0].id;
  assert.deepEqual(check(c.p), []);
  assert.equal(c.p.variables.length, 1);
  assert.equal(route.effect.key, key);
  assert.equal(route.gate.key, key);
  assert.equal(runtime.allowed(route, { [key]: 3 }, new Set(['start'])), false);
  assert.equal(runtime.allowed(route, { [key]: 4 }, new Set()), false);
  assert.equal(runtime.allowed(route, { [key]: 4 }, new Set(['start'])), true);
  assert.equal(runtime.next({ [key]: 4 }, route.effect)[key], 2);
  const reset = tools.revise(c.p, c.from.id, 1, {});
  assert.deepEqual(check(reset), []);
  const updated = reset.nodes[1].branches[1];
  assert.equal(runtime.allowed(updated, {}, new Set()), true);
  assert.equal(updated.effect, undefined);
  assert.equal(updated.to, c.scene.id);
  assert.equal(reset.variables.length, 1);
  assert.ok(route.effect);
  assert.deepEqual([...tools.ancestors(reset, c.scene.id)], [c.from.id, 'start']);
});
test('拒绝锁死最后一条路线、越界数值和重名选项，失败时不向原稿写入新状态', () => {
  const first = tools.extend(start, scene('start', '海湾'), true);
  const rule = { gateKey: '+new', stateName: '信任', stateInitial: '3', min: '4' };
  assert.throws(() => tools.revise(first.p, 'start', 0, rule), /保留/);
  assert.throws(() => tools.extend(first.p, { ...scene('start', '码头'), ...rule, min: '12' }, true), /整数/);
  assert.throws(() => tools.extend(first.p, scene('start', '海湾'), true), /选项已经存在/);
  assert.equal(first.p.variables, undefined);
  assert.deepEqual(check(first.p), []);
});
test('连接已有情节时复用节点，附加条件，不新建重复章节或场景', () => {
  const first = tools.extend(start, scene('start', '门口'), true);
  const left = tools.extend(first.p, scene(first.scene.id, '海鸥'), true);
  const right = tools.extend(left.p, scene(first.scene.id, '守塔人'), false);
  const joined = tools.extend(
    right.p,
    { from: right.scene.id, to: left.scene.id, line: '来吧。', example: '上楼' },
    false,
  );
  const gate = tools.extend(
    joined.p,
    {
      from: first.scene.id,
      to: left.scene.id,
      line: '还是上去吧。',
      example: '追上守塔人',
      gateKey: '+new',
      stateName: '信任',
      stateInitial: '0',
      min: '3',
    },
    false,
  );
  assert.equal(gate.p.nodes.length, right.p.nodes.length);
  assert.equal(gate.p.chapters.length, right.p.chapters.length);
  assert.equal(joined.from.branches[0].to, left.scene.id);
  assert.equal(gate.from.branches.at(-1).gate.min, 3);
  assert.deepEqual(check(gate.p), []);
});
test('插入对话、第二条去向自动生成独立选择，保留旧台词和路线', () => {
  const a = tools.wire(start, { from: 'start', kind: 'end', nextLine: '天亮了。' });
  const b = tools.wire(a.p, { from: 'start', kind: 'dialogue', nextLine: '再等等。' });
  assert.equal(b.from.branches.length, 1);
  assert.equal(b.scene.branches[0].to, a.scene.id);
  const fork = tools.wire(b.p, { from: 'start', to: a.scene.id });
  const q = fork.p.nodes.find((n) => n.kind === 'choice');
  assert.equal(q.kind, 'choice');
  assert.equal(fork.from.branches[0].to, q.id);
  assert.deepEqual(
    Array.from(q.branches, (b) => b.to),
    [b.scene.id, a.scene.id],
  );
  assert.deepEqual(check(fork.p), []);
  assert.throws(() => tools.wire(fork.p, { from: q.id, to: a.scene.id }), /已经连接/);
  fork.from.branches.push(q.branches[0]);
  assert.match(check(fork.p).join(), /一个后续/);
});
test('在同一选项后插入对白，保留原回应、条件、状态和目标', () => {
  const v = tools.extend(start, scene('start', '海岸'), false);
  const prev = v.from.branches[0];
  v.p.variables = [{ id: 'trust', name: '信任', initial: 3 }];
  prev.effect = { key: 'trust', delta: 1 };
  const result = tools.wire(v.p, {
    from: 'start',
    after: prev.id,
    kind: 'dialogue',
    nextLine: '听到海浪声了吗？',
  });
  assert.deepEqual({ ...result.from.branches[0] }, { ...prev, to: result.scene.id });
  assert.equal(result.scene.branches[0].to, v.scene.id);
  assert.deepEqual(check(result.p), []);
});
test('直接跳转的选项和自动台词历史可交给即兴模型，不需要虚构回应和玩家输入', () => {
  const data = require('./runtime-ai').validate({
    actor: '林岚',
    chapter: '敲墙',
    mode: 'free',
    context: '敲回去吗？',
    input: '能不能先录音？',
    goal: '',
    facts: '',
    pulse: '',
    options: [{ id: 'a', name: '敲两下', example: '敲两下', line: '', emotion: '自然', action: '' }],
    history: [{ chapter: '敲墙', input: '', line: '有声音。' }],
    values: [],
  });
  assert.equal(data.options[0].line, '');
});
test('空白章节无需设置属性即可添加视频、台词、选择、AI 对话和明确结局', () => {
  const empty = { ...start, chapters: [{ id: 'ch1', title: '第一章', goal: '' }], nodes: [] };
  const videoId = 'vid_' + 'a'.repeat(64);
  const movie = tools.wire(empty, { kind: 'video', chapterId: 'ch1', videoId, videoName: '海岸.webm' });
  assert.equal(movie.scene.id, movie.from.id);
  assert.equal(movie.scene.videoId, videoId);
  assert.equal(movie.scene.name, '海岸');
  assert.equal(movie.scene.chapterId, 'ch1');
  assert.equal(empty.nodes.length, 0);
  const dialogue = tools.wire(movie.p, { from: movie.scene.id, kind: 'dialogue', nextLine: '听见了吗？' });
  const ask = tools.wire(dialogue.p, { from: dialogue.scene.id, kind: 'choice', nextLine: '往哪边走？' });
  const ai = tools.wire(ask.p, {
    from: ask.scene.id,
    kind: 'ai',
    nextLine: '还有别的办法吗？',
    example: '留下',
  });
  const end = tools.wire(ai.p, { from: ai.scene.id, kind: 'end', nextLine: '天亮了。' });
  assert.equal(ask.scene.mode, 'fixed');
  assert.equal(ai.scene.mode, 'free');
  assert.equal(end.scene.kind, 'ending');
  assert.equal(ai.from.branches[0].example, '留下');
  assert.equal(ai.from.branches[0].direct, true);
  assert.equal(end.p.nodes[0].branches[0].to, dialogue.scene.id);
  assert.deepEqual(check(end.p), []);
  assert.throws(() => tools.wire(empty, { kind: 'video' }), /视频/);
});
test('变量节点支持赋值与增减。条件节点支持经历和变量组合，保留默认出口', () => {
  const first = tools.wire(start, {
    from: 'start',
    kind: 'variable',
    varKey: '+new',
    stateName: '信任',
    stateInitial: '1',
    operation: 'value',
    amount: '5',
  });
  const key = first.p.variables[0].id;
  assert.deepEqual({ ...first.scene.setVariable }, { key, value: 5 });
  const second = tools.wire(first.p, {
    from: first.scene.id,
    kind: 'variable',
    varKey: key,
    operation: 'delta',
    amount: '-1',
  });
  assert.deepEqual({ ...second.scene.setVariable }, { key, delta: -1 });
  const automatic = structuredClone(second.from);
  tools.setBranchLine(automatic, '信任 设为 6');
  assert.equal(automatic.name, '信任 设为 6');
  assert.equal(automatic.branches[0].line, automatic.line);
  automatic.name = '记住承诺';
  tools.setBranchLine(automatic, '信任 设为 8');
  assert.equal(automatic.name, '记住承诺');
  const gate = tools.wire(second.p, { from: second.scene.id, kind: 'condition' });
  const from = gate.scene.id;
  const a = tools.wire(gate.p, { from, kind: 'end', nextLine: '回家。' });
  const b = tools.wire(a.p, { from, kind: 'end', nextLine: '穿过树林。' });
  const c = tools.wire(b.p, { from, kind: 'end', nextLine: '一起走。' });
  const passed = tools.revise(c.p, from, 1, { gateKey: key, min: '3', requires: 'start' });
  const done = tools.revise(passed, from, 2, { gateKey: key, min: '6' });
  const routes = done.nodes.find((n) => n.id === from).branches;
  assert.equal(routes.length, 3);
  assert.equal(routes[0].to, a.scene.id);
  assert.equal(routes[1].requires, 'start');
  assert.equal(routes[1].gate.min, 3);
  assert.equal(routes[2].gate.min, 6);
  assert.throws(() => tools.revise(done, from, 0, { gateKey: key, min: '1' }), /保留/);
  assert.deepEqual(check(done), []);
  assert.throws(
    () =>
      tools.wire(first.p, {
        from: first.scene.id,
        kind: 'variable',
        varKey: key,
        operation: 'value',
        amount: '-1',
      }),
    /整数/,
  );
  assert.throws(
    () =>
      tools.wire(first.p, {
        from: first.scene.id,
        kind: 'variable',
        varKey: key,
        operation: 'delta',
        amount: '11',
      }),
    /整数/,
  );
});
test('独立添加节点保留原章节的连线，明确结局接出后恢复为自动对话', () => {
  const a = tools.wire(start, { from: 'start', kind: 'end', nextLine: '合上日记。' });
  const b = tools.wire(a.p, { from: '', kind: 'dialogue', nextLine: '门开了。' });
  assert.equal(b.p.nodes[1].kind, 'ending');
  assert.equal(b.p.nodes[1].branches.length, 0);
  const c = tools.wire(b.p, { from: a.scene.id, to: b.scene.id });
  assert.equal(c.from.kind, 'dialogue');
  assert.equal(c.from.branches[0].line, a.scene.line);
  assert.equal(c.from.branches[0].to, b.scene.id);
  assert.deepEqual(check(c.p), []);
});

test('条件表单完整往返混合规则，保留阈值、经历和多项后果，清空时保留去向', () => {
  const a = tools.extend(start, scene('start', '海湾'), true);
  const b = tools.extend(a.p, scene(a.scene.id, '避雨'), true);
  const c = tools.extend(b.p, scene(a.scene.id, '登船'), true);
  const id = a.scene.id;
  c.p.variables = [
    { id: 'trust', name: '信任', initial: 5 },
    { id: 'safe', name: '安全', initial: 3 },
  ];
  const before = c.p.nodes[1].branches[1];
  const rules = {
    requires: 'start',
    unless: b.scene.id,
    ruleRows: {
      gates: [
        { key: 'trust', min: 4, max: 6 },
        { key: 'safe', min: 2 },
      ],
      effects: [
        { key: 'safe', delta: -2 },
        { key: 'trust', delta: 1 },
      ],
    },
  };
  const changed = tools.revise(c.p, id, 1, rules);
  assert.equal(tools.changed(before), false);
  const branch = changed.nodes[1].branches[1];
  assert.deepEqual({ ...branch.gate }, { key: 'trust', min: 4, max: 6 });
  assert.equal(branch.gates[0].key, 'safe');
  assert.equal(runtime.allowed(branch, { trust: 5, safe: 3 }, new Set(['start'])), true);
  assert.equal(runtime.allowed(branch, { trust: 7, safe: 3 }, new Set(['start'])), false);
  assert.equal(runtime.allowed(branch, { trust: 5, safe: 0 }, new Set(['start'])), false);
  assert.equal(runtime.allowed(branch, { trust: 5, safe: 3 }, new Set(['start', b.scene.id])), false);
  assert.deepEqual(runtime.next({ trust: 5, safe: 3 }, [branch.effect, ...branch.effects]), {
    trust: 6,
    safe: 1,
  });
  const updated = tools.revise(changed, id, 1, rules).nodes[1].branches[1];
  assert.deepEqual(structuredClone(updated), structuredClone(branch));
  const cleared = tools.revise(changed, id, 1, { ruleRows: { gates: [], effects: [] } }).nodes[1].branches[1];
  assert.deepEqual(cleared, structuredClone(before));
  assert.equal(tools.changed(branch), true);
});
test('数组形式的门槛与后果保持原结构，矛盾设置不改写草稿', () => {
  const a = tools.extend(start, scene('start', '海湾'), true);
  const b = tools.extend(a.p, scene('start', '登船'), true);
  b.p.variables = [{ id: 'time', name: '时间', initial: 1 }];
  const ruleRows = { gates: [{ key: 'time', min: 0, max: 8 }], effects: [{ key: 'time', delta: 1 }] };
  Object.assign(b.from.branches[1], ruleRows);
  const original = structuredClone(b.p);
  const edit = (changes) => tools.revise(b.p, 'start', 1, { ruleRows, ...changes });
  assert.deepEqual(structuredClone(edit({})), original);
  assert.throws(() => edit({ requires: a.scene.id, unless: a.scene.id }), /不能同时/);
  assert.throws(
    () => edit({ ruleRows: { gates: [{ key: 'time', min: 9, max: 8 }], effects: [] } }),
    /上限不能小于下限/,
  );
  assert.throws(() => edit({ ruleRows: { gates: [{ key: 'absent', min: 1 }], effects: [] } }), /变量已变化/);
  assert.throws(() => tools.revise(b.p, 'start', 0, { ruleRows }), /没有条件的出口/);
  assert.deepEqual(structuredClone(b.p), original);
});

test('从连线、编辑器和拖动端口更改去向时，条件与后果不变，姿态变化复用过渡', () => {
  const p = structuredClone(start),
    from = p.nodes[0];
  const effect = { key: 'trust', delta: 1 };
  const b = {
    id: 'b',
    to: 'sit',
    actionId: 'sit-down',
    example: '坐一会儿',
    effect,
    gates: [{ key: 'trust', max: 9 }],
  };
  Object.assign(from, { kind: 'choice', ending: false, branches: [b] });
  p.nodes.push(
    { id: 'sit', pose: '坐着' },
    { id: 'sit_b', pose: '坐着' },
    { id: 'stand', pose: '站立' },
    { id: 'walk', pose: '走路' },
  );
  p.actions.push(
    { id: 'sit-down', from: '站立', to: '坐着' },
    { id: 'start-walk', from: '站立', to: '走路' },
  );
  const edit = tools.quickEdit(p, 'start', 0, { to: 'walk', actionId: b.actionId }).from.branches[0];
  assert.deepEqual(edit, { ...b, to: 'walk', actionId: 'start-walk' });
  const drag = tools.wire(p, { from: 'start', branchIndex: 0, to: 'stand' }).from.branches[0];
  assert.deepEqual(drag, { ...b, to: 'stand', actionId: '' });
  assert.equal(b.to, 'sit');
  tools.retarget(p, from, b, 'sit_b');
  assert.equal(b.actionId, 'sit-down');
  assert.throws(() => tools.retarget(p, from, b, from.id), /另一个节点/);
  assert.equal(b.to, 'sit_b');
  assert.equal(p.actions.length, 2);
});
