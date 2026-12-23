'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { requestBody, decode } = require('./model.js');
const check = require('./schema.js');
const actions = require('./story.json').actions;
const input = {
  text: '窗外站着一个人。她收起信封。',
  title: '雨天',
  actor: '许知',
  actorId: 'lead',
  actions,
};
const story = {
  title: '窗外',
  setup: '台风天',
  actor: '主角',
  nodes: [
    {
      id: 's1',
      name: '门铃',
      line: '窗外站着一个人。',
      ending: false,
      source: '窗外站着一个人。',
      branches: [
        {
          name: '收起',
          example: '请收好',
          keywords: ['收好', '收起'],
          line: '好。',
          emotion: '平静',
          actionId: 'seal_tape',
          to: 's2',
        },
      ],
    },
    { id: 's2', name: '等待', line: '她收起信封。', ending: true, source: '虚构原文', branches: [] },
  ],
};
const response = (o = story) => ({ choices: [{ message: { content: JSON.stringify(o) } }] });
test('上传内容、动作白名单和编排要求分开，用户标题优先，虚构原文标注复核', () => {
  const call = requestBody({ ...input, instruction: '保留结局' }, 'local');
  assert.equal(call.model, 'local');
  const payload = JSON.parse(call.messages[1].content);
  assert.equal(payload.script, input.text);
  assert.equal(payload.instruction, '保留结局');
  assert.equal(payload.actions.length, 3);
  const out = decode(response(), input);
  assert.deepEqual(check(out.project), []);
  assert.equal(out.project.title, input.title);
  assert.equal(out.project.nodes[0].branches[0].keywords, '收好，收起');
  assert.equal(out.sources.s1, '窗外站着一个人。');
  assert.ok(!out.sources.s2);
  assert.match(out.warnings.join(' '), /原文/);
});
test('模型编排拒绝编造的动作、孤立节点和无出口循环', () => {
  let sample = structuredClone(story);
  sample.nodes[0].branches[0].actionId = 'x';
  assert.throws(() => decode(response(sample), input), /动作不存在/);
  sample = structuredClone(story);
  sample.nodes[0].branches[0].to = 's1';
  assert.throws(() => decode(response(sample), input), /结局|不可达/);
  sample = structuredClone(story);
  sample.nodes[0].branches[0].to = 's3';
  assert.throws(() => decode(response(sample), input), /目标节点不存在/);
});
test('截断回复、空消息和畸形 JSON 不会生成半成品', () => {
  assert.throws(() => decode({ choices: [{ finish_reason: 'length' }] }, input), /截断/);
  assert.throws(() => decode({}, input), /未返回/);
  assert.throws(() => decode({ choices: [{ message: { content: '<h1>' } }] }, input), /JSON/);
});

function withChapters() {
  const p = structuredClone(story);
  p.chapters = [
    { id: 'one', title: '雨天', goal: '留下口信' },
    { id: 'two', title: '停雨' },
  ];
  p.variables = [{ id: 'trust', name: '信任', initial: 3 }];
  const [first, end] = p.nodes;
  Object.assign(first, {
    chapterId: 'one',
    mode: 'free',
    goal: '征求同意',
    facts: '信封尚未拆开。',
    pulse: 'trust',
  });
  end.chapterId = 'two';
  first.branches.push({
    ...first.branches[0],
    name: '交还',
    gate: { key: 'trust', min: 4 },
    effect: { key: 'trust', delta: -1 },
  });
  return p;
}
test('模型请求包含可选章节与开放对白指引，解码保留条件和变化', () => {
  const system = requestBody(input, 'example').messages[0].content;
  for (const key of [
    'chapters',
    'chapterId',
    'variables',
    'fixed',
    'guided',
    'free',
    'goal',
    'facts',
    'pulse',
    'gate',
    'effect',
  ])
    assert.ok(system.includes(key));
  const p = withChapters();
  const out = decode(response({ project: p }), input);
  const { project } = out;
  assert.deepEqual(check(project), []);
  assert.equal(project.chapters[1].goal, '');
  assert.deepEqual(project.variables, p.variables);
  for (const key of ['mode', 'goal', 'facts', 'pulse', 'chapterId'])
    assert.equal(project.nodes[0][key], p.nodes[0][key]);
  for (const key of ['gate', 'effect'])
    assert.deepEqual(project.nodes[0].branches[1][key], p.nodes[0].branches[1][key]);
  const old = decode(response(), input).project;
  assert.equal('chapters' in old, false);
  assert.equal('variables' in old, false);
  assert.equal(old.nodes[0].mode, 'free');
  assert.equal('mode' in old.nodes[1], false);
});

