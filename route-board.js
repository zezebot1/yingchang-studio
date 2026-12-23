'use strict';
// A route groups scenes for authors. Only real, validated branches move a player.
const routePalette = ['#6951d6', '#118678', '#b47029', '#b44e78', '#3777ba', '#70873a'];
function routeGroups(group) {
  const lanes = new Map();
  for (const i of group.indices) {
    const key = project.nodes[i].route || '';
    if (!lanes.has(key)) lanes.set(key, []);
    lanes.get(key).push(i);
  }
  return [...lanes].sort(([a], [b]) => Number(!!a) - Number(!!b));
}
const routeColors = new WeakMap();
function routeColor(i) {
  if (!routeColors.has(storyIndex)) {
    const colors = [];
    for (const g of storyIndex.groups) {
      let seq = 0;
      for (const [name, indices] of routeGroups(g)) {
        const color = name ? routePalette[seq++ % routePalette.length] : '#66728a';
        for (const j of indices) colors[j] = color;
      }
    }
    routeColors.set(storyIndex, colors);
  }
  return routeColors.get(storyIndex)[i];
}
function routeField(name = '') {
  const choices = [...new Set(project.nodes.map((n) => n.route).filter(Boolean))];
  return `<label>所属支线<input list="knownRoutes" name="route" value="${esc(name)}" placeholder="留空为公共场景" maxlength="60" autocomplete="off"><datalist id="knownRoutes">${choices.map((k) => `<option value="${esc(k)}"></option>`).join('')}</datalist></label>`;
}
function sceneBrief(n, i) {
  return [pad(i + 1), currentAct(n)?.title, n.route, n.name].filter(Boolean).join(' · ');
}
function requireField(source, requirement = '') {
  const picks = project.nodes.flatMap((n, i) =>
    n.id === source.id || n.ending ? [] : [[n.id, sceneBrief(n, i)]],
  );
  return `<label class="requireField">需要先到访<select name="requires">${opts([['', '不限经历'], ...picks], requirement)}</select></label>`;
}
function brokenVisits(p) {
  const scenes = new Map(p.nodes.map((n) => [n.id, n]));
  for (const n of p.nodes)
    for (const b of n.branches) {
      if (b.requires && (!scenes.has(b.requires) || scenes.get(b.requires).ending))
        return (
          '「' +
          n.name +
          '」的「' +
          b.name +
          '」需要到访「' +
          (byId(b.requires)?.name || b.requires) +
          '」。请先修改该分支的进入条件。'
        );
    }
  return '';
}
function routeReach() {
  const normal = {},
    talk = {};
  const direct = StoryGraph.routeReport(project, false, normal);
  const free = project.nodes.some((n) => n.mode === 'free' && n.pulse);
  const extra = free ? StoryGraph.routeReport(project, true, talk) : direct;
  return { normal, talk: free ? talk : normal, complete: direct.full && extra.full };
}
function routeTrail(step) {
  const list = [];
  for (let s = step; s; s = s.prev) list.push(s);
  return list
    .reverse()
    .map((s, j) => (j === 0 ? '从「' + byId(s.id).name + '」开始' : s.name + ' → ' + byId(s.id).name));
}
function openRoutes(start = active) {
  if (tab !== 'script') return;
  const graph = storyIndex,
    reach = routeReach();
  const ns = project.nodes;
  let focus = start;
  const groups = graph.groups;
  modal('章内支线', `<div id="routeBoard"></div>`);
  const root = $('#routeBoard');
  const routeButton = (act, label, ic = '', cls = 'outlineBtn', k = focus, other = '') =>
    `<button type="button" data-rdo="${act}" data-i="${k}" class="${cls}" ${other}>${ic ? icon(ic, 15) : ''}${esc(label)}</button>`;
  const stepButton = (i, edge, incoming = false) => {
    const b = ns[edge.from].branches[edge.k];
    const next = ns[i],
      across = ns[focus].chapterId !== next.chapterId;
    const status = reach.normal.exits.has(b)
      ? ''
      : reach.talk.exits.has(b)
        ? '需即兴改变状态'
        : reach.complete
          ? '当前不可达'
          : '未算完';
    const extra = [flagDesc(b), status].filter(Boolean).join(' · ');
    const label = [across ? currentAct(next)?.title : '', next.route, next.name].filter(Boolean).join(' · ');
    return `<div class="routeLink">
      <button data-rdo="look" data-i="${i}" title="查看${esc(label)}"><span>${b.requires || b.gate ? icon('lock', 13) : icon(incoming ? 'back' : 'arrow', 14)}${esc(b.name)}</span><strong>${esc(label)}</strong>
       ${extra ? `<small>${esc(extra)}</small>` : ''}</button>
       ${routeButton('editEdge', '', 'pen', 'minor', edge.from, `data-k="${edge.k}" title="编辑分支" aria-label="编辑${esc(b.name)}"`)}
     </div>`;
  };
  function renderBoard() {
    const group = groups[graph.groupOf[focus]],
      lanes = routeGroups(group);
    const n = ns[focus],
      how = reach.normal.arrivals.get(n.id) || reach.talk.arrivals.get(n.id);
    const trail = how ? routeTrail(how) : [];
    const count = lanes.filter(([name]) => name).length;
    const incoming = graph.incoming[focus],
      outgoing = graph.outgoing[focus];
    const cross = graph.edges.filter((e) => ns[e.from].branches[e.k].requires === n.id);
    const ix = graph.groupOf[focus];
    root.innerHTML = `<div class="routeHeader">
   <label><span>章节</span><select id="routeChapter" aria-label="切换章节">${groups.map((g, i) => `<option value="${i}" ${!g.indices.length ? 'disabled' : ''} ${ix === i ? 'selected' : ''}>${pad(i + 1)}　${esc(g.title)}</option>`).join('')}</select></label>
   <small>${count} 条支线　${group.indices.length} 场</small>
   <span class="spacer"></span>${ns.some((x) => x.route) ? '' : button('routeSample', '体验多线故事', 'play', 'outlineBtn')}
   ${routeButton('new', '新增支线', 'plus', 'primary')}</div>
   <div class="routeSplit">
   <div class="routeLanes"><p class="routeGuide">${count ? '选择场景查看分支和解锁条件。同一行内按场号排列。' : '选一场，点「新增支线」让玩家进入新的情节。已有场景可用「设置归属」加入一条支线。'}</p>
   ${lanes
     .map(
       ([name, ids]) => `<section style="--lane:${routeColor(ids[0])}">
     <div class="laneHead"><i></i><b>${esc(name || '公共场景')}</b><small>${ids.length} 场</small>${name ? routeButton('rename', '', 'pen', 'minor', ids[0], 'title="重命名本章支线" aria-label="重命名本章支线"') : ''}</div>
     <div class="routeCards">${ids
       .map((i) => {
         const x = ns[i],
           needs = graph.incoming[i].some(
             (e) => ns[e.from].branches[e.k].requires || ns[e.from].branches[e.k].gate,
           );
         const label =
           i === 0
             ? '开场'
             : x.ending
               ? '结局'
               : graph.incoming[i].length > 1 && new Set(graph.incoming[i].map((e) => e.from)).size > 1
                 ? '汇合'
                 : freedom[modeOf(x)];
         return `<button data-rdo="look" data-i="${i}" class="routeNode" aria-pressed="${i === focus}" title="${esc(x.name)}">
        <span class="routePhoto">${scenePhoto(x)}</span><span><small>${pad(i + 1)}　${needs ? icon('lock', 12) : ''}${label}</small><b>${esc(x.name)}</b></span></button>`;
       })
       .join('')}</div>
     </section>`,
     )
     .join('')}
   </div>
   <div class="routeInspector">
    <div class="routeFocus" style="--lane:${routeColor(focus)}"><small>${esc(n.route || '公共场景')} · 场景 ${pad(focus + 1)}</small><h3>${esc(n.name)}</h3><p>${esc(piece(n.line, 76))}</p></div>
    <div class="routeTools">${routeButton('edit', '编辑场景', 'pen') + routeButton('assign', '设置归属', 'route')}</div>
    ${outgoing.length ? `<div class="laneHead"><b>可去往</b><small>${outgoing.length}</small></div>${outgoing.map((e) => stepButton(e.to, e)).join('')}` : '<p>这是一个结局。新增支线可以继续这段故事。</p>'}
    ${cross.length ? `<div class="laneHead"><b>到过这里才能开启</b></div>${cross.map((e) => stepButton(e.from, e, true)).join('')}` : ''}
    ${incoming.length ? `<details class="routeWays"><summary>从哪里来 · ${incoming.length}</summary>${incoming.map((e) => stepButton(e.from, e, true)).join('')}</details>` : ''}
    <details class="routeWays"><summary>${how ? (reach.normal.arrivals.has(n.id) ? '查看可行走法' : '查看即兴走法') : reach.complete ? '当前不可达' : '尚未算完'}</summary>
     ${how ? `<ol>${trail.map((x) => '<li>' + esc(x) + '</li>').join('')}</ol>` : '<p>请检查前置经历与状态门槛。</p>'}</details>
   </div></div>
   <div class="routeBottom"><small>从「${esc(piece(n.name, 14))}」分出或继续一条线</small>${routeButton('new', '从这里分出', 'branch') + routeButton('start', '从开场试演', 'play', 'primary', 0)}</div>`;
    for (const box of root.querySelectorAll('.routeWays')) {
      box.ontoggle = () => {
        if (box.open && box.isConnected)
          box.querySelector('summary').scrollIntoView({ block: 'start', inline: 'nearest' });
      };
    }
    $('#routeChapter').onchange = (e) => {
      focus = groups[Number(e.target.value)].indices[0];
      renderBoard();
    };
  }
  function goEditor(i) {
    dialog.close();
    active = i;
    chapterScope = ns[i].chapterId || '';
    query = '';
    leftMode = 'scenes';
    foldedChapters.delete(chapterScope);
    foldLeft = compact();
    foldRight = false;
    view = null;
    render();
    ensureShown();
  }
  root.onclick = (e) => {
    const b = e.target.closest('[data-rdo]');
    if (!b) return;
    const i = Number(b.dataset.i);
    switch (b.dataset.rdo) {
      case 'look': {
        const same = ns[focus].chapterId === ns[i].chapterId;
        const y = root.querySelector('.routeLanes').scrollTop;
        focus = i;
        renderBoard();
        const lanes = root.querySelector('.routeLanes');
        if (same) lanes.scrollTop = y;
        const card = lanes.querySelector('[aria-pressed=true]');
        if (
          card.offsetTop < lanes.scrollTop ||
          card.offsetTop + card.offsetHeight > lanes.scrollTop + lanes.clientHeight
        )
          card.scrollIntoView({ block: 'nearest' });
        if (innerWidth <= 700) root.querySelector('.routeInspector').scrollIntoView({ block: 'nearest' });
        break;
      }
      case 'new':
        newRoute(i);
        break;
      case 'edit':
        goEditor(i);
        break;
      case 'editEdge':
        goEditor(i);
        editBranch(Number(b.dataset.k));
        break;
      case 'start':
        dialog.close();
        switchPage('stage', 0);
        break;
      case 'assign':
        assignRoute(i, false);
        break;
      case 'rename':
        assignRoute(i, true);
        break;
    }
  };
  renderBoard();
  const card = root.querySelector('[aria-pressed=true]');
  if (card) card.scrollIntoView({ block: 'nearest' });
}
function assignRoute(i, whole) {
  const n = project.nodes[i];
  form(
    whole ? '重命名本章支线' : '设置所属支线',
    `<small>${whole ? '将同步修改本章「' + esc(n.route) + '」下的场景。' : '场景「' + esc(n.name) + '」可加入已有支线，或输入新名称。'}留空移到公共场景，现有分支连接保持不变。</small>${routeField(n.route)}`,
    (v) => {
      const p = copy(project);
      for (const [j, x] of p.nodes.entries()) {
        if (whole ? x.chapterId !== n.chapterId || x.route !== n.route : j !== i) continue;
        if (v.route) x.route = v.route;
        else delete x.route;
      }
      if (commit(p)) openRoutes(i);
    },
    '保存',
  );
}

