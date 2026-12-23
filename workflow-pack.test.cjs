'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { clean } = require('./workflow-pack.js');

const track = (overrides = {}) => ({
  v: 1,
  id: 'capture_ab12',
  ms: 1000,
  label: '试着点头',
  frames: [
    [0, 0, 0, 0],
    [0.35, 18, -4, 0],
    [1, 0, 0, 0],
  ],
  ...overrides,
});
const example = () => ({
  story: true,
  name: '小满',
  asset: 'av_1234abcd',
  autoPicked: 'av_1234abcd',
  selected: ['nod_soft', 'capture_ab12'],
  managed: ['nod_soft', 'yc_1234abcd12_1'],
  step: 5,
  order: [3, 0, 1, 5, 2, 4],
  notes: ['先写雨夜戏\n然后决定场景。', ''],
  layout: { 0: { x: -33.25, y: 18 }, 5: { x: 20, y: 47.6 }, 6: { x: 2, y: -3 } },
  custom: [track()],
  history: [],
  photo: '',
  source: '',
});

test('浏览器和 Node 清洗规则相同，非对象拒绝，空画布只有可恢复状态', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('./workflow-pack.js'), 'utf8'), context);
  const browser = context.window.WorkflowPack.clean;
  for (const item of [null, undefined, 'canvas', false, 34, [], new Date(), new Map(), () => true]) {
    assert.equal(clean(item), null);
    assert.equal(browser(item), null);
  }
  assert.deepEqual(clean({}), {
    step: 0,
    story: false,
    asset: '',
    autoPicked: '',
    name: '',
    notes: [],
    layout: {},
    selected: [],
    managed: [],
    custom: [],
    history: [],
    photo: '',
    source: '',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(browser(example()))), example());
  assert.deepEqual(clean(Object.create(null)), clean({}));
});

test('节点位置、有效的轨迹和已选择动作往返保留，结果和输入不共享可变对象', () => {
  const data = example();
  const out = clean(data);
  assert.deepEqual(out, example());
  assert.deepEqual(clean(JSON.parse(JSON.stringify(out))), out);
  out.order.reverse();
  out.selected.push('wave_soft');
  out.managed.pop();
  out.notes[1] = '修改';
  out.custom[0].frames[1][1] = 42;
  out.layout[5].x = 300;
  assert.deepEqual(data, example());
});

test('不保留原始照片、对话、任务编号、驱动配置、视频、临时提案或额外嵌套字段', () => {
  const data = example();
  const secret = 'PRIVATE_DATA';
  Object.assign(data, {
    photo: secret,
    source: secret,
    history: [{ role: 'assistant', content: secret }],
    pending: { project: secret },
    task: { id: secret },
    token: secret,
    provider: secret,
    driverId: secret,
  });
  Object.assign(data.custom[0], {
    source: secret,
    video: secret,
    bindings: [secret],
    method: 'face',
    coverage: 0.99,
  });
  data.custom[0].frames[1].photo = secret;
  data.layout[0].background = secret;
  const out = clean(data);
  assert.deepEqual(out, example());
  assert.doesNotMatch(JSON.stringify(out), /PRIVATE_DATA/);
  assert.equal(data.photo, secret);
  assert.ok(data.task);
});

test('顺序限定 0 到 4 全部出现，视频可选，试演收尾；没有视频节点时退出第 5 步', () => {
  for (const order of [
    undefined,
    null,
    [],
    [0, 1, 2, 4],
    [0, 1, 2, 3, 3, 4],
    [0, 1, 2, 4, 3],
    [0, 1, 2, 5, 4],
    [0, 1, 2, 3, 6, 4],
    ['0', 1, 2, 3, 4],
    [0, 1, 2.5, 3, 4],
    [0, 1, 2, 3, 4, 5, 4],
  ]) {
    const result = clean({ order, step: 5 });
    assert.equal(Object.hasOwn(result, 'order'), false);
    assert.equal(result.step, 2);
  }
  assert.equal(clean({ step: 5, order: [3, 2, 1, 0, 4] }).step, 2);
  assert.deepEqual(clean({ order: [3, 2, 1, 0, 4] }).order, [3, 2, 1, 0, 4]);
  for (const n of [0, 1, 2, 3, 4, 5]) assert.equal(clean({ ...example(), step: n }).step, n);
  for (const n of [-1, '3', null, {}, 5.7, 6, Infinity]) assert.equal(clean({ step: n }).step, 0);
});

