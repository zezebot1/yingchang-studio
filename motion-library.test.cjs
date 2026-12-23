'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { usage, candidates, forPlan } = require('./motion-library.js');
const { plan } = require('./story-runtime.js');

const modes = ['guided', 'free'];
const pose = '窗边';
const asset = (id, label, options) => ({
  id,
  label,
  from: pose,
  to: pose,
  shot: 'face',
  ms: 900,
  ...options,
});
const reaction = (id, label) => asset(id, label, { use: 'gesture' });
const nod = reaction('nod', '点头');
const smile = reaction('smile', '微笑');
const plot = asset('open', '开门', { use: 'plot' });
const preview = asset('demo', '抬眼', { use: 'preview' });
function scene(mode, actions, options) {
  const source = {
    id: 'start',
    name: '等候',
    line: '你愿意等一会吗？',
    mode,
    pose,
    ending: false,
    branches: [
      { id: 'talk', actionId: '', to: 'end' },
      { id: 'open', actionId: plot.id, to: 'end' },
    ],
    ...options,
  };
  return { actions, nodes: [source, { id: 'end', pose, ending: true, branches: [] }] };
}
function pool(p, options) {
  const turn = candidates(p, p.nodes[0], options);
  assert.deepEqual(
    turn.ids,
    turn.items.map((a) => a.id),
  );
  assert.equal(turn.ids.length, new Set(turn.ids).size);
  assert.ok(turn.ids.length <= 12);
  return turn;
}
function resolve(p, turn, gestureId, branchId = null) {
  const motion = turn.automatic ? { automatic: true, candidates: turn.ids } : undefined;
  return plan(forPlan(p, turn), 0, {}, branchId, { branchId, gestureId, delta: 0 }, motion);
}

test('大动作库最多保留 12 项，优先听取玩家本句并照顾已有样片，两个对话模式结果一致', () => {
  const actions = Array.from({ length: 18 }, (_, i) => reaction('wait_' + i, '等待反应' + i));
  actions.push(reaction('ready', '皱眉'), reaction('last', '轻轻点头'));
  const before = structuredClone(actions);
  const options = { input: '请轻轻点头。', ready: (a) => a.id === 'ready' };
  const results = modes.map((mode) => {
    const p = scene(mode, actions);
    const turn = pool(p, options);
    assert.equal(turn.automatic, true);
    assert.equal(turn.ids.length, 12);
    assert.equal(turn.ids[0], 'last');
    assert.ok(turn.ids.includes('ready'));
    assert.deepEqual(turn.generated, []);
    const omitted = actions.find((a) => !turn.ids.includes(a.id));
    assert.throws(() => resolve(p, turn, omitted.id), /动作/);
    return turn.ids;
  });
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(actions, before, '排序不能修改原库');
});

test('同等匹配下上一轮动作降权，不挤占其他可用动作的名额', () => {
  const actions = Array.from({ length: 13 }, (_, i) => reaction('look_' + i, '表情' + i));
  for (const mode of modes) {
    const p = scene(mode, actions);
    const first = pool(p);
    const previous = first.ids[0];
    const second = pool(p, { previous });
    assert.equal(second.ids.length, 12);
    assert.ok(!second.ids.includes(previous));
    assert.ok(second.ids.includes(actions.find((a) => !first.ids.includes(a.id)).id));
    assert.deepEqual(pool(p).ids, first.ids, '上一轮信息只影响传入该信息的调用');
  }
});

test('旧动作只自动识别同姿态的明确表演，保留作者标注，剧情操作即使带有表情也不自动发出', () => {
  const old = [
    asset('legacy', '轻轻颔首'),
    asset('look_away', '反应镜头'),
    asset('unknown', '反应镜头'),
    asset('open_and_smile', '微笑着打开信封'),
    asset('stand', '点头', { to: '站立' }),
    asset('close', '点头', { shot: 'keep' }),
    asset('plot_nod', '点头', { use: 'plot' }),
    reaction('authored', '自定义反应'),
    preview,
  ];
  assert.deepEqual(old.map(usage), [
    'gesture',
    'gesture',
    'plot',
    'plot',
    'plot',
    'plot',
    'plot',
    'gesture',
    'preview',
  ]);
  for (const mode of modes) {
    const p = scene(mode, old);
    assert.deepEqual(pool(p).ids.sort(), ['authored', 'legacy', 'look_away']);
  }
});

test('姿态要同时匹配两端，剧情动作、固定演出、未设置模式和结局不参与自动选择', () => {
  const actions = [
    { ...nod, id: 'wrong_from', from: '站立' },
    { ...nod, id: 'wrong_to', to: '站立' },
    { ...nod, id: 'other', from: '坐下', to: '坐下' },
    nod,
    plot,
    preview,
  ];
  for (const mode of modes) {
    const p = scene(mode, actions);
    assert.deepEqual(pool(p, { input: '开门' }).ids, ['nod']);
    assert.deepEqual(pool(p, { allowPreview: true }).ids, ['nod']);
    assert.deepEqual(candidates(p, p.nodes[1], { allowPreview: true }).ids, []);
    assert.deepEqual(pool(scene(mode, actions, { ending: true }), { allowPreview: true }).ids, []);
  }
  for (const mode of ['fixed', undefined])
    assert.deepEqual(pool(scene(mode, actions), { allowPreview: true }).ids, []);
});