test('扩写多支线仅显式开启，普通编排也讲明如何保留支线、到访和可选出口', () => {
  for (const expandRoutes of [undefined, false, 'true', true]) {
    const { messages } = requestBody({ ...input, expandRoutes }, 'writer');
    const system = messages[0].content, data = JSON.parse(messages[1].content);
    assert.match(system, /route/);
    assert.match(system, /requires/);
    assert.equal(system.includes('扩写多支线已启用'), expandRoutes === true);
    assert.equal(data.expandRoutes === true, expandRoutes === true);
    if (expandRoutes === true) {
      for (const term of ['同一章', '小情节', '回响', '保留原结构']) assert.ok(system.includes(term));
    }
  }
});
test('编排保留原稿支线和到访，条件可叠加，模型不得漏填、改绑或移动条件', () => {
  const p = withChapters();
  const [bell, end] = p.nodes;
  const mid = structuredClone(bell);
  Object.assign(mid, { chapterId: 'two', id: 'mid', name: '站台' });
  mid.branches[1].requires = bell.id;
  bell.route = '录音线';
  bell.branches = [{ ...bell.branches[0], to: mid.id }];
  p.nodes.splice(1, 0, mid);
  const text = ['第一章 雨天', '第一场 门铃', '支线：录音线', '第二章 停雨', '第一场 站台',
    '选择：收起 → 等待', '选择：交还 → 等待', '到访：第一章·门铃', '结局 等待'].join('\n');
  for (const expandRoutes of [false, true]) {
    const { project } = decode(response(p), { ...input, text, expandRoutes });
    assert.equal(project.nodes[0].route, '录音线');
    const b = project.nodes[1].branches[1];
    assert.equal(b.requires, bell.id);
    assert.deepEqual(b.gate, mid.branches[1].gate);
    assert.deepEqual(b.effect, mid.branches[1].effect);
  }
  for (const bad of [null, 'unknown', end.id, mid.id]) {
    const changed = structuredClone(p);
    changed.nodes[1].branches[1].requires = bad;
    assert.throws(() => decode(response(changed), { ...input, text }), /前置场景/);
  }
  const omitted = structuredClone(p);
  delete omitted.nodes[1].branches[1].requires;
  assert.throws(() => decode(response(omitted), { ...input, text }), /未保留.*到访/);
  omitted.nodes[1].branches[1].requires = bell.id;
  delete omitted.nodes[0].route;
  assert.throws(() => decode(response(omitted), { ...input, text }), /未保留.*支线/);
  const moved = structuredClone(p);
  moved.nodes[1].branches[1].name = '另一件事';
  assert.throws(() => decode(response(moved), { ...input, text }), /未保留.*到访/);
});

function byWindow() {
  const standing = { ...actions[0], from: '窗边', to: '窗边', shot: 'face' };
  const library = [
    { ...standing, id: 'walk', label: '走到门口', to: '门口', use: 'plot' },
    { ...standing, id: 'nod', label: '点头', use: 'gesture' },
    { ...standing, id: 'demo_only', label: '不发送的示例动作', use: 'preview' },
    { ...standing, id: 'curtain', label: '拉开窗帘' },
  ];
  const p = structuredClone(story);
  const [start, end] = p.nodes;
  start.pose = '窗边';
  end.pose = '门口';
  start.branches[0].actionId = 'walk';
  return { p, options: { ...input, actions: library } };
}

test('动作库提供姿态与用途，编排模型看不到预览动作，导入工程保留作者完整动作库', () => {
  const { p, options } = byWindow();
  const before = structuredClone(options);
  const messages = requestBody(options, 'writer').messages;
  const sent = JSON.parse(messages[1].content);
  assert.doesNotMatch(messages[1].content, /demo_only|不发送的示例动作/);
  assert.deepEqual(sent.actions, [
    { id: 'walk', label: '走到门口', from: '窗边', to: '门口', use: 'plot' },
    { id: 'nod', label: '点头', from: '窗边', to: '窗边', use: 'gesture' },
    { id: 'curtain', label: '拉开窗帘', from: '窗边', to: '窗边', use: 'plot' },
  ]);
  assert.match(messages[0].content, /多轮/);
  assert.match(messages[0].content, /pose/);
  p.actions = [];
  const { project } = decode(response(p), options);
  assert.deepEqual(project.actions, before.actions);
  assert.deepEqual(
    project.nodes.map((n) => n.pose),
    ['窗边', '门口'],
  );
  assert.equal(project.nodes[0].branches[0].actionId, 'walk');
  assert.deepEqual(options, before);
  assert.deepEqual(check(project), []);
  const legacy = decode(response(), input).project;
  assert.deepEqual(
    legacy.nodes.map((n) => n.pose),
    ['桌前', '桌前'],
  );
  assert.equal(legacy.nodes[0].branches[0].actionId, 'seal_tape');
});