test('文本不闭合标签，布局仅保留数字下标与有限坐标，原型字段和读取器不执行', () => {
  const data = JSON.parse(
    '{"layout":{"__proto__":{"x":1,"y":2},"constructor":{"x":1,"y":2},"01":{"x":1,"y":2}}}',
  );
  Object.assign(data.layout, {
    0: { x: 1, y: 2 },
    1: { x: '1;display:none', y: 0 },
    2: { x: Infinity, y: 3 },
    3: { x: 0, y: NaN },
    4: { x: 1000001, y: 0 },
    5: { x: [], y: 0 },
    6: { x: 0.5, y: -30 },
    7: { x: 10, y: 10 },
  });
  data.notes = ['</textarea><script>alert(1)</script>'];
  data.name = '\u0000<img src=x>  data:image/png;base64,PRIVATE_PHOTO';
  data.custom = [track({ label: '</script><img src=z>' })];
  Object.defineProperty(data, 'asset', {
    get() {
      assert.fail('不应执行输入的属性读取器');
    },
  });
  const result = clean(data);
  assert.deepEqual(result.layout, { 0: { x: 1, y: 2 }, 6: { x: 0.5, y: -30 } });
  assert.doesNotMatch(JSON.stringify(result), /<script|<\/|<img|PRIVATE_PHOTO|__proto__|constructor/);
  assert.equal(result.asset, '');
  assert.equal({}.x, undefined);
});

test('角色只接受本机编号或内置角色，动作编号受限且去重', () => {
  for (const key of ['yc_lan_tripo', 'av_234', 'av_x-y_z']) {
    const out = clean({ asset: key, autoPicked: key });
    assert.equal(out.asset, key);
    assert.equal(out.autoPicked, key);
  }
  for (const key of [
    'av_',
    'av_../test',
    'av_123<bad>',
    'yc_lan_tripoX',
    'https://example.invalid',
    'wf-catalog',
    {},
    3,
    'av_' + 'a'.repeat(130),
  ]) {
    const out = clean({ asset: key, autoPicked: key });
    assert.equal(out.asset, '');
    assert.equal(out.autoPicked, '');
  }
  const ids = [
    'nod_soft',
    'nod_soft',
    'capture_test-1',
    'a',
    '__proto__',
    'constructor',
    'prototype',
    null,
    1,
    {},
    'bad/',
    'capture_',
    'a'.repeat(301),
  ];
  const result = clean({ selected: ids, managed: ids, story: 'true' });
  assert.deepEqual(result.selected, ['nod_soft', 'capture_test-1', 'a']);
  assert.deepEqual(result.managed, result.selected);
  assert.equal(result.story, false);
});

