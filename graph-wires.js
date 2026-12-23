'use strict';
// Geometry is derived from the visible endpoints, never stored as story state.
const GraphWires = (() => {
  const middle = (a, b) => (a + b) / 2;
  function clear(a, b, boxes) {
    const minX = Math.min(a[0], b[0]),
      maxX = Math.max(a[0], b[0]);
    const minY = Math.min(a[1], b[1]),
      maxY = Math.max(a[1], b[1]);
    return !boxes.some(
      (r) => minX < r.x + r.w + 5 && maxX > r.x - 5 && minY < r.y + r.h + 5 && maxY > r.y - 5,
    );
  }
  function rounded(points) {
    const pts = points.filter(([x, y], i) => i === 0 || x !== points[i - 1][0] || y !== points[i - 1][1]);
    let d = 'M' + pts[0].join(' ');
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i],
        [u, v] = pts[i - 1],
        [m, n] = pts[i + 1];
      const r = Math.min(11, Math.hypot(x - u, y - v) / 2, Math.hypot(x - m, y - n) / 2);
      d += ` L${x + Math.sign(u - x) * r} ${y + Math.sign(v - y) * r} Q${x} ${y} ${x + Math.sign(m - x) * r} ${y + Math.sign(n - y) * r}`;
    }
    return d + ' L' + pts.at(-1).join(' ');
  }
  function wire(a, b, boxes, lane = 0, outPoint = null, railHint = null) {
    const x = outPoint ? outPoint.x : a.x + a.w + 10,
      y = outPoint ? outPoint.y : a.y + a.h / 2,
      u = b.x - 14,
      v = b.y + b.h / 2;
    const start = [x, y],
      end = [u, v],
      dx = u - x;
    const nearby = boxes.filter((r) => r.x + r.w >= Math.min(u, x) - 45 && r.x <= Math.max(x, u) + 45);
    const z = middle(x, u);
    if (railHint != null && dx < 20) {
      const p = x + 22 + Math.max(-8, Math.min(8, lane * 10)),
        q = u - 22 - Math.max(-8, Math.min(8, lane * 10));
      const pts = [start, [p, y], [p, railHint], [q, railHint], [q, v], end];
      return {
        d: rounded(pts),
        labels: [
          [middle(p, q), railHint],
          [p, middle(y, railHint)],
          [q, middle(v, railHint)],
        ],
      };
    }
    if (dx > 20 && !lane && clear(start, end, nearby)) {
      const bend = dx * 0.52;
      return {
        d: `M${x} ${y} C${x + bend} ${y} ${u - bend} ${v} ${u} ${v}`,
        labels: [
          [z, middle(y, v)],
          [x + dx * 0.3, y],
          [x + dx * 0.7, v],
        ],
      };
    }
    const fan = Math.max(-11, Math.min(11, lane * 14));
    const p = x + 16 + fan,
      q = u - 15 + fan;
    if (dx > 42 && y !== v && !lane) {
      for (const turn of [z, p, q]) {
        const pts = [start, [turn, y], [turn, v], end];
        if (pts.slice(1).every((t, i) => clear(pts[i], t, nearby)))
          return {
            d: rounded(pts),
            labels: [
              [turn, middle(y, v)],
              [middle(x, turn), y],
              [middle(turn, u), v],
            ],
          };
      }
    }
    const rows = [a.y - 22, a.y + a.h + 22, b.y - 22, b.y + b.h + 22];
    if (y !== v) rows.push(middle(y, v));
    for (const r of nearby) rows.push(r.y - 15, r.y + r.h + 15);
    const candidates = [...new Set(rows.map((t) => t + fan))].sort(
      (m, n) =>
        Math.abs(m - y) + Math.abs(m - v) - Math.abs(n - y) - Math.abs(n - v) ||
        Math.abs(m - middle(y, v)) - Math.abs(n - middle(y, v)) ||
        (lane > 0 ? n - m : m - n),
    );
    let best,
      score = Infinity;
    for (const rail of candidates) {
      if (Math.abs(rail - y) < 12 || Math.abs(rail - v) < 12) continue;
      const pts = [start, [p, y], [p, rail], [q, rail], [q, v], end];
      let cost = 0;
      for (let i = 1; i < pts.length; i++) if (!clear(pts[i - 1], pts[i], nearby)) cost++;
      if (cost < score) {
        best = pts;
        score = cost;
      }
      if (!cost) break;
    }
    if (!best) best = [start, [p, y], [p, a.y - 24], [q, a.y - 24], [q, v], end];
    const rail = best[2][1];
    return {
      d: rounded(best),
      labels: [
        [middle(p, q), rail],
        [p, middle(y, rail)],
        [q, middle(v, rail)],
      ],
    };
  }
  function render({
    project,
    groups,
    positions,
    shapes,
    branchPorts,
    escape: e,
    flagDesc,
    readable = false,
  }) {
    const byChapter = new Map(groups.map((g) => [g.ch.id, g])),
      nodes = new Map(project.nodes.map((n) => [n.id, n]));
    const boxList = shapes.map((o) => o.rect);
    for (const g of groups) boxList.push({ ...g.rect, h: g.open ? 49 : g.rect.h });
    const paths = [],
      tags = [],
      placed = [];
    const colors = {
      flow: '#62cfc1',
      pick: '#c39af8',
      check: '#efb376',
      cross: '#84b2ff',
      finish: '#f38c95',
    };
    const defs = Object.entries(colors)
      .map(
        ([k, c]) =>
          `<marker id="dir-${k}" markerWidth="9" markerHeight="9" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L9 4 L0 8 Z" fill="${c}"/></marker>`,
      )
      .join('');
    const views = new Map();
    for (const n of project.nodes) {
      const src = byChapter.get(n.chapterId || '');
      if (!src?.open) continue;
      const siblings = new Map();
      for (const b of n.branches) siblings.set(b.to, (siblings.get(b.to) || 0) + 1);
      const counts = new Map();
      n.branches.forEach((b, i) => {
        const target = nodes.get(b.to),
          dest = byChapter.get(target?.chapterId || '');
        if (!target || !dest?.open) return;
        const a = positions.get(n.id),
          z = positions.get(b.to);
        const ord = counts.get(b.to) || 0;
        counts.set(b.to, ord + 1);
        const lane = ord - (siblings.get(b.to) - 1) / 2;
        const outPoint = branchPorts?.get(n.id + ':' + i) || null;
        const wireBoxes =
          src === dest
            ? boxList
            : [...boxList, ...groups.filter((g) => g !== src && g !== dest).map((g) => g.rect)];
        let railHint = null;
        if (src !== dest && dest.rect.y >= src.rect.y + src.rect.h + 40 && z.x < a.x) {
          const rowBottom = Math.max(
            src.rect.y + src.rect.h,
            ...groups
              .filter((g) => g.rect.y < dest.rect.y && g.rect.y + g.rect.h > src.rect.y)
              .map((g) => g.rect.y + g.rect.h),
          );
          const corridorBottom = Math.max(rowBottom + 48, dest.rect.y - 230);
          railHint = Math.round((rowBottom + 24 + corridorBottom) / 2) + lane * 16;
        }
        const { d, labels } = wire(a, z, wireBoxes, lane, outPoint, railHint);
        const auto = ['video', 'dialogue', 'variable'].includes(n.kind);
        const tone =
          src !== dest
            ? 'cross'
            : target.kind === 'ending' || (!target.kind && target.ending)
              ? 'finish'
              : n.kind === 'condition'
                ? 'check'
                : auto
                  ? 'flow'
                  : 'pick';
        const guard = flagDesc(b);
        const note = [auto ? '' : b.example, guard].filter(Boolean).join(' · ');
        const title = n.name + ' → ' + target.name + (note ? ' ｜ ' + note : '');
        const attrs = `data-src="${e(n.id)}" data-dst="${e(b.to)}" data-wire-index="${i}"`;
        const ink = colors[tone];
        const key = n.id + ':' + i;
        views.set(key, { n, i, title, auto });
        paths.push(
          `<g class="graphEdge" ${attrs} style="--ink:${ink}"><path class="edgeHalo" d="${d}"/><path class="edgeStroke" d="${d}" data-kind="${auto ? 'prod' : 'story'}" stroke="${ink}" marker-end="url(#dir-${tone})"/><path class="edgeHit" d="${d}"><title>${e(title)}</title></path></g>`,
        );
        if (!note) return;
        // Parallel choices can share a destination. The two labels need separate
        // horizontal rails. For a long edge we can also label the clear end of the rail.
        const candidates = labels.slice();
        if (readable) {
          const start = outPoint?.x ?? a.x + a.w + 10;
          const end = z.x - 14;
          const rail = labels[0][1];
          if (end - start > 284) candidates.push([end - 64, rail], [start + 64, rail]);
          const center = middle(start, end);
          if (lane && end - start > 110) candidates.unshift([center, rail + Math.sign(lane) * 20, true]);
          candidates.push(...labels.map(([x, y]) => [x, y, true]));
        }
        const labelObstacles = boxList.map((r) => ({ x: r.x - 15, y: r.y - 6, w: r.w + 30, h: r.h + 12 }));
        for (const [x, y, brief] of candidates) {
          const width = Math.min(
            brief ? 110 : readable ? 114 : 102,
            Math.max(46, Array.from(note).length * (readable ? 14 : 13) + 18),
          );
          const height = brief ? 30 : readable ? (guard && !auto ? 88 : 62) : guard && !auto ? 40 : 24;
          const rect = { x: x - width / 2, y: y - height / 2, w: width, h: height };
          if (
            labelObstacles.some(
              (r) =>
                rect.x < r.x + r.w &&
                rect.x + width > r.x &&
                rect.y < r.y + r.h &&
                rect.y + height > r.y,
            ) ||
            placed.some(
              (r) =>
                rect.x < r.x + r.w + 8 &&
                rect.x + width > r.x - 8 &&
                rect.y < r.y + r.h + 4 &&
                rect.y + height > r.y - 4,
            )
          )
            continue;
          tags.push(
            `<button type="button" class="edgeName graphLabel${brief ? ' sdBrief' : ''}" ${attrs} ${readable ? 'aria-label' : 'title'}="${e(title)}" style="--ink:${ink};left:${x}px;top:${y}px;max-width:${width}px"><span>${e(auto ? guard : readable && n.timeout ? b.example.replace(/（超时默认）$/, '') : b.example)}</span>${guard && !auto ? '<small>' + e(guard) + '</small>' : ''}</button>`,
          );
          placed.push(rect);
          break;
        }
      });
    }
    return { svg: '<defs>' + defs + '</defs>' + paths.join(''), labels: tags.join(''), views };
  }
  return { wire, render };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = GraphWires;
