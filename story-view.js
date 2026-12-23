'use strict';
// Chapter ownership and branch adjacency are separate indexes over the same scenes.
let storyIndex,
  routeMap = false;
const foldedChapters = new Set();
function rows(resetScroll = false) {
  const el = $('#results'),
    at = resetScroll ? 0 : el.scrollTop;
  const searching = !!query.trim(),
    groups = StoryGraph.filter(project, storyIndex, query);
  const numbered = chaptersOf(project).length > 0,
    groupIds = new Map(storyIndex.groups.map((g, j) => [g.id, j]));
  const expanded = storyIndex.groups.every((g) => !foldedChapters.has(g.id));
  const count = groups.reduce((sum, g) => sum + g.indices.length, 0);
  const top = searching
    ? `<div class="dirInfo">找到 ${count} 场</div>`
    : `<div class="dirInfo"><span>${numbered ? '章节目录' : '场景目录'}</span>${numbered ? button('toggleChapters', expanded ? '全部收起' : '全部展开', '', 'toggleAll') : button('chapters', '划分章节', '', 'toggleAll')}</div>`;
  el.innerHTML =
    top +
    (groups
      .map((g) => {
        const j = groupIds.get(g.id),
          open = searching || !foldedChapters.has(g.id);
        const name = numbered
          ? `<div class="groupHeading ${storyIndex.groupOf[active] === j ? 'isHere' : ''}">
      ${searching ? icon('down', 14) : glyph('foldChapter', open ? 'down' : 'next', (open ? '收起' : '展开') + '第' + (j + 1) + '章', 'chapterFold', `data-index="${j}" aria-expanded="${open}"`)}
      <button class="chapterJump" data-cmd="scope" data-index="${j}" title="${esc(g.title)}"><span>${pad(j + 1)}</span><b>${esc(g.title)}</b><small>${g.indices.length}</small></button></div>`
          : '';
        const scenes = g.indices
          .map((i) => {
            const n = project.nodes[i],
              type = getKind(i);
            const hint = n.ending ? '结局' : freeNode(n) ? freedom[modeOf(n)] : i === 0 ? '开场' : '固定演出';
            return `<button class="sceneItem ${active === i ? 'current' : ''} ${type}" data-cmd="select" data-index="${i}" ${active === i ? 'aria-current="true"' : ''} title="${esc([n.name, n.route, hint].filter(Boolean).join(' · '))}"><span>${pad(i + 1)}</span><b>${esc(n.name)}</b>${n.route ? `<i class="routeDot" style="--line-accent:${routeColor(i)}" aria-label="${esc(n.route)}"></i>` : icon(!i ? 'start' : n.ending ? 'end' : freeNode(n) ? 'magic' : 'film', 14)}</button>`;
          })
          .join('');
        return `<section class="outlineGroup" data-group="${j}">${name}<div class="groupScenes" ${open ? '' : 'hidden'}>${scenes || `<button class="emptyAct" data-cmd="chapterEdit" data-index="${j}">分配场景</button>`}</div></section>`;
      })
      .join('') || '<p>未找到相关场景</p>');
  el.scrollTop = at;
}

