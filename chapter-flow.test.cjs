'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const flow = require('./chapter-flow');
const check = require('./schema');
const node = (id, chapterId, kind = 'dialogue') => ({
  id,
  chapterId,
  kind,
  name: id,
  line: '试试。',
  ending: true,
  pose: '站',
  branches: [],
});
const base = () => ({
  version: 1,
  title: '夜车',
  actor: '苏远',
  actorId: 'su',
  setup: '车站',
  actions: [],
  variables: [{ id: 'trust', name: '信任', initial: 0 }],
  chapters: ['a', 'b', 'c'].map((id) => ({ id, title: id, goal: '' })),
  nodes: [node('start', 'a'), node('light', 'b', 'ending'), node('rain', 'c', 'ending')],
});
test('空章和未接入的卡片可暂存，草稿仍然校验所有去向', () => {
  const p = base();
  assert.match(check(p).join(), /不可达/);
  assert.deepEqual(check(flow.markDraft(p)), []);
  p.nodes = [];
  assert.deepEqual(check(flow.markDraft(p)), []);
  assert.equal(p.flowDraft, true);
  p.chapters[0].routes = [{ id: 'missing', to: 'none' }];
  assert.match(check(p).join(), /目标章节/);
});
test('同一章节允许多个条件和一个默认去向。优先级、入口和去重保留，编译不改作者工程', () => {
  const p = base();
  p.chapters[0].routes = [
    { id: 'a1', to: 'c' },
    { id: 'a2', to: 'b', requires: 'start', gate: { key: 'trust', min: 4 } },
    { id: 'a3', to: 'b', gate: { key: 'trust', min: 8 } },
  ];
  const second = p.chapters[1];
  p.nodes.push(node('last', 'b', 'ending'));
  second.entryId = 'last';
  assert.equal(flow.markDraft(p).flowDraft, true);
  assert.deepEqual(check(p), []);
  const before = JSON.stringify(p);
  const run = flow.compile(p);
  assert.equal(JSON.stringify(p), before);
  assert.deepEqual(check(run), []);
  assert.equal(flow.pairs(p).length, 2);
  const cond = run.nodes.find((n) => n.kind === 'condition');
  assert.deepEqual(
    cond.branches.map((b) => b.to),
    ['last', 'last', 'rain'],
  );
  assert.equal(cond.branches[0].gate.min, 4);
  assert.equal(cond.branches[0].requires, 'start');
  assert.equal(run.nodes[0].branches[0].to, cond.id);
  delete second.entryId;
  p.nodes.pop();
  assert.equal(flow.markDraft(p).flowDraft, undefined);
  assert.deepEqual(check(flow.compile(p)), []);
});
test('真实结局结束，显式节点去向优先，条件未命中有结束后备', () => {
  const p = base();
  p.chapters[0].routes = [{ id: 'a1', to: 'b', gate: { key: 'trust', min: 3 } }];
  p.chapters[1].routes = [{ id: 'b1', to: 'c' }];
  const run = flow.compile(flow.markDraft(p));
  assert.deepEqual(check(run), []);
  assert.equal(run.nodes[1].ending, true);
  assert.equal(run.nodes.find((n) => n.kind === 'condition').branches.length, 2);
  p.nodes[0].ending = false;
  p.nodes[0].branches = [
    {
      id: 'go',
      to: 'rain',
      name: '走',
      example: '走',
      keywords: '走',
      line: '走',
      emotion: '自然',
      actionId: '',
    },
  ];
  assert.equal(flow.compile(p).nodes[0].branches[0].to, 'rain');
  assert.deepEqual([...flow.reachable(p)], ['start', 'rain']);
});
test('防止章节死循环和重复默认出口，检查入口与变量', () => {
  const p = base();
  p.nodes.pop();
  p.nodes[1].kind = 'dialogue';
  p.chapters[0].routes = [{ id: 'next', to: 'b' }];
  p.chapters[1].routes = [{ id: 'again', to: 'a' }];
  assert.match(check(p).join(), /结局/);
  p.chapters[1].routes = [];
  p.chapters[0].routes.push({ id: 'parallel', to: 'c' });
  assert.match(check(p).join(), /默认去向/);
  p.chapters[0].routes[1].gate = { key: 'who', min: 5 };
  p.chapters[1].entryId = 'start';
  assert.match(check(p).join(), /变量不存在/);
  assert.match(check(p).join(), /入口/);
});
test('视频引用、变量赋值与增减均校验类型与范围', () => {
  const p = flow.markDraft(base());
  const n = p.nodes[0];
  n.kind = 'video';
  n.videoId = 'vid_' + '0'.repeat(64);
  n.videoName = '门外.webm';
  assert.deepEqual(check(p), []);
  n.videoId = '123';
  assert.match(check(p).join(), /视频/);
  n.kind = 'variable';
  delete n.videoId;
  delete n.videoName;
  n.setVariable = { key: 'trust', value: 7 };
  assert.deepEqual(check(p), []);
  n.setVariable.delta = -5;
  assert.ok(check(p).length);
  delete n.setVariable.value;
  assert.deepEqual(check(p), []);
  n.setVariable.delta = 12;
  assert.ok(check(p).length);
});
