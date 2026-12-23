'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { build, filter, routeReport } = require('./story-graph.js');

const branch = (name, to, options = {}) => ({
  name,
  to,
  example: '继续。',
  keywords: '继续',
  line: '好。',
  emotion: '平静',
  actionId: '',
  ...options,
});
function scene(id, name, choices = [], options = {}) {
  return {
    id,
    name,
    line: '雨停了。',
    pose: '桌前',
    ending: !choices.length,
    branches: choices.map((b, k) => ({ id: 'option_' + k, ...b })),
    ...options,
  };
}
const story = (nodes) => ({
  version: 1,
  title: '等船',
  actor: '渡工',
  actorId: 'host',
  setup: '渡口',
  nodes,
  actions: [],
});
function six() {
  const p = story([
    scene(
      'entry',
      '渡口',
      [
        branch('马上登船', 'boat'),
        branch('换张票', 'ticket', {
          example: '哪儿还能补票？',
          line: '售票窗还开着。',
          keywords: '补票，换票',
        }),
        branch('搭个便船', 'boat'),
      ],
      { chapterId: 'c1' },
    ),
    scene('ticket', '排队', [branch('付钱', 'join')], { chapterId: 'c3', line: '请排到左边。' }),
    scene('boat', '靠岸', [branch('下船', 'join')], { chapterId: 'c2' }),
    scene('join', '碰头', [branch('再聊一会', 'join'), branch('出发', 'bridge')], { chapterId: 'c3' }),
    scene('bridge', '桥面', [branch('过桥', 'mail')], {
      chapterId: 'c4',
      goal: '查潮汐',
      facts: '风从东南来。',
    }),
    scene('mail', '寄信', [branch('回去', 'home')], { chapterId: 'c5' }),
    scene('home', '到家', [], { chapterId: 'c6' }),
  ]);
  p.chapters = ['清晨', '水上', '旧码头', '两岸', '明信片', '灯火'].map((title, i) => ({
    id: 'c' + (i + 1),
    title,
    goal: i ? '' : '决定何时上船',
  }));
  return p;
}
function trail(step) {
  const names = [];
  for (; step?.prev; step = step.prev) names.push(step.name);
  return names.reverse();
}

test('脚本可以直接在浏览器加载，也可用 CommonJS 调用', () => {
  const scope = { window: {} };
  vm.runInNewContext(readFileSync(require.resolve('./story-graph.js'), 'utf8'), scope);
  assert.deepEqual(Object.keys(scope.window.StoryGraph).sort(), ['build', 'filter', 'routeReport']);
  assert.equal(scope.window.StoryGraph.build(six()).groups.length, 6);
});

test('六章按目录顺序，章内沿用全局场序，调章顺序不更改任何连线', () => {
  const p = six(),
    snapshot = structuredClone(p),
    g = build(p);
  assert.deepEqual(
    g.groups.map((x) => x.indices),
    [[0], [2], [1, 3], [4], [5], [6]],
  );
  assert.deepEqual(
    g.groups.map(({ indices, ...c }) => c),
    p.chapters,
  );
  assert.deepEqual(g.groupOf, [0, 2, 1, 2, 3, 4, 5]);
  assert.deepEqual(g.byId, new Map(p.nodes.map((n, i) => [n.id, i])));
  assert.deepEqual(p, snapshot);
  p.chapters.reverse();
  const reversed = build(p);
  assert.deepEqual(
    reversed.groups.map((x) => x.indices),
    [[6], [5], [4], [1, 3], [2], [0]],
  );
  assert.deepEqual(reversed.edges, g.edges);
  assert.deepEqual(reversed.byId, g.byId);
  assert.deepEqual(reversed.groupOf, [5, 3, 4, 3, 2, 1, 0]);
});

