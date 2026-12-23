'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { preview } = require('./action-catalog.js');
const check = require('./schema.js');
const story = require('./story.json');

const base = { id: 'nod_1', label: '轻轻点头' };
const full = { ...base, from: '窗边', to: '窗边', shot: 'face', ms: 1200, use: 'gesture' };
const catalog = (raw, project = story) => preview(raw, project, '窗边');

test('动作数组、运行工程和备份可作为对象或 JSON 导入，浏览器与 Node 输出一致', () => {
  const context = vm.createContext({ window: {} });
  for (const file of ['schema.js', 'motion-library.js', 'action-catalog.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
  const expected = { items: [full], skipped: 0 };
  const actions = [base];
  for (const shape of [actions, { actions, title: '工程' }, { project: { actions }, source: '原稿' }]) {
    for (const raw of [shape, '\uFEFF ' + JSON.stringify(shape) + '\n']) {
      assert.deepEqual(catalog(raw), expected);
      const result = context.window.ActionCatalog.preview(raw, story, '窗边');
      assert.deepEqual(JSON.parse(JSON.stringify(result)), expected);
    }
  }
});

test('仅保留白名单字段和显式用途，不读取原型链或改写输入与当前工程', () => {
  const raw = JSON.parse(
    '[{"id":"wave","label":"挥手","from":"门外","ms":850,"shot":"keep","use":"plot","token":"不应保留","__proto__":{"x":1}}]',
  );
  const before = structuredClone(raw);
  const project = structuredClone(story);
  const { items } = catalog(raw, project);
  assert.deepEqual(items, [
    { id: 'wave', label: '挥手', from: '门外', to: '门外', shot: 'keep', ms: 850, use: 'plot' },
  ]);
  assert.deepEqual(check({ ...project, actions: [...project.actions, ...items] }), []);
  items[0].label = '新名字';
  assert.deepEqual(raw, before);
  assert.deepEqual(project, story);
  const inherited = Object.assign(Object.create({ use: 'plot', from: '门口', ms: 900 }), base);
  assert.deepEqual(catalog([inherited]).items[0], full);
  assert.throws(() => catalog([Object.create(base)]), /编号/);
});

test('未分类的旧动作按姿态、镜头和名称保守识别，作者的用途标记优先', () => {
  const { items } = catalog([
    base,
    { id: 'nod_move', label: '点头', to: '门边' },
    { id: 'unknown', label: '反应镜头' },
    { id: 'press', label: '微笑着按下播放键' },
    { id: 'keep', label: '点头', shot: 'keep' },
    { id: 'act', label: '动作一', use: 'gesture' },
    { id: 'preview_only', label: '点头', use: 'preview' },
    { id: 'plot_only', label: '点头', use: 'plot' },
  ]);
  assert.deepEqual(
    items.map((a) => a.use),
    ['gesture', 'plot', 'plot', 'plot', 'plot', 'gesture', 'preview', 'plot'],
  );
  assert.equal(items[1].from, '窗边');
  assert.equal(items[1].to, '门边');
});

test('跳过当前工程已有编号，整批重导不覆盖原数据，文件内部重号须由用户消除', () => {
  const existing = story.actions[0];
  const changed = { ...existing, label: '不应覆盖' };
  assert.deepEqual(catalog([changed, base]), { items: [full], skipped: 1 });
  assert.deepEqual(catalog({ project: story }), { items: [], skipped: story.actions.length });
  assert.notEqual(existing.label, changed.label);
  for (const row of [base, changed])
    assert.throws(() => catalog([row, { ...row, label: '重号' }]), /第 2 项.*编号.*重复/);
});

test('拒绝无效 JSON、错误结构、空列表和非对象条目', () => {
  for (const raw of ['', ' ', '{', 'id,label\nnod,点头']) assert.throws(() => catalog(raw), /JSON/);
  for (const raw of [null, true, 7, {}, { project: {} }, { actions: 'x' }, { project: { actions: {} } }])
    assert.throws(() => catalog(raw), /数组/);
  assert.throws(() => catalog([]), /为空|至少/);
  for (const row of [null, 0, 'abc', [], undefined])
    assert.throws(() => catalog([base, row]), /第 2 项.*对象/);
  assert.throws(() => catalog([base], {}), /当前工程/);
});

test('缺少编号或名称、类型错误、时长越界和姿态冲突都会指出原文件中的位置', () => {
  const existing = story.actions[0];
  for (const [field, invalid, pattern] of [
    ['id', [undefined, '', '中文', 'invalid id', 'a'.repeat(301), 2, null], /编号/],
    ['label', [undefined, ' ', '字'.repeat(301), {}, false], /名称/],
    ['from', [null, 7, ''], /姿态/],
    ['to', [null, ' ', []], /姿态/],
    ['ms', [0, 299, 12001, '800', 400.5, null], /时长/],
    ['shot', [null, 'invalid', ''], /镜头/],
    ['use', [null, '', 'Gesture', 'other'], /用途/],
  ]) {
    for (const value of invalid) {
      const row = { ...base, [field]: value };
      if (value === undefined) delete row[field];
      assert.throws(
        () => catalog([existing, row]),
        (err) => {
          assert.match(err.message, /第 2 项/);
          assert.match(err.message, pattern);
          return true;
        },
      );
    }
  }
  for (const use of ['gesture', 'preview'])
    assert.throws(() => catalog([{ ...base, use, to: '门外' }]), /起止姿态必须一致/);
  for (const ms of [300, 12000]) assert.equal(catalog([{ ...base, ms }]).items[0].ms, ms);
});

test('文件最多 2000 项，工程容量按去除已有编号后的新增数量计算', () => {
  const actions = Array.from({ length: 2000 }, (_, i) => ({ ...full, id: 'action_' + i }));
  assert.equal(catalog(actions, { actions: [] }).items.length, 2000);
  assert.throws(() => catalog([...actions, base], { actions: [] }), /2000/);
  assert.deepEqual(catalog([actions[0], base], { actions: actions.slice(0, -1) }), {
    items: [full],
    skipped: 1,
  });
  assert.deepEqual(catalog(actions, { actions }), { items: [], skipped: 2000 });
  assert.throws(() => catalog([actions[0], base], { actions }), /2000/);
});
