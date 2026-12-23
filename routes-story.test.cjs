'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const story = require('./routes-story.json');
const original = require('./season-story.json');
const check = require('./schema.js');
const nodes = new Map(story.nodes.map((n) => [n.id, n]));

// 独立按 JSON 推演。只使用预写分支的状态变化，不依赖模型、引擎或编辑器。
const start = {
  node: story.nodes[0],
  visited: [],
  values: Object.fromEntries(story.variables.map((v) => [v.id, v.initial])),
};
function open({ node, visited, values }) {
  return node.branches.filter(
    (b) => (!b.requires || visited.includes(b.requires)) && (!b.gate || values[b.gate.key] >= b.gate.min),
  );
}
function move(state, choice) {
  const b = open(state).find((item) => item.id === choice);
  assert.ok(b, state.node.name + ' 没有开放 ' + choice);
  const values = { ...state.values };
  if (b.effect) {
    const { key, delta } = b.effect;
    values[key] = Math.max(0, Math.min(10, values[key] + delta));
  }
  return { node: nodes.get(b.to), visited: [...state.visited, state.node.id], values };
}
const walk = (...choices) => choices.reduce(move, start);
const choicesAt = (state) => open(state).map((b) => b.id);

test('独立多线工程沿用林岚与原动作，三章各有公共场和至少两条支线，开场立即分流', () => {
  assert.deepEqual(check(story), []);
  assert.equal(story.title, '第七秒 · 多线版');
  assert.equal(original.chapters.length, 6);
  assert.equal(story.actorId, original.actorId);
  assert.equal(story.actor, original.actor);
  assert.deepEqual(story.actions, original.actions);
  assert.equal(story.chapters.length, 3);
  assert.equal(nodes.size, 21);
  for (const c of story.chapters) {
    const scenes = story.nodes.filter((n) => n.chapterId === c.id);
    assert.ok(
      scenes.some((n) => !n.route && !n.ending),
      c.title,
    );
    const routes = new Set(scenes.filter((n) => n.route && !n.ending).map((n) => n.route));
    assert.ok(routes.size >= 2, c.title);
  }
  assert.deepEqual(
    open(start).map((b) => nodes.get(b.to).route),
    ['照片线', '录音线'],
  );
  assert.ok(open(start).every((b) => nodes.get(b.to).chapterId === start.node.chapterId));
  for (const n of story.nodes) {
    if (!n.ending)
      assert.ok(
        n.branches.some((b) => !b.requires && !b.gate),
        n.id,
      );
    if (['guided', 'free'].includes(n.mode)) assert.ok(n.goal && n.facts, n.id);
    for (const b of n.branches) {
      const matched = n.branches.filter((other) =>
        other.keywords.split(/[,，]/).some((word) => b.example.includes(word)),
      );
      assert.deepEqual(
        matched.map((item) => item.id),
        [b.id],
        n.name + ' 的示例台词应只命中自己的分支',
      );
    }
  }
});

test('穷举每个本地选择，所有场景、分支、结局都可达，每一局每章只能走一条支线', () => {
  const seen = new Set();
  const exits = new Set();
  const endings = new Map();
  function visit(state) {
    const { node, visited } = state;
    assert.ok(!visited.includes(node.id), '意外循环 ' + node.id);
    seen.add(node.id);
    if (node.ending) {
      endings.set(node.id, (endings.get(node.id) || 0) + 1);
      const path = [...visited, node.id].map((id) => nodes.get(id));
      for (const c of story.chapters) {
        const routes = new Set(path.filter((n) => n.chapterId === c.id && n.route).map((n) => n.route));
        assert.ok(routes.size <= 1, c.title + ' 出现不应共存的经历 ' + [...routes].join('、'));
      }
      return;
    }
    const options = open(state);
    assert.ok(options.length, node.name + ' 没有可走的分支');
    for (const b of options) {
      exits.add(b);
      visit(move(state, b.id));
    }
  }
  visit(start);
  assert.deepEqual(seen, new Set(nodes.keys()));
  assert.deepEqual(exits, new Set(story.nodes.flatMap((n) => n.branches)));
  assert.deepEqual(Object.fromEntries(endings), { crossing: 32, post: 32, drawer: 3, photo_finish: 1 });
});

test('第一章两线在捎话处汇合，相同信任开放不同证物，着急掰照片会失去揭开折边的机会', () => {
  const photo = walk('photo', 'slow', 'rest', 'recall');
  const tape = walk('tape', 'answer', 'awake', 'recall');
  const rushed = walk('photo', 'insist', 'rest', 'recall');
  for (const state of [photo, tape, rushed]) {
    assert.equal(state.visited.at(-1), 'rules');
    assert.equal(state.node.id, 'night_call');
  }
  assert.equal(photo.values.trust, 5);
  assert.deepEqual(photo.values, tape.values);
  assert.deepEqual(choicesAt(photo), ['unfold', 'my_words']);
  assert.deepEqual(choicesAt(tape), ['wait_answer', 'my_words']);
  assert.deepEqual(photo.visited, rushed.visited);
  assert.equal(rushed.values.trust, 2);
  assert.deepEqual(choicesAt(rushed), ['my_words']);
});

test('第二章汇合后，敲过暗号且信任足够可提前告别，只有亲眼认出两架相机才有机会约好互拍', () => {
  const photo = ['photo', 'slow', 'rest', 'recall', 'unfold'];
  const tape = ['tape', 'answer', 'awake', 'recall', 'wait_answer', 'child', 'heard'];
  const low = ['tape', 'brush', 'awake', 'recall', 'wait_answer', 'child', 'heard'];
  const words = ['photo', 'slow', 'rest', 'recall', 'my_words', 'eggs'];
  for (const path of [[...photo, 'notice', 'sit'], tape, low, words])
    assert.equal(walk(...path).node.id, 'after_click');
  assert.equal(walk(...tape, 'signal').node.id, 'drawer');
  assert.deepEqual(choicesAt(walk(...low)), ['ask']);
  assert.deepEqual(choicesAt(walk(...words)), ['ask']);
  const highPhoto = walk(...photo, 'notice', 'sit', 'ask');
  assert.equal(highPhoto.values.trust, 6);
  assert.equal(move(move(highPhoto, 'portrait'), 'seven').node.id, 'photo_finish');
  for (const path of [words, tape, [...photo, 'settle', 'sit']])
    assert.deepEqual(choicesAt(walk(...path, 'ask')), ['walk', 'write']);
});

test('从第一章直接谈明天，无需核对往事也能送站或写家书', () => {
  const short = ['photo', 'insist', 'rest', 'tomorrow_only'];
  const morning = walk(...short);
  assert.equal(morning.node.chapterId, 'departure');
  assert.ok(morning.visited.every((id) => nodes.get(id).chapterId === 'rain'));
  assert.equal(walk(...short, 'walk', 'hug').node.id, 'crossing');
  assert.equal(walk(...short, 'write', 'boss').node.id, 'post');
});

test('可达性推演区分同信任值但到访经历不同的玩家，覆盖每条边', () => {
  const p = require('./routes-story.json'),
    probe = {};
  const result = require('./story-graph.js').routeReport(p, false, probe);
  assert.equal(result.full, true);
  assert.equal(probe.arrivals.size, p.nodes.length);
  for (const n of p.nodes) for (const b of n.branches) assert.ok(probe.exits.has(b), n.name + ' → ' + b.name);
  assert.equal(result.found.size, 4);
});