test('同目标的两条分支、合流和自循环保留分支下标，不复制目标场景', () => {
  const p = six(),
    g = build(p);
  assert.deepEqual(g.outgoing[0], [
    { from: 0, to: 2, k: 0 },
    { from: 0, to: 1, k: 1 },
    { from: 0, to: 2, k: 2 },
  ]);
  assert.deepEqual(
    g.incoming[2].map((e) => e.k),
    [0, 2],
  );
  assert.deepEqual(g.incoming[3], [
    { from: 1, to: 3, k: 0 },
    { from: 2, to: 3, k: 0 },
    { from: 3, to: 3, k: 0 },
  ]);
  assert.deepEqual(g.incoming[0], []);
  assert.deepEqual(g.outgoing[6], []);
  assert.deepEqual(g.edges, g.outgoing.flat());
  assert.deepEqual(
    g.groups.flatMap((x) => x.indices).sort((a, b) => a - b),
    p.nodes.map((n, i) => i),
  );
  for (const e of g.edges) {
    assert.equal(p.nodes[e.from].branches[e.k].to, p.nodes[e.to].id);
    assert.ok(g.incoming[e.to].includes(e));
  }
  const report = routeReport(p, false);
  assert.equal(report.full, true);
  assert.deepEqual(trail(report.found.get('home')), ['马上登船', '下船', '出发', '过桥', '回去']);
});

test('空章可检索，无查询保留空章；过滤结果和原图的数组、对象互不影响', () => {
  const p = six();
  p.chapters.splice(2, 0, { id: 'draft', title: '番外', goal: '' });
  const g = build(p),
    snapshot = structuredClone(g),
    before = structuredClone(p);
  assert.deepEqual(g.groups[2].indices, []);
  assert.deepEqual(filter(p, g, '番外'), [g.groups[2]]);
  assert.deepEqual(filter(p, g, '旧码头'), [g.groups[3]]);
  assert.deepEqual(filter(p, g, '无人区'), []);
  const all = filter(p, g, '　 ');
  assert.deepEqual(all, g.groups);
  all[0].title = '另一个名称';
  all[3].indices.pop();
  filter(p, g, '旧码头')[0].indices.reverse();
  filter(p, g, '雨停了')[0].indices.length = 0;
  assert.deepEqual(g, snapshot);
  assert.deepEqual(p, before);
});

test('筛选场名、台词、分支名、玩家示例、角色回应、编号和中文场号，保持原章与场序', () => {
  const p = six(),
    g = build(p);
  for (const [q, i] of [
    ['靠岸', 2],
    ['排到左边', 1],
    ['搭个便船', 0],
    ['哪儿还能', 0],
    ['售票窗', 0],
    ['换票', 0],
    [' JOIN ', 3],
    ['02', 1],
    ['#03', 2],
    ['第 ４ 场', 3],
    ['场景 05', 4],
    ['查潮汐', 4],
    ['东南', 4],
  ]) {
    const part = filter(p, g, q);
    assert.equal(part.length, 1, q);
    assert.equal(part[0].id, p.nodes[i].chapterId, q);
    assert.deepEqual(part[0].indices, [i], q);
  }
  assert.deepEqual(
    filter(p, g, '雨停了').flatMap((x) => x.indices),
    [0, 2, 3, 4, 5, 6],
  );
});

test('旧工程归入唯一虚拟章，特殊编号安全，开场即结局的路径保留原形状', () => {
  const p = story([
    scene('__proto__', '开始', [branch('结束', 'constructor')]),
    scene('constructor', '结束'),
  ]);
  const g = build(p);
  assert.deepEqual(g.groups, [{ id: '', title: '未分章', goal: '', indices: [0, 1] }]);
  assert.deepEqual(g.groupOf, [0, 0]);
  assert.equal(g.byId.get('__proto__'), 0);
  assert.equal(g.byId.get('constructor'), 1);
  assert.deepEqual(filter(p, g), g.groups);
  assert.deepEqual(routeReport(story([scene('end', '终场')]), false), {
    found: new Map([['end', { id: 'end', values: [], prev: null, name: null }]]),
    full: true,
  });
});

test('一千个节点顺序遍历，不递归展开回边', () => {
  const p = story(
    Array.from({ length: 1000 }, (_, i) =>
      scene('n' + i, '场' + i, i === 999 ? [] : [branch('继续', 'n' + (i + 1))]),
    ),
  );
  p.nodes[998].branches.push({ id: 'again', ...branch('回望', 'n1') });
  const g = build(p);
  assert.equal(g.edges.length, 1000);
  assert.equal(g.groups[0].indices.length, 1000);
  assert.deepEqual(
    g.incoming[1].map((e) => e.from),
    [0, 998],
  );
  assert.deepEqual(filter(p, g, '第1000场')[0].indices, [999]);
  const report = routeReport(p, false);
  assert.equal(report.full, true);
  assert.equal(trail(report.found.get('n999')).length, 999);
});