function toggleGroup(j) {
  const groups = storyIndex.groups;
  if (!Number.isInteger(j)) {
    if (groups.some((g) => foldedChapters.has(g.id))) foldedChapters.clear();
    else for (const g of groups) foldedChapters.add(g.id);
  } else {
    const id = groups[j].id;
    if (foldedChapters.has(id)) foldedChapters.delete(id);
    else foldedChapters.add(id);
  }
  rows();
}
function connections(i, arriving, crossOnly = false) {
  const list = (arriving ? storyIndex.incoming : storyIndex.outgoing)[i];
  const others = new Map();
  for (const edge of list) {
    const j = arriving ? edge.from : edge.to;
    if (crossOnly && storyIndex.groupOf[j] === storyIndex.groupOf[i]) continue;
    if (!others.has(j)) others.set(j, []);
    others.get(j).push(project.nodes[edge.from].branches[edge.k]);
  }
  return [...others].map(([j, branches]) => {
    const n = project.nodes[j];
    const label =
      (arriving ? '来自' : '前往') +
      ' ' +
      [currentAct(n)?.title, n.name].filter(Boolean).join(' / ') +
      ' · ' +
      branches.map((b) => b.name).join('、');
    return `<button class="sceneJump" data-cmd="jumpScene" data-index="${j}" title="${esc(label)}" aria-label="${esc(label)}">${arriving ? icon('back', 13) : ''}<em>${pad(j + 1)}</em><span>${esc(n.name)}</span>${arriving ? '' : icon('arrow', 13)}</button>`;
  });
}
function relatedScenes(i = active, crossOnly = false) {
  const origins = connections(i, true, crossOnly),
    destinations = connections(i, false, crossOnly);
  return `<div class="routeLinks">${origins.length ? `<div><small>来自</small><div>${origins.join('')}</div></div>` : ''}${destinations.length ? `<div><small>前往</small><div>${destinations.join('')}</div></div>` : ''}</div>`;
}
function sceneContext() {
  const group = storyIndex.groupOf[active],
    g = storyIndex.groups[group];
  const focused = !!chapterScope;
  $('#space').classList.toggle('singleChapter', focused);
  $('#space').classList.toggle('rowLayout', chapterRow() && !routeMap);
  $('#space').classList.toggle('hasRoutes', routeMap);
  $('#scopeGoal').hidden = !focused;
  $('#scopeGoal').innerHTML = focused
    ? `<button data-cmd="chapterEdit" data-index="${group}" title="${esc(g.goal || '点击编辑章节目标')}"><strong>${icon('script', 15)}本章目标</strong><span>${esc(g.goal || '为本章添加目标')}</span>${icon('next', 14)}</button>`
    : '';
  const layout = $('.graphHead .layout');
  layout.innerHTML = icon(focused ? 'tree' : 'align', 15) + (focused ? '查看全剧' : '按章排列');
  layout.dataset.cmd = focused ? 'allCh' : 'layout';
  layout.setAttribute('aria-label', focused ? '查看全剧' : '按章排列');
  layout.title = focused ? '查看全剧分支和章间连接' : '清除手动位置，按章节重新排列，可撤销';
  $('.graphStats').textContent =
    (chaptersOf(project).length ? chaptersOf(project).length + ' 章　' : '') +
    project.nodes.length +
    ' 场　' +
    storyIndex.edges.length +
    ' 分支';
  $('.zoomBar [data-cmd="pointer"]').title = focused ? '选择场景，拖动端口连接分支' : '选择并拖动场景';
}
const chapterRow = () => !!chapterScope || !chaptersOf(project).length;
const stackedMap = () => vertical() && (routeMap || !chapterRow());
// Rank within each chapter using actual links, ignoring back-edges when a route loops.
function arrangeRoutes() {
  const pts = [],
    phone = stackedMap();
  let offset = 0;
  for (const g of storyIndex.groups) {
    if (!g.indices.length) continue;
    const members = new Set(g.indices),
      seen = new Set(),
      finished = [];
    function visit(i) {
      if (seen.has(i)) return;
      seen.add(i);
      for (const e of storyIndex.outgoing[i]) if (members.has(e.to)) visit(e.to);
      finished.push(i);
    }
    for (const i of g.indices) visit(i);
    const rank = new Map(),
      columns = [];
    for (const i of finished.reverse()) {
      let k = 0;
      for (const e of storyIndex.incoming[i]) if (rank.has(e.from)) k = Math.max(k, rank.get(e.from) + 1);
      rank.set(i, k);
    }
    for (const i of g.indices) (columns[rank.get(i)] ??= []).push(i);
    const lanes = new Map();
    for (const i of g.indices) {
      const lane = project.nodes[i].route;
      if (lane && !lanes.has(lane)) lanes.set(lane, lanes.size);
    }
    for (const [k, nodes] of columns.entries()) {
      const order = (i) => lanes.get(project.nodes[i].route) ?? -1;
      nodes.sort((a, b) => order(a) - order(b));
      const aligned = nodes.every((i) => order(i) >= 0) && new Set(nodes.map(order)).size === nodes.length;
      nodes.forEach((i, j) => {
        const p = book.positions[project.nodes[i].id];
        const side = aligned ? order(i) - (lanes.size - 1) / 2 : j - (nodes.length - 1) / 2;
        pts[i] =
          !chapterScope && Number.isFinite(p?.x) && Number.isFinite(p?.y)
            ? { x: p.x, y: p.y }
            : phone
              ? { x: side * 250, y: (offset + k) * 284 }
              : { x: (offset + k) * DX, y: side * 252 };
      });
    }
    if (!chapterScope) offset += columns.length;
  }
  return pts;
}
function arrangeMap() {
  if (routeMap) return arrangeRoutes();
  const pts = [],
    row = chapterRow(),
    phone = stackedMap();
  let column = 0;
  for (const g of storyIndex.groups) {
    if (!g.indices.length) continue;
    g.indices.forEach((i, j) => {
      const id = project.nodes[i].id,
        p = book.positions[id];
      const offset = j - (g.indices.length - 1) / 2;
      pts[i] =
        !chapterScope && Number.isFinite(p?.x) && Number.isFinite(p?.y)
          ? { x: p.x, y: p.y }
          : row
            ? { x: j * DX, y: 0 }
            : phone
              ? { x: offset * 258, y: column * 300 }
              : { x: column * DX, y: offset * DY };
    });
    column++;
  }
  return pts;
}

