'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const runtime = require('./story-runtime.js');

test('门槛允许等于下限的状态，未知变量和原型链上的同名值不放行', () => {
  const gate = { gate: { key: 'trust', min: 3 } };
  assert.equal(runtime.allowed({}, {}), true);
  assert.equal(runtime.allowed(null, { trust: 3 }), false);
  assert.equal(runtime.allowed(gate, { trust: 2 }), false);
  assert.equal(runtime.allowed(gate, { trust: 3 }), true);
  assert.equal(runtime.allowed(gate, {}), false);
  assert.equal(runtime.allowed(gate, Object.create({ trust: 10 })), false);
  assert.equal(runtime.allowed(gate, { trust: '9' }), false);
  assert.equal(runtime.allowed({ gate: { key: 0, min: 0 } }, [0]), true);
});

test('状态变化始终新建副本，缺失变量不创建，变化值限制在 0 至 10', () => {
  const before = Object.freeze({ trust: 9, clues: 1 });
  const after = runtime.next(before, { key: 'trust', delta: 3 });
  assert.deepEqual(after, { trust: 10, clues: 1 });
  assert.deepEqual(runtime.next(after, { key: 'clues', delta: -8 }), { trust: 10, clues: 0 });
  for (const effect of [null, { key: 'new', delta: 4 }, { key: 'clues', delta: NaN }]) {
    const copy = runtime.next(before, effect);
    assert.notEqual(copy, before);
    assert.deepEqual(copy, before);
  }
  const named = Object.fromEntries([['__proto__', 1]]);
  assert.equal(runtime.next(named, { key: '__proto__', delta: 2 }).__proto__, 3);
});

test('同一规则在按编号和按数组索引保存的状态下结果一致', () => {
  for (let value = 0; value <= 10; value++) {
    const state = Object.freeze({ trust: value, other: 5 });
    const compact = Object.freeze([value, 5]);
    for (let min = 0; min <= 10; min++) {
      assert.equal(
        runtime.allowed({ gate: { key: 'trust', min } }, state),
        runtime.allowed({ gate: { key: 0, min } }, compact),
      );
    }
    for (let delta = -10; delta <= 10; delta++) {
      const next = runtime.next(state, { key: 'trust', delta });
      const nextArray = runtime.next(compact, { key: 0, delta });
      assert.deepEqual(nextArray, [next.trust, 5]);
      assert.notEqual(compact, nextArray);
    }
  }
});

test('分类比较同源分支的去向与非零状态影响，不把门槛和动作算作状态变化', () => {
  const effect = { key: 'trust', delta: -1 };
  const siblings = [
    { id: 'a', to: 'room', effect },
    { id: 'b', to: 'room', gate: { key: 'trust', min: 2 }, actionId: 'close' },
    { id: 'c', to: 'home', effect },
    { id: 'd', to: 'street' },
  ];
  const labels = siblings.map((branch) => runtime.outcome({ ...branch }, siblings));
  assert.deepEqual(labels, ['汇合 · 状态变化', '汇合 · 状态不变', '转场 · 状态变化', '转场']);
  assert.equal(runtime.outcome({ to: 'x' }, [], 'x'), '留在本场');
  assert.equal(runtime.outcome({ to: 'x', effect: { key: 'a', delta: 0 } }), '转场');
});