test('已有预演样片时仍补充其余临时预演动作，原库同编号的动作不重复添加', () => {
  for (const mode of modes) {
    const [saved, ...others] = pool(scene(mode, [plot]), { allowPreview: true }).generated;
    assert.ok(others.length);
    const authored = { ...saved, label: '已写入工程的预演动作' };
    const p = scene(mode, [plot, preview, authored]);
    assert.deepEqual(pool(p).ids, []);
    const turn = pool(p, { allowPreview: true });
    assert.ok(turn.ids.includes(preview.id));
    assert.ok(!turn.ids.includes(plot.id));
    assert.deepEqual(turn.generated.map((a) => a.id).sort(), others.map((a) => a.id).sort());
    const actions = forPlan(p, turn).actions;
    assert.equal(actions.filter((a) => a.id === preview.id).length, 1);
    assert.equal(actions.filter((a) => a.id === saved.id).length, 1);
    assert.strictEqual(resolve(p, turn, preview.id).action, preview);
    assert.strictEqual(resolve(p, turn, saved.id).action, authored);
  }
});

test('无可用表演时临时预演动作沿用本场姿态，仅对本轮生效，forPlan 不污染原工程', () => {
  const p = scene('guided', [plot]);
  const before = structuredClone(p);
  const turn = pool(p, { allowPreview: true });
  assert.ok(turn.generated.length);
  assert.deepEqual(turn.items, turn.generated);
  const temp = forPlan(p, turn);
  assert.notStrictEqual(temp, p);
  assert.deepEqual(temp.actions, [plot, ...turn.generated]);
  for (const a of turn.generated) {
    assert.equal(a.use, 'preview');
    assert.equal(a.from, pose);
    assert.equal(a.to, pose);
    assert.ok(Number.isInteger(a.ms) && a.ms > 0);
    assert.equal(resolve(p, turn, a.id).action.id, a.id);
  }
  const previous = turn.generated[0].id;
  const external = pool(p, { allowPreview: false });
  assert.deepEqual(external.ids, []);
  assert.throws(() => resolve(p, external, previous), /动作/);
  assert.deepEqual(forPlan(p, external), before);
  assert.deepEqual(forPlan(p), before);
  assert.deepEqual(p, before);
  const duplicate = scene('free', [{ ...plot, id: previous }]);
  const next = pool(duplicate, { allowPreview: true });
  assert.ok(!next.ids.includes(previous), '临时动作不能冒用工程里已有的剧情动作编号');
  assert.equal(forPlan(duplicate, next).actions.filter((a) => a.id === previous).length, 1);
});

test('显式空名单关闭自动和预演，限定名单不会被更相关或已上传的动作扩大', () => {
  for (const mode of modes) {
    const opts = { allowPreview: true, input: '微笑', ready: (a) => a.id === smile.id };
    const closed = scene(mode, [nod, smile, plot, preview], { gestures: [] });
    const off = pool(closed, opts);
    assert.equal(off.automatic, false);
    assert.deepEqual(off.items, []);
    assert.deepEqual(off.generated, []);
    assert.throws(() => resolve(closed, off, nod.id), /动作/);
    const limited = scene(mode, closed.actions, { gestures: [nod.id] });
    const manual = pool(limited, opts);
    assert.equal(manual.automatic, false);
    assert.deepEqual(manual.ids, [nod.id]);
    assert.deepEqual(manual.generated, []);
    assert.throws(() => resolve(limited, manual, smile.id), /动作/);
    assert.strictEqual(resolve(limited, manual, nod.id).action, nod);
    assert.throws(() => resolve(limited, manual, nod.id, 'talk'), /分支/);
  }
});

test('自动候选可在留场和无绑定出口使用，分支已有动作时不能叠加或改写', () => {
  for (const mode of modes) {
    const p = scene(mode, [nod, plot]);
    const before = structuredClone(p);
    const turn = pool(p);
    assert.equal(turn.automatic, true);
    const stay = resolve(p, turn, nod.id);
    assert.equal(stay.dest, 0);
    assert.strictEqual(stay.action, nod);
    const advance = resolve(p, turn, nod.id, 'talk');
    assert.equal(advance.dest, 1);
    assert.strictEqual(advance.action, nod);
    assert.throws(() => resolve(p, turn, plot.id), /动作/);
    assert.throws(() => resolve(p, turn, nod.id, 'open'), /动作/);
    assert.strictEqual(resolve(p, turn, null, 'open').action, plot);
    assert.deepEqual(p, before);
  }
});
