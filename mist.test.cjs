const test = require('node:test');
const assert = require('node:assert/strict');
const runtime = require('./story-runtime.js');
const { project } = require('./mist-harbor.js')(new Proxy({}, { get: () => true }));
test('雾港末班电 · 从开场实际判断条件，每条路线与全部结局都可到达', () => {
  const { automatic, select } = runtime.transport();
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const branches = project.nodes.flatMap((n) => n.branches);
  const checks = new Set(branches.map((b) => b.requires).filter(Boolean));
  const visitedStates = new Set(),
    reached = new Set(),
    taken = new Set();
  const queue = [
    {
      id: project.nodes[0].id,
      world: Object.fromEntries(project.variables.map((v) => [v.id, v.initial])),
      visited: new Set(),
    },
  ];
  for (const { id, world, visited } of queue) {
    const key = JSON.stringify([id, world, [...visited].sort()]);
    if (visitedStates.has(key)) continue;
    visitedStates.add(key);
    const n = nodes.get(id);
    assert.ok(n, id);
    reached.add(id);
    if (n.ending) continue;
    const canTake = (b) => runtime.allowed(b, world, visited);
    const exits = automatic(n)
      ? [n.branches[select(n.branches, canTake)]].filter(Boolean)
      : n.branches.filter(canTake);
    assert.ok(exits.length, '出现死路 ' + key);
    for (const b of exits) {
      taken.add(b.id);
      const seen = new Set(visited);
      if (checks.has(id)) seen.add(id);
      queue.push({ id: b.to, world: runtime.next(world, b.effect), visited: seen });
    }
  }
  assert.equal(project.chapters.length, 4);
  assert.equal(reached.size, 49);
  assert.equal([...reached].filter((id) => nodes.get(id).ending).length, 11);
  assert.deepEqual(
    branches.filter((b) => !taken.has(b.id)),
    [],
  );
  assert.equal(taken.size, 65);
});