test('浏览器和 Node 可独立导出相同 HTML，仅嵌入门槛与数值函数', () => {
  const sandbox = { window: {}, YingBrand:require('./brand.cjs') };
  for (const file of ['./story-runtime.js', './player.js']) {
    vm.runInNewContext(fs.readFileSync(require.resolve(file), 'utf8'), sandbox);
  }
  const story = require('./story.json');
  const html = sandbox.window.FilmPlayer.html(story);
  assert.equal(html, require('./player.js').html(story));
  assert.ok(html.includes(runtime.allowed.toString()));
  assert.ok(html.includes(runtime.next.toString()));
  assert.doesNotMatch(html, /\brequire\s*\(|window\.StoryRuntime|汇合 · 状态不变/);
});

function scenario() {
  return {
    variables: [{ id: 'trust', name: '信任', initial: 3 }],
    actions: [{ id: 'seat', from: '站着', to: '坐下' }],
    nodes: [
      {
        id: 'entry',
        pose: '站着',
        mode: 'free',
        pulse: 'trust',
        branches: [
          {
            id: 'talk',
            to: 'table',
            actionId: 'seat',
            gate: { key: 'trust', min: 3 },
            effect: { key: 'trust', delta: 2 },
          },
          { id: 'wait', to: 'entry', actionId: '' },
        ],
      },
      { id: 'table', pose: '坐下', mode: 'guided', branches: [{ id: 'talk', to: 'end', actionId: '' }] },
      { id: 'end', pose: '坐下', ending: true, branches: [] },
    ],
  };
}
const originalWorld = Object.freeze({ trust: 3 });
const suggestion = Object.freeze({
  branchId: null,
  delta: 0,
  line: '先听我说。',
  emotion: '平静',
  reason: '等待',
});

test('演出计划只从原场景读取分支、指定动作和状态，完成前没有副作用', () => {
  const p = scenario();
  const before = structuredClone(p);
  const model = { ...suggestion, branchId: 'talk' };
  const result = runtime.plan(p, 0, originalWorld, 'talk', model);
  assert.equal(result.kind, 'transition');
  assert.equal(result.dest, 1);
  assert.strictEqual(result.branch, p.nodes[0].branches[0]);
  assert.strictEqual(result.action, p.actions[0]);
  assert.deepEqual(result.change, { key: 'trust', delta: 2 });
  assert.notStrictEqual(result.change, result.branch.effect);
  assert.deepEqual(runtime.next(originalWorld, result.change), { trust: 5 });
  assert.deepEqual(runtime.plan(p, 0, originalWorld, 'talk'), result);
  assert.equal(runtime.plan(p, 1, originalWorld, 'talk').dest, 2);
  assert.deepEqual(p, before);
  assert.equal(originalWorld.trust, 3);
});

test('区分本地澄清、模型留场和剧本自循环，只有自由留场可微调预设状态', () => {
  const p = scenario();
  const clarify = { kind: 'clarify', dest: 0, branch: null, action: null, change: null };
  assert.deepEqual(runtime.plan(p, 0, originalWorld), clarify);
  assert.deepEqual(runtime.plan(p, 1, originalWorld, null, suggestion), {
    ...clarify,
    kind: 'improvise',
    dest: 1,
  });
  for (const delta of [-1, 0, 1]) {
    const planned = runtime.plan(p, 0, originalWorld, undefined, { ...suggestion, delta });
    assert.deepEqual(planned, {
      ...clarify,
      kind: 'improvise',
      change: delta ? { key: 'trust', delta } : null,
    });
  }
  assert.deepEqual(runtime.plan(p, 0, originalWorld, 'wait'), {
    ...clarify,
    kind: 'transition',
    branch: p.nodes[0].branches[1],
  });
  delete p.nodes[0].mode;
  assert.equal(runtime.plan(p, 0, originalWorld, 'talk').kind, 'transition');
  assert.throws(() => runtime.plan(p, 0, originalWorld, null, suggestion), /固定/);
});

test('规划重新校验出口、门槛和姿态，非法目标和歧义定义不生成计划', () => {
  const p = scenario();
  for (const index of [-1, 0.5, 2, 3, '0']) assert.throws(() => runtime.plan(p, index, originalWorld, 'talk'));
  for (const id of ['', 'ghost', 2, { id: 'talk' }]) assert.throws(() => runtime.plan(p, 0, originalWorld, id));
  assert.throws(() => runtime.plan(p, 0, { trust: 2 }, 'talk'), /条件/);
  for (const world of [{}, { trust: -1 }, { trust: 11 }, { trust: '3' }])
    assert.throws(() => runtime.plan(p, 0, world, 'talk'), /状态/);
  for (const mutate of [
    (q) => {
      q.nodes[0].branches[0].to = 'other';
    },
    (q) => {
      q.nodes[0].branches[0].actionId = '';
    },
    (q) => {
      q.nodes[0].branches[0].actionId = 'unknown';
    },
    (q) => {
      q.actions[0].from = '床边';
    },
    (q) => {
      q.actions[0].to = '门口';
    },
    (q) => {
      q.nodes[0].branches.push(q.nodes[0].branches[0]);
    },
    (q) => {
      q.actions.push(q.actions[0]);
    },
    (q) => {
      q.nodes.push(q.nodes[1]);
    },
    (q) => {
      q.nodes[0].branches[0].effect.delta = 11;
    },
    (q) => {
      q.nodes[0].branches[0].effect.key = 'other';
    },
    (q) => {
      q.nodes[0].branches[0].gate.min = -1;
    },
  ]) {
    const changed = scenario();
    mutate(changed);
    assert.throws(() => runtime.plan(changed, 0, originalWorld, 'talk'));
  }
});

test('拒绝伪造动作、跨分支写入、即兴超限或绕过固定模式', () => {
  const p = scenario();
  for (const patch of [
    { actionId: 'seat' },
    { action: { id: 'seat' } },
    { to: 'end' },
    { dest: 2 },
    { branchId: 'talk' },
    { delta: -2 },
    { delta: 0.5 },
    { delta: '1' },
    { delta: true },
    { change: { key: 'trust', delta: 9 } },
    { line: { action: 'seat' } },
    { reason: 5 },
    { pulse: 'other' },
  ])
    assert.throws(() => runtime.plan(p, 0, originalWorld, null, { ...suggestion, ...patch }));
  assert.throws(() => runtime.plan(p, 0, originalWorld, 'talk', suggestion), /分支/);
  assert.throws(() =>
    runtime.plan(p, 0, originalWorld, 'talk', { ...suggestion, branchId: 'talk', delta: -1 }),
  );
  assert.throws(() => runtime.plan(p, 1, originalWorld, null, { ...suggestion, delta: 1 }));
  delete p.nodes[0].pulse;
  assert.throws(() => runtime.plan(p, 0, originalWorld, null, { ...suggestion, delta: 1 }));
  p.nodes[0].mode = 'fixed';
  assert.throws(() => runtime.plan(p, 0, originalWorld, 'talk', { ...suggestion, branchId: 'talk' }));
});

function gestureScene() {
  const p = scenario();
  p.actions.push(
    { id: 'nod', label: '点头', from: '站着', to: '站着', ms: 900, shot: 'keep' },
    { id: 'turn', label: '回望', from: '站着', to: '站着', ms: 1300, shot: 'face' },
  );
  p.nodes[0].gestures = ['turn', 'nod'];
  return p;
}

test('自由留场只取原动作，状态可以同时改变，场景和剧本保持不变', () => {
  const p = gestureScene();
  const before = structuredClone(p);
  for (const gestureId of ['nod', 'turn']) {
    for (const delta of [-1, 0, 1]) {
      const r = Object.freeze({ ...suggestion, gestureId, delta });
      const result = runtime.plan(p, 0, originalWorld, undefined, r);
      const action = p.actions.find((a) => a.id === gestureId);
      assert.strictEqual(result.action, action);
      assert.deepEqual(result, {
        kind: 'improvise',
        dest: 0,
        branch: null,
        action,
        change: delta ? { key: 'trust', delta } : null,
      });
    }
  }
  assert.deepEqual(p, before);
  const noGesture = { ...suggestion, gestureId: null };
  assert.equal(runtime.plan(p, 0, originalWorld, null, noGesture).action, null);
  assert.equal(runtime.plan(p, 0, originalWorld, null, suggestion).action, null);
  assert.equal(runtime.plan(p, 0, originalWorld).action, null);
  assert.strictEqual(
    runtime.plan(p, 0, originalWorld, 'talk', { ...noGesture, branchId: 'talk' }).action,
    p.actions[0],
  );
  delete p.nodes[0].pulse;
  assert.strictEqual(
    runtime.plan(p, 0, originalWorld, null, { ...suggestion, gestureId: 'nod' }).action,
    p.actions[1],
  );
});

test('引导和自由模式来回切换后可用同一份自定义名单，不能叠加分支或触发剧情动作', () => {
  const p = gestureScene();
  const scene = p.nodes[0];
  const r = { ...suggestion, gestureId: 'nod' };
  const stay = () => runtime.plan(p, 0, originalWorld, null, r);
  for (const mode of ['free', 'guided', 'free']) {
    scene.mode = mode;
    const result = stay();
    assert.equal(result.kind, 'improvise');
    assert.equal(result.dest, 0);
    assert.strictEqual(result.action, p.actions[1]);
    assert.equal(result.change, null);
    for (const branchId of ['talk', 'wait'])
      assert.throws(() => runtime.plan(p, 0, originalWorld, branchId, { ...r, branchId }), /分支/);
    if (mode === 'guided')
      assert.throws(() => runtime.plan(p, 0, originalWorld, null, { ...r, delta: 1 }), /状态/);
    p.actions[1].use = 'plot';
    assert.throws(stay, /剧情动作/);
    p.actions[1].use = 'gesture';
    assert.deepEqual(scene.gestures, ['turn', 'nod']);
  }
});

test('执行前再次检查模式、场内名单、分支冲突和实际姿态，拒绝过期动作', () => {
  const r = { ...suggestion, gestureId: 'nod' };
  const plan = (p) => runtime.plan(p, 0, originalWorld, null, r);
  for (const change of [
    (p) => {
      p.nodes[0].mode = 'fixed';
    },
    (p) => {
      delete p.nodes[0].gestures;
    },
    (p) => {
      p.nodes[0].gestures = ['turn'];
    },
    (p) => {
      p.nodes[0].gestures = 'nod';
    },
    (p) => {
      p.nodes[0].gestures = ['nod', 'nod'];
    },
    (p) => {
      p.nodes[0].gestures = ['nod', ...Array.from({ length: 12 }, (_, i) => String(i))];
    },
    (p) => {
      p.nodes[0].pose = '坐下';
    },
    (p) => {
      p.actions[1].from = '坐下';
    },
    (p) => {
      p.actions[1].to = '坐下';
    },
    (p) => {
      p.actions[1].id = 'renamed';
    },
    (p) => {
      p.actions.push(p.actions[1]);
    },
  ]) {
    const p = gestureScene();
    change(p);
    assert.throws(() => plan(p), /动作|固定/);
  }
  const p = gestureScene();
  for (const branchId of ['talk', 'wait'])
    assert.throws(() => runtime.plan(p, 0, originalWorld, branchId, { ...r, branchId }), /分支/);
  for (const gestureId of ['seat', '点头', '', 0, ['nod'], { id: 'nod' }])
    assert.throws(() => runtime.plan(p, 0, originalWorld, null, { ...r, gestureId }), /动作/);
});

const autoMotion = Object.freeze({ automatic: true, candidates: Object.freeze(['turn', 'nod']) });
const nodProposal = Object.freeze({ ...suggestion, gestureId: 'nod' });
const routeProposal = Object.freeze({ ...nodProposal, branchId: 'talk' });

function automaticScene(mode = 'guided') {
  const p = gestureScene();
  const entry = p.nodes[0];
  delete entry.gestures;
  entry.mode = mode;
  entry.branches[0].actionId = '';
  p.nodes[1].pose = entry.pose;
  return p;
}

test('自动动作可用于引导和自由模式的留场、转场和自循环，剧本仍决定出口与数值', () => {
  for (const mode of ['guided', 'free']) {
    const p = automaticScene(mode);
    for (const use of [undefined, 'gesture', 'preview']) {
      if (use) p.actions[1].use = use;
      const before = structuredClone(p);
      const stay = runtime.plan(p, 0, originalWorld, null, nodProposal, autoMotion);
      assert.equal(stay.kind, 'improvise');
      assert.equal(stay.dest, 0);
      assert.strictEqual(stay.action, p.actions[1]);
      const route = runtime.plan(p, 0, originalWorld, 'talk', routeProposal, autoMotion);
      assert.equal(route.kind, 'transition');
      assert.equal(route.dest, 1);
      assert.strictEqual(route.branch, p.nodes[0].branches[0]);
      assert.strictEqual(route.action, p.actions[1]);
      assert.deepEqual(route.change, { key: 'trust', delta: 2 });
      const self = runtime.plan(p, 0, originalWorld, 'wait', { ...nodProposal, branchId: 'wait' }, autoMotion);
      assert.equal(self.kind, 'transition');
      assert.equal(self.dest, 0);
      assert.strictEqual(self.action, p.actions[1]);
      assert.deepEqual(p, before);
    }
    const shift = () => runtime.plan(p, 0, originalWorld, null, { ...nodProposal, delta: 1 }, autoMotion);
    if (mode === 'free') assert.deepEqual(shift().change, { key: 'trust', delta: 1 });
    else assert.throws(shift, /状态/);
    assert.equal(runtime.plan(p, 0, originalWorld, null, suggestion, autoMotion).action, null);
    assert.equal(runtime.plan(p, 0, originalWorld, 'talk', null, autoMotion).action, null);
  }
});

test('自动候选不能绕过门槛、姿态或正式动作，禁止自动触发剧情动作', () => {
  const plan = (p, world = originalWorld) => runtime.plan(p, 0, world, 'talk', routeProposal, autoMotion);
  assert.throws(() => plan(automaticScene(), { trust: 2 }), /门槛|条件/);
  const bound = automaticScene();
  bound.nodes[0].branches[0].actionId = 'turn';
  bound.actions[2].use = 'plot';
  assert.throws(() => plan(bound), /叠加/);
  const r = { ...routeProposal, gestureId: null };
  assert.strictEqual(runtime.plan(bound, 0, originalWorld, 'talk', r, autoMotion).action, bound.actions[2]);
  for (const change of [
    (p) => {
      p.nodes[0].mode = 'fixed';
    },
    (p) => {
      p.nodes[0].gestures = [];
    },
    (p) => {
      p.nodes[0].gestures = ['nod'];
    },
    (p) => {
      p.nodes[1].pose = '坐下';
    },
    (p) => {
      p.actions[1].from = '坐下';
    },
    (p) => {
      p.actions[1].to = '坐下';
    },
    (p) => {
      p.actions[1].use = 'plot';
    },
    (p) => {
      p.actions[1].id = 'renamed';
    },
    (p) => {
      p.actions.push(p.actions[1]);
    },
  ]) {
    const p = automaticScene('free');
    change(p);
    assert.throws(() => plan(p), /动作|固定/);
  }
});

test('自动选择依赖本轮可信的编号名单，模型不能自行开启或改写，显式场内名单保留原约束', () => {
  const p = automaticScene('free');
  for (const candidates of [
    null,
    'nod',
    [],
    ['turn'],
    ['nod', 'nod'],
    ['nod', { id: 'turn' }],
    ['nod', 'a/b'],
    ['nod', ...Array.from({ length: 12 }, (_, i) => String(i))],
  ])
    assert.throws(
      () => runtime.plan(p, 0, originalWorld, null, nodProposal, { automatic: true, candidates }),
      /动作/,
    );
  for (const automatic of [false, 1, 'true', null, undefined])
    assert.throws(
      () => runtime.plan(p, 0, originalWorld, null, nodProposal, { ...autoMotion, automatic }),
      /动作/,
    );
  for (const extra of [{ automatic: true }, { autoMotion: true }, { candidates: ['nod'] }])
    assert.throws(
      () => runtime.plan(p, 0, originalWorld, null, { ...nodProposal, ...extra }, autoMotion),
      /字段/,
    );
  p.nodes[0].gestures = ['nod'];
  assert.strictEqual(runtime.plan(p, 0, originalWorld, null, nodProposal).action, p.actions[1]);
  assert.throws(() => runtime.plan(p, 0, originalWorld, null, nodProposal, autoMotion), /动作/);
  assert.throws(() => runtime.plan(p, 0, originalWorld, 'talk', routeProposal), /分支/);
});