function newRoute(i) {
  const n = project.nodes[i],
    pose = n.pose;
  const validTargets = project.nodes.flatMap((x, j) =>
    x.pose !== pose || (j === i && !n.branches.length) ? [] : [[x.id, sceneBrief(x, j)]],
  );
  const direct = n.branches.find(
    (b) => !b.gate && !b.requires && b.to !== n.id && !b.actionId && byId(b.to).pose === pose,
  );
  const destination = direct?.to || '';
  const lines = routeGroups(storyIndex.groups[storyIndex.groupOf[i]]).filter(([name]) => name);
  form(
    '新增支线',
    `<div id="forkFields">
  <small>从「${esc(n.name)}」分出。玩家可以用自己的话触发，进入后可停留交谈。</small>
  <div class="two"><label>支线名称<input required maxlength="60" name="route" placeholder="例如，照片线" autocomplete="off" list="localLines"><datalist id="localLines">${lines.map(([name]) => `<option value="${esc(name)}"></option>`).join('')}</datalist></label>
  <label>新场景名称<input name="scene" required maxlength="300" placeholder="例如，相册里的空位"></label></div>
  <label>玩家怎样表达会进入这条线<input name="intent" required maxlength="300" placeholder="例如，我想看看那张老照片"></label>
  <label>角色进入支线时的回应<textarea name="reply" rows="2" maxlength="1500" required placeholder="例如，你注意到最右边空着的椅子了吗？"></textarea></label>
  <label>这段戏结束后<select name="join">${opts([['', '另写一个结局'], ...validTargets.map(([id, name]) => [id, id === n.id ? '返回出发场景' : '接到 ' + name])], destination)}</select></label>
  <div id="forkEnding"><label>结局字幕<input name="finalLine" required maxlength="1500" placeholder="写下这条线的收尾"></label></div>
  <details class="gateBox"><summary>触发条件与对话细节</summary>
   ${requireField(n)}
   <label>本地匹配词<input name="keywords" maxlength="1500" placeholder="用逗号隔开，留空沿用玩家原话"></label>
   <label>角色在支线中的目标<input name="goal" maxlength="1500" placeholder="例如，等玩家自己认出缺席的人"></label>
   <label>离开支线时玩家说<input name="depart" maxlength="300" placeholder="默认，继续"></label>
   <label>离开支线时的回应<input name="closeLine" maxlength="1500" placeholder="默认，好。"></label>
   <small>创建后可在分支里继续修改状态、动作和条件。</small>
  </details></div>`,
    (v) => {
      const p = copy(project),
        source = p.nodes[i],
        nextId = uid(),
        endId = uid();
      const existing = source.branches.some((b) => b.example === v.intent);
      if (existing) return showError('这里已有同样的玩家说法，请换一个触发意图。');
      const words = (text) =>
        text
          .split(/[,，]/g)
          .map((k) => k.trim())
          .filter(Boolean)
          .join(',');
      const key = v.keywords || words(v.intent);
      const depart = v.depart || '继续';
      if (!key || !words(depart)) return showError('玩家说法需要含有实际的文字。');
      const add = (to, name, example, line, keywords) => ({
        id: uid(),
        to,
        name,
        example,
        keywords,
        line,
        emotion: '自然',
        actionId: '',
      });
      source.branches.push({
        ...add(nextId, v.route, v.intent, v.reply, key),
        ...(v.requires ? { requires: v.requires } : {}),
      });
      if (source.ending && !source.mode) source.mode = 'guided';
      source.ending = false;
      const base = { ...(n.chapterId ? { chapterId: n.chapterId } : {}), pose, route: v.route };
      const part = {
        ...base,
        id: nextId,
        name: v.scene,
        line: v.reply,
        mode: 'free',
        goal: v.goal,
        ending: false,
        branches: [add(v.join || endId, depart, depart, v.closeLine || '好。', words(depart))],
      };
      p.nodes.push(part);
      if (!v.join)
        p.nodes.push({
          ...base,
          id: endId,
          name: v.route + ' · 结局',
          line: v.finalLine,
          ending: true,
          branches: [],
        });
      const target = p.nodes.indexOf(part);
      const errors = checkProject(p);
      if (errors.length) return showError(errors[0]);
      if (v.requires) {
        const probe = {},
          result = StoryGraph.routeReport(p, true, probe);
        if (!probe.arrivals.has(nextId) && result.full)
          return showError('从开场无法先到访所选场景再走入这条线，请调整到访条件。');
      }
      if (commit(p, target, true)) {
        ensureShown();
        openRoutes(target);
      }
    },
    '创建支线',
  );
  const join = $('#forkFields [name=join]'),
    end = $('#forkEnding');
  const sync = () => {
    end.hidden = !!join.value;
    end.querySelector('input').disabled = end.hidden;
  };
  join.onchange = sync;
  sync();
}
