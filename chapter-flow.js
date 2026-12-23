'use strict';
// Authored chapters stay independent of the temporary routing nodes used for playback.
(function () {
  const explicitEnd = (n) => n.kind === 'ending' || (!n.kind && n.ending);
  const isExit = (n) => n.ending && !explicitEnd(n);
  const guarded = (r) => !!(r.requires || r.unless || r.gate || r.gates?.length);
  function entries(p) {
    const result = new Map();
    for (const n of p.nodes) if (!result.has(n.chapterId)) result.set(n.chapterId, n);
    const nodes = new Map(p.nodes.map((n) => [n.id, n]));
    for (const c of p.chapters || [])
      if (c.entryId && nodes.get(c.entryId)?.chapterId === c.id) result.set(c.id, nodes.get(c.entryId));
    return result;
  }
  function reachable(p) {
    const seen = new Set(),
      ns = new Map(p.nodes.map((n) => [n.id, n])),
      e = entries(p);
    const chapters = new Map((p.chapters || []).map((c) => [c.id, c]));
    if (p.nodes.length) seen.add(p.nodes[0].id);
    for (const id of seen) {
      const n = ns.get(id);
      if (!n) continue;
      for (const b of n.branches) seen.add(b.to);
      if (isExit(n))
        for (const r of chapters.get(n.chapterId)?.routes || []) {
          const target = e.get(r.to);
          if (target) seen.add(target.id);
        }
    }
    return seen;
  }
  function markDraft(p) {
    const available = reachable(p);
    if (!p.nodes.length || p.nodes.some((n) => !available.has(n.id))) p.flowDraft = true;
    else delete p.flowDraft;
    return p;
  }
  function compile(project) {
    if (!project.chapters?.some((c) => c.routes?.length)) return project;
    const p = JSON.parse(JSON.stringify(project)),
      e = entries(p);
    const ids = new Set(p.nodes.map((n) => n.id));
    let seq = 0;
    const id = () => {
      let key;
      do key = 'flow_route_' + ++seq;
      while (ids.has(key));
      ids.add(key);
      return key;
    };
    const branch = (to, label, i) => ({
      id: 'go_' + i,
      name: label,
      example: label,
      keywords: label.replace(/[,，]/g, ' ').trim() || '继续',
      line: '',
      direct: true,
      emotion: '自然',
      actionId: '',
      to,
    });
    const names = new Map(p.chapters.map((c) => [c.id, c.title]));
    for (const c of p.chapters) {
      const routes = c.routes || [];
      if (!routes.length) continue;
      const endpoints = p.nodes.filter((n) => n.chapterId === c.id && isExit(n));
      if (!endpoints.length) continue;
      const transitions = routes.filter(guarded);
      const fallback = routes.find((r) => !guarded(r));
      if (fallback) transitions.push(fallback);
      let stop;
      function terminal() {
        if (!stop) {
          stop = {
            id: id(),
            kind: 'ending',
            chapterId: c.id,
            pose: endpoints[0].pose,
            name: '本章结束',
            line: '本章结束',
            ending: true,
            branches: [],
          };
          p.nodes.push(stop);
        }
        return stop.id;
      }
      const options = transitions.map((r, i) => ({
        ...branch(e.get(r.to)?.id || terminal(), names.get(r.to) || '下一章', i),
        ...(r.requires ? { requires: r.requires } : {}),
        ...(r.unless ? { unless: r.unless } : {}),
        ...(r.gate ? { gate: r.gate } : {}),
        ...(r.gates?.length ? { gates: r.gates } : {}),
      }));
      if (!fallback) options.push(branch(terminal(), '本章结束', options.length));
      let dest = options[0].to;
      if (options.length > 1) {
        const dispatch = {
          id: id(),
          name: '章节去向',
          line: '章节去向',
          kind: 'condition',
          chapterId: c.id,
          ending: false,
          pose: endpoints[0].pose,
          mode: 'fixed',
          branches: options,
        };
        p.nodes.push(dispatch);
        dest = dispatch.id;
      }
      for (const n of endpoints) {
        const b = branch(dest, n.kind === 'ai' ? '结束交谈' : '继续', 0);
        if (n.kind === 'dialogue') {
          delete b.direct;
          b.line = n.line;
        }
        n.branches = [b];
        n.ending = false;
      }
      delete c.routes;
    }
    return p;
  }
  function pairs(p) {
    const data = new Map(),
      nodes = new Map(p.nodes.map((n) => [n.id, n]));
    const add = (a, b, value) => {
      if (!a || !b || a === b) return;
      const key = a + '|' + b;
      if (!data.has(key)) data.set(key, { from: a, to: b, items: [] });
      data.get(key).items.push(value);
    };
    for (const c of p.chapters || []) for (const r of c.routes || []) add(c.id, r.to, { route: r });
    for (const n of p.nodes)
      for (const b of n.branches) add(n.chapterId, nodes.get(b.to)?.chapterId, { node: n, branch: b });
    return [...data.values()];
  }
  const api = { compile, reachable, markDraft, entries, guarded, isExit, explicitEnd, pairs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ChapterFlow = api;
})();