test('轨迹校验覆盖版本、标识、时长、帧上限、角度、时间顺序与归位条件', () => {
  const start = [0, 0, 0, 0],
    end = [1, 0, 0, 0];
  const sparse = new Array(4);
  sparse[0] = 0.5;
  for (const overrides of [
    { v: 2 },
    { id: 'unsafe' },
    { id: 'capture_' + 'a'.repeat(49) },
    { id: 'capture_ x' },
    { ms: 499 },
    { ms: 12001 },
    { ms: 999.5 },
    { ms: '1000' },
    { frames: {} },
    { frames: [start, end] },
    { frames: Array.from({ length: 242 }, (_, i) => [i / 241, 0, 0, 0]) },
    { frames: [start, [0.6, 4, 0, 0], [0.6, 2, 0, 0], end] },
    { frames: [start, [0.6, 4, 0, 0], [0.5, 1, 0, 0], end] },
    { frames: [start, [0.5, 3, 0, 0], [1.01, 0, 0, 0]] },
    { frames: [[0.01, 0, 0, 0], [0.5, 1, 0, 0], end] },
    { frames: [[0, 1, 0, 0], [0.5, 1, 0, 0], end] },
    { frames: [start, [0.5, 1, 0, 0], [1, 0, 0, 1]] },
    ...[
      [0.5, 46, 0, 0],
      [0.5, 0, -66, 0],
      [0.5, 0, 0, 36],
      [0.5, 1, 2],
      [0.5, 1, 2, 3, 4],
      [0.5, '3', 0, 0],
      [0.5, NaN, 0, 0],
      [0.5, 0, Infinity, 0],
      sparse,
      null,
    ].map((row) => ({ frames: [start, row, end] })),
  ])
    assert.deepEqual(clean({ custom: [track(overrides)] }).custom, []);
  const good = track({ frames: [start, [0.5, -45, 65, -35], end] });
  assert.deepEqual(clean({ custom: [good, good] }).custom, [good]);
  for (const ms of [500, 12000]) {
    const item = track({ ms, frames: Array.from({ length: 241 }, (_, i) => [(i * ms) / 240000, 0, 0, 0]) });
    assert.deepEqual(clean({ custom: [item] }).custom, [item]);
  }
});

test('名称、便签、动作编号和动作轨迹均设上限', () => {
  const ids = Array.from({ length: 2050 }, (_, i) => 'a' + i);
  const note = '字'.repeat(2100);
  const out = clean({
    name: note,
    notes: Array(140).fill(note),
    selected: ids,
    managed: ids,
    custom: Array.from({ length: 90 }, (_, i) => track({ id: 'capture_' + i, label: note })),
  });
  assert.equal(out.name.length, 80);
  assert.equal(out.notes.length, 100);
  assert.equal(out.notes[0].length, 2000);
  assert.equal(out.custom.length, 74);
  assert.equal(out.custom[0].label.length, 60);
  assert.equal(out.managed.length, 2000);
  assert.equal(out.selected.length, 2000);
});
test('作品备份携带角色引用、本场动作和节点坐标，丢弃重复、非法坐标与未知字段', () => {
  const f = {
    space: 'story',
    story: true,
    board: {
      open: [],
      places: [
        { id: 'one', x: 50, y: 65 },
        { id: 'two', x: 20, y: Infinity },
      ],
    },
    direction: [
      { id: 'one', key: 'av_12', name: '宁', moves: ['nod', 'nod', '../bad'], secret: 'private' },
      { id: 'one', key: 'av_3' },
      { id: 'two', key: 'https://example.invalid', moves: [] },
    ],
  };
  const out = clean(f);
  assert.deepEqual(out.direction, [{ id: 'one', key: 'av_12', name: '宁', driver: '', moves: ['nod'] }]);
  assert.deepEqual(out.board.places, [{ id: 'one', x: 50, y: 65 }]);
  assert.equal(out.space, 'story');
});

test('章节便签在备份和重导后保留锚点，异常锚点退回原坐标', () => {
  const flow = example();
  const anchor = { chapterId: 'c6', frameX: 8032, frameY: 620 };
  Object.assign(flow.layout[6], anchor);
  Object.assign(flow.layout[0], anchor);
  flow.layout[7] = { x: 4, y: 3, ...anchor, frameY: Infinity };
  const out = clean(flow);
  assert.deepEqual(out.layout[6], flow.layout[6]);
  assert.deepEqual(out.layout[7], { x: 4, y: 3 });
  assert.deepEqual(out.layout[0], example().layout[0]);
  assert.deepEqual(clean(JSON.parse(JSON.stringify(out))), out);
});
