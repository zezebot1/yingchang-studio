'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const graph = require('./graph-wires');
const check = require('./schema');
const flow = require('./chapter-flow');
const { prepare, allowed, next } = require('./story-runtime');
const rect = (x, y) => ({ x, y, w: 190, h: 80 });
test('同层、回边、自环和中间有障碍物的长边都在输入端落笔', () => {
  const a = rect(0, 20),
    b = rect(300, 20),
    c = rect(600, 20);
  for (const [start, end] of [
    [a, b],
    [a, c],
    [c, b],
    [b, b],
    [b, rect(300, 180)],
  ]) {
    const { d } = graph.wire(start, end, [a, b, c]);
    assert.ok(!/NaN|undefined|Infinity/.test(d));
    assert.ok(d.startsWith('M' + (start.x + 200) + ' ' + (start.y + 40)));
    assert.ok(d.endsWith(end.x - 14 + ' ' + (end.y + 40)));
    if (start !== a || end !== b) assert.ok(d.includes('Q'));
  }
  const straight = graph.wire(a, b, [a, b, c]);
  assert.match(straight.d, /C/);
  assert.notEqual(graph.wire(a, b, [a, b, c], -0.5).d, graph.wire(a, b, [a, b, c], 0.5).d);
});
test('14 章有向图中，每个选项保留独立出口和状态，多路合流和提前结束均可达', () => {
  const p = {
    version: 1,
    title: '长篇回归',
    actor: '林岚',
    actorId: 'lead',
    setup: '旅行',
    actions: [],
    chapters: [],
    nodes: [],
    variables: [{ id: 'trust', name: '信任', initial: 0 }],
  };
  const shapes = [],
    positions = new Map(),
    groups = [];
  for (let ch = 0; ch < 14; ch++) {
    const chapter = { id: 'chapter_' + ch, title: '第 ' + (ch + 1) + ' 站', goal: '' };
    groups.push({ open: true, ch: chapter, rect: { x: 0, y: ch * 600, w: 1700, h: 520 } });
    p.chapters.push(chapter);
    const id = (i) => 'stage_' + ch + '_' + i;
    const add = (i, col, row, kind, routes) => {
      const n = {
        id: id(i),
        name: '场景' + i,
        line: '你决定怎么办？',
        kind,
        pose: '桌前',
        chapterId: chapter.id,
        ending: !routes.length,
        branches: routes.map(([to, extra], j) => ({
          id: 'exit_' + j,
          name: '选择' + j,
          example: '选择' + j,
          keywords: '选择' + j,
          line: '',
          direct: true,
          emotion: '平静',
          actionId: '',
          to: typeof to === 'string' ? to : id(to),
          ...extra,
        })),
      };
      const box = rect(40 + col * 328, ch * 600 + 82 + row * 144);
      p.nodes.push(n);
      positions.set(n.id, box);
      shapes.push({ n, rect: box });
    };
    add(0, 0, 1, 'choice', [[1, { effect: { key: 'trust', delta: 1 } }], [1], [2], [3]]);
    add(1, 1, 0, 'choice', [[4], [2]]);
    add(2, 1, 1, 'choice', [[4], [3]]);
    add(3, 1, 2, 'ending', []);
    add(4, 2, 1, 'ai', [[4], [5], [6]]);
    add(5, 3, 0, 'condition', [[7, { requires: id(1), gate: { key: 'trust', min: 1 } }], [4]]);
    add(6, 3, 2, 'ending', []);
    add(7, 4, 0, 'choice', [[8], [9]]);
    add(8, 5, 0, 'ending', []);
    add(9, 5, 1, ch === 13 ? 'ending' : 'choice', ch === 13 ? [] : [['stage_' + (ch + 1) + '_0']]);
  }
  assert.deepEqual(check(p), []);
  assert.equal(flow.reachable(p).size, 140);
  const script = prepare(p, flow);
  const visits = new Set([p.nodes[1].id]);
  const [yes, no] = script.nodes[0].branches;
  assert.equal(yes.to, no.to);
  const gate = script.nodes[5].branches[0];
  assert.ok(allowed(gate, next({ trust: 0 }, yes.effect), visits));
  assert.ok(!allowed(gate, next({ trust: 0 }, no.effect), visits));
  assert.ok(!allowed(gate, next({ trust: 0 }, yes.effect), new Set()));
  const rendered = graph.render({ project: p, groups, positions, shapes, escape: String, flagDesc: () => '' });
  assert.equal(rendered.views.size, 223);
  assert.equal(rendered.svg.match(/class="edgeStroke"/g).length, 223);
  assert.doesNotMatch(rendered.svg, /NaN|undefined|Infinity/);
  assert.equal(p.nodes.filter((n) => n.ending).length, 43);
});
