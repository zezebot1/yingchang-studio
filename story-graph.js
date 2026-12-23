// The chapter directory owns each scene once. Branches only refer to scene indices.
(function (factory) {
  'use strict';
  const api = factory(typeof module === 'object' && module.exports ? require('./story-runtime.js') : window.StoryRuntime);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.StoryGraph = api;
})(function (runtime) {
  'use strict';

  // Input is a project accepted by checkProject. Rebuild after edits or reordering.
  function build(project) {
    const chapters = project.chapters?.length ? project.chapters : [{ id: '', title: '未分章', goal: '' }];
    const groups = chapters.map(({ id, title, goal }) => ({ id, title, goal, indices: [] }));
    const chapterIndex = new Map(groups.map((g, i) => [g.id, i]));
    const byId = new Map();
    const groupOf = project.nodes.map((node, i) => {
      byId.set(node.id, i);
      const group = chapterIndex.get(node.chapterId ?? '');
      groups[group].indices.push(i);
      return group;
    });
    const incoming = project.nodes.map(() => []);
    const outgoing = project.nodes.map(() => []);
    const edges = [];
    for (const [from, node] of project.nodes.entries()) {
      for (const [k, branch] of node.branches.entries()) {
        const to = byId.get(branch.to);
        const edge = { from, to, k };
        edges.push(edge);
        outgoing[from].push(edge);
        incoming[to].push(edge);
      }
    }
    return { groups, byId, groupOf, incoming, outgoing, edges };
  }

  const normalize = (text) =>
    String(text ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/gu, '');
  function filter(project, graph, query) {
    const q = normalize(query);
    const match = (s) => s && normalize(s).includes(q);
    const number = /^(?:#|第|场|场景)?0*([1-9]\d*)场?$/.exec(q);
    const sceneNo = number ? Number(number[1]) : -1;
    function matches(i) {
      if (i + 1 === sceneNo) return true;
      const n = project.nodes[i];
      if ([n.name, n.line, n.goal, n.facts, n.route, n.id].some(match)) return true;
      return n.branches.some((b) => [b.name, b.example, b.line, b.keywords].some(match));
    }
    const results = [];
    for (const group of graph.groups) {
      const whole = !q || match(group.title);
      const indices = whole ? group.indices.slice() : group.indices.filter(matches);
      if (whole || indices.length) results.push({ ...group, indices });
    }
    return results;
  }

  // Breadth-first traversal keeps one shortest trail per ending. A lower score
  // can open the fallback on an automatic condition, so probe both directions.
  function routeReport(p, withTalk, probe) {
    // Remember only scenes a gate refers to, and only track variables actually
    // read by gates so multi-chapter scripts with 6-10 stats stay fast and exact.
    const transport = runtime.transport();
    const flags = new Map(),
      histories = new WeakMap();
    const gatedVars = new Set();
    const collectGates = (obj) => {
      if (!obj) return;
      if (obj.gate?.key) gatedVars.add(obj.gate.key);
      if (Array.isArray(obj.gates)) for (const g of obj.gates) if (g?.key) gatedVars.add(g.key);
    };
    for (const n of p.nodes)
      for (const b of n.branches) {
        if (b.requires && !flags.has(b.requires)) flags.set(b.requires, 1n << BigInt(flags.size));
        if (b.unless && !flags.has(b.unless)) flags.set(b.unless, 1n << BigInt(flags.size));
        collectGates(b);
      }
    for (const ch of p.chapters || []) for (const r of ch.routes || []) collectGates(r);
    if (probe) {
      probe.arrivals = new Map();
      probe.exits = new Set();
      probe.blocked = new Map();
    }
    const variables = p.variables || [],
      lookup = new Map(variables.map((v, i) => [v.id, i])),
      gatedIndices = variables.flatMap((v, i) => (gatedVars.has(v.id) ? [i] : [])),
      nodes = new Map(p.nodes.map((n) => [n.id, n]));
    const queue = [],
      seen = new Set(),
      found = new Map();
    let steps = 0,
      full = true;
    function add(id, values, prev, name) {
      if (queue.length >= 60000) {
        full = false;
        return;
      }
      const mask = (histories.get(prev) || 0n) | (flags.get(id) || 0n);
      const tracked = gatedIndices.map((idx) => values[idx]).join(',');
      const sig = id + ':' + tracked + ':' + mask.toString(16);
      if (seen.has(sig)) return;
      seen.add(sig);
      const step = { id, values, prev, name };
      histories.set(step, mask);
      if (probe && !probe.arrivals.has(id)) probe.arrivals.set(id, step);
      queue.push(step);
    }
    function change(values, effect) {
      const list = Array.isArray(effect) ? effect : effect ? [effect] : [];
      if (!list.length) return values;
      return runtime.next(
        values,
        list.map((ef) => ({ ...ef, key: lookup.get(ef.key) })),
      );
    }
    add(
      p.nodes[0].id,
      variables.map((v) => v.initial),
      null,
      null,
    );
    explore: for (const at of queue) {
      const n = nodes.get(at.id);
      if (n.ending) {
        if (!found.has(n.id)) found.set(n.id, at);
        continue;
      }
      steps += n.branches.length;
      if (steps > 180000) {
        full = false;
        break explore;
      }
      const gateOpen = (g) => {
        const val = at.values[lookup.get(g.key)];
        return val >= g.min && (g.max == null || val <= g.max);
      };
      const open = (b) =>
        (!b.requires || !!(histories.get(at) & (flags.get(b.requires) || 0n))) &&
        (!b.unless || !(histories.get(at) & (flags.get(b.unless) || 0n))) &&
        (!b.gate || gateOpen(b.gate)) &&
        (!b.gates || b.gates.every(gateOpen));
      const automatic = transport.automatic(n);
      const exits = automatic
        ? [n.branches[transport.select(n.branches, open)]].filter(Boolean)
        : n.branches.filter(open);
      if (probe && !exits.length && !probe.blocked.has(n.id)) probe.blocked.set(n.id, at);
      for (const b of exits) {
        if (probe) probe.exits.add(b);
        const effs = [...(b.effect ? [b.effect] : []), ...(b.effects || [])];
        add(b.to, change(at.values, effs), at, b.name);
      }
      if (withTalk && !automatic && n.mode === 'free' && n.pulse) {
        for (const delta of [1, -1]) {
          add(n.id, change(at.values, { key: n.pulse, delta }), at,
            '即兴 · ' + variables[lookup.get(n.pulse)].name + (delta > 0 ? ' +1' : ' −1'));
        }
      }
    }
    return { found, full };
  }

  return { build, filter, routeReport };
});