function groupDecorations() {
  if (chapterScope) {
    const current = storyIndex.groups[storyIndex.groupOf[active]];
    return current.indices
      .map((i) => {
        const { x, y } = positions[i],
          links = connections(i, true, true).concat(connections(i, false, true));
        if (!links.length) return '';
        if (routeMap && vertical())
          return `<div class="crossScene hop" style="left:${x + CW - 93}px;top:${y + CH - 5}px"><button data-cmd="moreLinks" data-index="${i}">${icon('route', 14)}跨章 ${links.length}</button></div>`;
        return `<div class="crossScene" style="left:${x}px;top:${y + CH + 15}px">${links.slice(0, 2).join('')}${links.length > 2 ? `<button data-cmd="moreLinks" data-index="${i}" title="查看全部跨章连接">+${links.length - 2}</button>` : ''}</div>`;
      })
      .join('');
  }
  if (Object.keys(book.positions).length || !chaptersOf(project).length) return '';
  const top = Math.min(...positions.map((p) => p.y));
  return storyIndex.groups
    .map((g, j) => {
      if (!g.indices.length) return '';
      const pt = positions[g.indices[0]];
      const x = stackedMap() ? 0 : pt.x,
        y = (stackedMap() ? pt.y : top) - 46;
      return `<button data-cmd="scope" data-index="${j}" class="laneTitle ${storyIndex.groupOf[active] === j ? 'isHere' : ''}" style="left:${x}px;top:${y}px" title="${esc(g.title)}"><span>${pad(j + 1)}</span><b>${esc(g.title)}</b>${icon('next', 14)}</button>`;
    })
    .join('');
}