test('原稿普通场景可多轮对话，尊重明确模式，结局保持固定，模型不能关闭或指定即兴动作', () => {
  for (const mode of [undefined, 'free', 'fixed', 'guided']) {
    const p = structuredClone(story);
    if (mode) p.nodes[0].mode = mode;
    p.nodes[0].gestures = mode ? ['made_up'] : [];
    p.nodes[1].mode = 'free';
    const [start, end] = decode(response(p), input).project.nodes;
    assert.equal(start.mode, mode || 'free');
    assert.equal('gestures' in start, false);
    assert.equal(end.ending, true);
    assert.equal('mode' in end, false);
  }
});

test('禁止模型编造动作或用通用、预览动作替代分支动作，核对每个入口的起止姿态', () => {
  const { p, options } = byWindow();
  const [start, end] = p.nodes;
  const b = start.branches[0];
  for (const field of ['from', 'to']) {
    const changed = structuredClone(options);
    changed.actions[0][field] = '客厅';
    assert.throws(() => decode(response(p), changed), /姿态/);
  }
  start.branches.push({ ...b, actionId: '' });
  assert.throws(() => decode(response(p), options), /姿态/);
  start.branches.pop();
  end.pose = '窗边';
  for (const id of ['demo_only', 'nod']) {
    b.actionId = id;
    assert.throws(() => decode(response(p), options), /剧情动作/);
  }
  b.actionId = 'curtain';
  assert.equal(decode(response(p), options).project.nodes[0].branches[0].actionId, 'curtain');
  p.actions = [{ ...options.actions[3], id: 'made_up' }];
  for (const id of ['made_up', 4, false, null, ['curtain']]) {
    b.actionId = id;
    assert.throws(() => decode(response(p), options), /动作/);
  }
});

test('可根据已核实的原稿动作行补齐匹配，不猜测有歧义、跨姿态或无原文支持的动作', () => {
  const { p, options } = byWindow();
  const [start, end] = p.nodes;
  const b = start.branches[0];
  delete b.actionId;
  const fromText = (cue, actor = '许知') => {
    options.text = start.source = actor + '：好。\n动作：' + cue;
    return decode(response(p), options).project.nodes[0].branches[0].actionId;
  };
  assert.equal(fromText('走到门口'), 'walk');
  assert.equal(fromText('walk'), 'walk');
  assert.throws(() => fromText('拉开窗帘'), /姿态/);
  end.pose = '窗边';
  assert.equal(fromText('拉开窗帘', '玩家'), '');
  assert.equal(fromText('拉开窗帘'), 'curtain');
  options.text = '没有动作。';
  assert.equal(decode(response(p), options).project.nodes[0].branches[0].actionId, '');
  assert.equal(fromText('点头'), '');
  assert.equal(fromText('demo_only'), '');
  options.actions.push({ ...options.actions[3], id: 'ambiguous' });
  assert.equal(fromText('拉开窗帘'), '');
  b.actionId = 'fake';
  assert.throws(() => fromText('curtain'), /动作不存在/);
});
test('模型只返回一章时可明确归属，缺失结局空数组可补全', () => {
  const p = withChapters();
  p.chapters.pop();
  delete p.nodes[1].chapterId;
  delete p.nodes[1].branches;
  const { project, warnings } = decode(response(p), input);
  assert.equal(project.nodes[1].chapterId, 'one');
  assert.deepEqual(project.nodes[1].branches, []);
  assert.match(warnings.join(' '), /唯一的章节/);
});
test('章节冲突、缺失条件、错误数值和悬空编号不降级为任意可选分支', () => {
  for (const corrupt of [
    (p) => {
      delete p.nodes[0].chapterId;
    },
    (p) => {
      p.nodes[0].branches[1].gate = null;
    },
    (p) => {
      delete p.nodes[0].branches[1].gate.min;
    },
    (p) => {
      p.nodes[0].branches[1].effect.delta = '2';
    },
    (p) => {
      p.nodes[0].branches.shift();
    },
    (p) => {
      p.nodes[0].mode = 'creative';
    },
    (p) => {
      p.variables[0].initial = 11;
    },
    (p) => {
      p.variables = [];
    },
    (p) => {
      p.chapters = [null];
    },
    (p) => {
      p.chapters = 'no';
    },
  ]) {
    const p = withChapters();
    corrupt(p);
    assert.throws(() => decode(response(p), input), /校验|章节/);
  }
});