function gated() {
  const p = story([
    scene(
      'first',
      '船票',
      [
        branch('借阅', 'locked', { gate: { key: 'trust', min: 6 }, effect: { key: 'trust', delta: -10 } }),
        branch('归还', 'open', { effect: { key: 'trust', delta: 10 } }),
      ],
      { mode: 'free', pulse: 'trust' },
    ),
    scene('locked', '借到书'),
    scene('open', '还书'),
  ]);
  p.variables = [
    { id: 'rain', name: '雨势', initial: 2 },
    { id: 'trust', name: '信任', initial: 4 },
  ];
  return p;
}

test('结构保留有条件的分支，推演先检查门槛再改变数值，只有开放即兴可加分', () => {
  const p = gated(),
    snapshot = structuredClone(p);
  assert.equal(build(p).outgoing[0].length, 2);
  const direct = routeReport(p, false),
    talk = routeReport(p, true);
  assert.equal(direct.full, true);
  assert.deepEqual([...direct.found.keys()], ['open']);
  assert.deepEqual(direct.found.get('open').values, [2, 10]);
  const step = talk.found.get('locked');
  assert.deepEqual(trail(step), ['即兴 · 信任 +1', '即兴 · 信任 +1', '借阅']);
  assert.deepEqual(step.prev.values, [2, 6]);
  assert.deepEqual(step.values, [2, 0]);
  assert.deepEqual(talk.found.get('open'), direct.found.get('open'));
  assert.deepEqual(p, snapshot);
  p.nodes[0].mode = 'guided';
  assert.deepEqual(routeReport(p, true), direct);
  p.nodes[0].mode = 'free';
  p.nodes[0].pulse = '';
  assert.deepEqual(routeReport(p, true), direct);
});

test('同一场的不同变量状态可重复访问，推演返回最短可行分支序列', () => {
  const p = gated();
  p.nodes[0].branches.push({
    id: 'repeat',
    ...branch('解释', 'first', { effect: { key: 'trust', delta: 1 } }),
  });
  const r = routeReport(p, false);
  assert.equal(r.full, true);
  assert.deepEqual(trail(r.found.get('locked')), ['解释', '解释', '借阅']);
  assert.deepEqual(trail(r.found.get('open')), ['归还']);
});

test('状态空间超过推演上限时保留已发现的结局，并明确标记未算完', () => {
  const variables = Array.from({ length: 12 }, (_, i) => ({ id: 'v' + i, name: '状态' + i, initial: 0 }));
  const p = story([
    scene('start', '候船', [
      branch('离开', 'end'),
      ...variables.map((v) => branch('等等', 'start', { gate: { key: v.id, min: 0, max: 10 }, effect: { key: v.id, delta: 1 } })),
    ]),
    scene('end', '上船'),
  ]);
  p.variables = variables;
  const report = routeReport(p, false);
  assert.equal(report.full, false);
  assert.deepEqual(trail(report.found.get('end')), ['离开']);
});
test('推演与播出一致，赋值后条件只取第一条命中路线，标明不可用后备线', () => {
  const p = story([
    scene('start', '拿到钥匙', [branch('记下', 'check', { effect: { key: 'key', value: 1 } })], {kind:'variable'}),
    scene('check', '开锁', [
      branch('否则', 'locked'),
      branch('用钥匙', 'open', {gate:{key:'key',min:1}}),
      branch('重复条件', 'locked', {gate:{key:'key',min:1}})
    ],{kind:'condition'}),
    scene('open','打开'),
    scene('locked','锁住')
  ]);
  p.variables = [{id:'key',name:'钥匙',initial:0}];
  const probe = {};
  assert.deepEqual([...routeReport(p,false,probe).found.keys()],['open']);
  assert.equal(probe.exits.size,2);
  assert.equal(probe.blocked.size,0);
  p.nodes[1].branches.shift();
  p.nodes[0].branches[0].effect.value=0;
  assert.equal(routeReport(p,false,probe).found.size,0);
  assert.ok(probe.blocked.has('check'));
});