// All paths refer to authored branch IDs. Multiple choices may converge on the same target.
function connector(p, q, alongY, offset, detour, bound) {
  // Work in a coordinate system with the travel axis first, then transpose for vertical paths.
  const point = (u, v) => (alongY ? `${v} ${u}` : `${u} ${v}`);
  const start = alongY ? p.y : p.x,
    end = alongY ? q.y : q.x;
  const span = alongY ? CH : CW,
    side = alongY ? CW : CH;
  const a = (alongY ? p.x : p.y) + side / 2,
    b = (alongY ? q.x : q.y) + side / 2;
  const x = start + span,
    distance = end - x;
  let d,
    u = (x + end) / 2,
    v = (a + b) / 2 + offset;
  if (!detour && distance > 8) {
    const bend = distance * 0.48,
      shift = (offset * 4) / 3;
    d = `M${point(x, a)} C${point(x + bend, a + shift)} ${point(end - bend, b + shift)} ${point(end, b)}`;
  } else {
    v = Math.min(a - side / 2, b - side / 2, bound) - 36 - Math.abs(offset);
    const r = alongY ? 24 : 34;
    d = `M${point(x, a)} Q${point(x + r, a)} ${point(x + r, a - r)} L${point(x + r, v + 15)} Q${point(x + r, v)} ${point(x + r - 15, v)} L ${point(end - r + 15, v)} Q${point(end - r, v)} ${point(end - r, v + 15)} L${point(end - r, b - r)} Q${point(end - r, b)} ${point(end, b)}`;
  }
  return { d, x: alongY ? v : u, y: alongY ? u : v };
}
function drawEdges() {
  const joined = new Map(),
    scoped = routeMap ? positions.filter((p, i) => matchScope(project.nodes[i])) : positions,
    top = Math.min(...scoped.map((p) => p.y)),
    left = Math.min(...scoped.map((p) => p.x));
  for (const edge of storyIndex.edges) {
    const key = edge.from + '-' + edge.to;
    if (!joined.has(key)) joined.set(key, []);
    joined.get(key).push(edge);
  }
  let paths = '',
    tags = '';
  const marker = (id, color) =>
    `<marker id="${id}" markerWidth="6" markerHeight="6" orient="auto" refX="5.5" refY="3"><path fill="${color}" stroke="none" d="M0 0L6 3L0 6Z"/></marker>`;
  const tracks = [];
  for (const routes of joined.values()) {
    const { from: i, to: j } = routes[0],
      p = positions[i],
      q = positions[j];
    const origin = project.nodes[i],
      target = project.nodes[j];
    const shown = matchScope(origin) && matchScope(target);
    const sameGroup = storyIndex.groupOf[i] === storyIndex.groupOf[j];
    const alongY = routeMap ? stackedMap() : !chapterRow() && (sameGroup ? !stackedMap() : stackedMap());
    const strong = i === active || j === active;
    const distance = alongY ? q.y - p.y : q.x - p.x;
    const step = routeMap
      ? alongY
        ? 284
        : DX
      : alongY
        ? sameGroup
          ? DY
          : 300
        : sameGroup && !chapterRow()
          ? 258
          : DX;
    const detour = distance > step * 1.4 || distance <= (alongY ? CH : CW) + 8;
    const bundle = routes.length > 1 && (stackedMap() || detour || routes.length > (alongY ? 2 : 4));
    const cls = strong ? 'hl' : '';
    let lane = 0;
    if (routeMap && shown && detour) {
      const middle = alongY ? (p.y + q.y + CH) / 2 : (p.x + q.x + CW) / 2;
      while (tracks.some((t) => t.lane === lane && Math.abs(t.middle - middle) < (alongY ? 53 : 126))) lane++;
      tracks.push({ middle, lane });
    }
    for (const [idx, edge] of routes.entries()) {
      const k = edge.k,
        b = origin.branches[k];
      const shift = bundle ? 0 : (idx - (routes.length - 1) / 2) * (alongY ? 102 : 36);
      const bound =
        !routeMap && sameGroup && !chapterRow()
          ? alongY
            ? p.x
            : p.y
          : (alongY ? left : top) - (chapterRow() ? 0 : 50);
      const point = connector(p, q, alongY, shift, detour, bound - lane * (alongY ? 118 : 48));
      const visible = shown && (!bundle || idx === 0);
      if (visible)
        paths += `<path d="${point.d}" class="${cls}" marker-end="url(#${strong ? 'arrowLive' : 'arrowIdle'})"/>`;
      const desc =
        routes.length > 1 && bundle
          ? routes.map((e) => origin.branches[e.k].name).join('、')
          : (flagDesc(b) ? flagDesc(b) + ' · ' : '') + b.name;
      const label = bundle ? routes.length + ' 条分支' : piece(b.name, 5);
      tags += `<button ${visible ? '' : 'hidden'} data-cmd="${bundle ? 'edgeGroup' : 'edge'}" data-from="${i}" data-index="${k}" class="edgeTag ${cls} ${(b.gate || b.requires) && !bundle ? 'withGate' : ''} ${alongY ? 'edgeDown' : ''}" title="${esc(desc + ' → ' + target.name)}" style="left:${point.x}px;top:${point.y}px">${(b.gate || b.requires) && !bundle ? icon('lock', 12) : ''}${esc(label)}</button>`;
    }
  }
  $('#wires').innerHTML =
    paths + `<defs>${marker('arrowLive', '#9671fa') + marker('arrowIdle', '#b1b6c7')}</defs>`;
  $('#edgeLabels').innerHTML = tags;
  $('#decoration').innerHTML = groupDecorations();
}

function edgeChoices(i, k) {
  const n = project.nodes[i],
    to = n.branches[k].to;
  modal(
    n.name + ' → ' + byId(to).name,
    `<div class="vList">${n.branches.map((b, m) => (b.to === to ? actionRow('edge', 'branch', b.name, flagDesc(b) || '编辑分支', `data-from="${i}" data-index="${m}"`) : '')).join('')}</div>`,
  );
}
