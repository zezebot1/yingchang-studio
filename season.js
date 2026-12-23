'use strict';
// Optional story metadata lives inside the project, never together with credentials.
Object.assign(paths, { lock: 'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3' });
let chapterScope = '',
  liveModel = null,
  world = Object.create(null);
const chaptersOf = (p) => p.chapters || [];
const varsOf = (p) => p.variables || [];
const currentAct = (n) => project.chapters?.find((c) => c.id === n?.chapterId);
const chapterName = (n) => {
  const c = currentAct(n);
  return c ? '第 ' + pad(project.chapters.indexOf(c) + 1) + ' 章 · ' + c.title : '';
};
const labelOf = (key) => varsOf(project).find((v) => v.id === key)?.name || '';
const freedom = { fixed: '固定演出', guided: '自由对话', free: '开放即兴' };
const modeOf = (n) => (n.ending || n.kind === 'dialogue' ? 'fixed' : n.mode || 'fixed');
const freeNode = (n) => modeOf(n) !== 'fixed';
function visitedScenes() {
  const seen = new Set([project.nodes[stageIndex]?.id]);
  for (const h of historyList)
    if (h.committed && h.status === 'completed') {
      seen.add(h.source);
      seen.add(h.targetId);
    }
  return seen;
}
const canTake = (b) => StoryRuntime.allowed(b, world, b.requires || b.unless ? visitedScenes() : undefined);
const fmtGate = (g) => {
  const name = labelOf(g.key);
  if (g.max != null) return g.min === 0 ? name + ' ≤ ' + g.max : name + ' ' + g.min + '~' + g.max;
  return name + ' ≥ ' + g.min;
};
const flagDesc = (b) =>
  [
    b.requires ? '到过「' + (byId(b.requires)?.name || b.requires) + '」' : '',
    b.unless ? '未到「' + (byId(b.unless)?.name || b.unless) + '」' : '',
    ...[...(b.gate ? [b.gate] : []), ...(b.gates || [])].map(fmtGate),
    ...[...(b.effect ? [b.effect] : []), ...(b.effects || [])].map(
      (ef) => labelOf(ef.key) + ' ' + (ef.delta > 0 ? '+' : '') + ef.delta,
    ),
  ]
    .filter(Boolean)
    .join(' · ');
function reconcileValues(values, previous = null, atStart = false) {
  const old = new Map((previous?.variables || []).map((v) => [v.id, v.initial]));
  return Object.fromEntries(
    varsOf(project).map((v) => [
      v.id,
      Number.isInteger(values[v.id]) && !(atStart && old.get(v.id) !== v.initial) ? values[v.id] : v.initial,
    ]),
  );
}
function resetWorld() {
  world = Object.fromEntries(varsOf(project).map((v) => [v.id, v.initial]));
}
function setSeason(p) {
  if (p.chapters?.length) return;
  const id = 'chapter_1';
  p.chapters = [{ id, title: '开场', goal: '' }];
  for (const n of p.nodes) n.chapterId = id;
}
function introduceSeason(p) {
  p.chapters = [
    ['来电', '让林岚愿意继续谈父亲的磁带。'],
    ['抉择', '决定是否听下去，尊重她改变主意的权利。'],
    ['回声', '让磁带的去向成为这段关系的回应。'],
  ].map(([title, goal], i) => ({ id: 'part' + i, title, goal }));
  p.variables = [{ id: 'trust', name: '信任', initial: 3 }];
  p.nodes.forEach((n, i) => {
    n.chapterId = p.chapters[i === 0 ? 0 : i <= 2 ? 1 : 2].id;
    if (i < 3) {
      n.mode = i === 1 ? 'guided' : 'free';
      n.goal = i === 0 ? '你是姐姐林岚。先听懂对方想怎么陪你，不急着按播放键。' : p.chapters[1].goal;
      n.facts =
        i === 0
          ? '你在整理父亲的遗物。录音两次停在第七秒。可以讲自己的犹豫，后面的录音内容暂时不提。'
          : '磁带在你手里。只按双方商量好的方式处置。';
      if (i !== 1) n.pulse = 'trust';
    }
  });
  p.nodes[0].branches[0].effect = { key: 'trust', delta: 2 };
  p.nodes[0].branches[1].effect = { key: 'trust', delta: -1 };
  p.nodes[1].branches[0].gate = { key: 'trust', min: 4 };
  p.nodes[2].branches[0].gate = { key: 'trust', min: 3 };
  return p;
}
function chapterStrip() {
  const el = $('#chapters');
  if (!el) return;
  const all = chaptersOf(project);
  if (!all.some((c) => c.id === chapterScope)) chapterScope = '';
  el.innerHTML = `<div class="chapScroll"><button data-cmd="allCh" class="${chapterScope ? '' : 'on'}">全剧</button>${all.map((c, i) => `<button class="actName ${chapterScope === c.id ? 'on' : ''}" data-cmd="scope" data-index="${i}" title="${esc(c.goal || c.title)}"><span>${pad(i + 1)}</span>${esc(piece(c.title, 10))}</button>`).join('')}${glyph('addChapter', 'plus', '新建章节')}</div>${button('chapters', all.length ? '章节管理' : '划分章节', 'script', 'manageCh')}`;
  el.querySelector('.manageCh').setAttribute('aria-label', '章节管理');
  const selected = el.querySelector('.on');
  if (selected) selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function matchScope(n) {
  return !chapterScope || n.chapterId === chapterScope;
}
function focusChapter(i) {
  const act = project.chapters?.[i],
    here = act ? project.nodes.findIndex((n) => n.chapterId === act.id) : active;
  if (here < 0) return chapterEdit(i);
  if (dialog.open) dialog.close();
  if (tab === 'flow' && book.flow?.story) {
    const b = (book.flow.board ??= { open: [] });
    b.open = [...new Set([...b.open, act?.id || ''])];
    b.edit = '';
    if (act) {
      b.wideView=false;
      b.selectedChapter=act.id;
      b.selectedNode=act.entryId||project.nodes[here]?.id||'';
    }
    b.fit = true;
    active = here;
    render();
    persist();
    return;
  }
  if (tab !== 'script') {
    draft = null;
    clipSession.begin(null);
    tidyClips();
    tab = 'script';
    focusMode = false;
  }
  chapterScope = act?.id || '';
  query = '';
  leftMode = 'scenes';
  active = here;
  foldedChapters.delete(cur().chapterId || '');
  view = null;
  if (compact()) foldLeft = true;
  if (tiny()) foldRight = true;
  render();
  if (!chapterScope && tab === 'script' && project.nodes.length <= (routeMap ? 36 : 20)) fit(true);
}
function scopeClasses() {
  for (const [i, n] of project.nodes.entries()) {
    const card = $('#node' + i);
    if (card) card.classList.toggle('muted', !matchScope(n));
  }
}

function pathSummary() {
  if (!project.nodes.length) return '<p>请先添加一个剧情节点。</p>';
  const script = StoryRuntime.prepare(project, window.ChapterFlow);
  const normal = {}, extra = {};
  const basic = StoryGraph.routeReport(script, false, normal);
  const hasTalk = script.nodes.some((n) => n.mode === 'free' && n.pulse);
  const talk = hasTalk ? StoryGraph.routeReport(script, true, extra) : basic;
  const probe = hasTalk ? extra : normal;
  const issues = [];
  const locate = (i) => tab === 'flow' && project.nodes[i]
    ? `<button data-cmd="inspectRoute" class="minor small" data-index="${i}">定位节点</button>` : '';
  const trail = (path) => {
    const names = [];
    for (let step = path; step?.prev; step = step.prev) {
      const from = byId(step.prev.id);
      if (from && ['dialogue', 'video', 'condition', 'variable'].includes(from.kind)) continue;
      if (from && step.name) names.push(step.name);
    }
    return names.length ? esc(names.reverse().join(' → ')) : '从开场自动播放';
  };
  script.nodes.forEach((n, i) => {
    if (normal.blocked.has(n.id)) {
      issues.push(`<details data-report-status="issue" data-report-chapter="${esc(n.chapterId||'')}"><summary>${esc(n.name)} · 有路径无出口</summary><p>${trail(normal.blocked.get(n.id))}。请检查出口条件。${locate(i)}</p></details>`);
    }
    if (!talk.full || n.ending) return;
    if (!probe.arrivals.has(n.id)) {
      issues.push(`<details data-report-status="issue" data-report-chapter="${esc(n.chapterId||'')}"><summary>${esc(n.name)} · 节点不可达</summary><p>请检查上游连线和门槛。${locate(i)}</p></details>`);
      return;
    }
    const missed = n.branches.filter((b) => !probe.exits.has(b));
    if (missed.length) {
      const labels = missed.map((b) => esc(b.name) + ' → ' + esc(script.nodes.find((x) => x.id === b.to)?.name || '未连接'));
      issues.push(`<details data-report-status="issue" data-report-chapter="${esc(n.chapterId||'')}"><summary>${esc(n.name)} · ${missed.length} 条连线未触发</summary><p>${labels.join('<br>')}</p><p>检查状态门槛、到访条件和优先顺序。${locate(i)}</p></details>`);
    }
  });
  const endings = script.nodes.filter(n => n.ending);
  const searchable=tab==='flow' && issues.length+endings.length>=8;
  const chapters=project.chapters||[];
  const filters=searchable ? `<div class="sdReportFilters">
    <input aria-label="搜索节点、结局或路线" type="search" placeholder="搜索节点、结局或路线">
    <select aria-label="按章节筛选"><option value="">全部章节</option>${chapters.map((c,i)=>`<option value="${esc(c.id)}">${pad(i+1)} · ${esc(c.title)}</option>`).join('')}</select>
    <label><input type="checkbox">只看需检查项</label>
    <small role="status" aria-live="polite"></small>
  </div>`:'';
  const rows=endings.map((n)=>{
    const option = basic.found.get(n.id), path = option || talk.found.get(n.id);
    const caption = option ? '分支可达' : path && basic.full ? '需即兴改变状态' : !talk.full || !basic.full ? '未算完' : '当前不可达';
    const srcIndex=project.nodes.findIndex(x=>x.id===n.id);
    const chapterId=project.nodes[srcIndex]?.chapterId||'';
    const idx=chapters.findIndex(c=>c.id===chapterId);
    const ch=idx>=0&&searchable?`<span class="sdReportCh" title="${esc(chapters[idx].title)}">${pad(idx+1)}</span>`:'';
    return `<details data-report-chapter="${esc(chapterId)}" data-report-status="${option?'ok':'need'}">
      <summary><span>${esc(n.name)}</span>${ch}<em class="${option?'ok':'need'}">${caption}</em></summary><p>${path ? trail(path) : '检查到访顺序、状态初值和分支门槛。'}${locate(srcIndex)}</p></details>`;
  }).join('');
  return `<div class="reach${searchable?' sdReport':''}">
    <h3>预设分支可达 · ${basic.found.size} / ${endings.length} 个结局</h3>
    <small>展开结局查看一条可行路线。已省略自动播放和条件判断。${hasTalk ? '即兴推演允许对话改变状态，实际结果取决于演出模型。' : ''}${talk.full && basic.full ? '' : '已达到推演上限，部分路线未算完。'}</small>
    ${filters}
    <div class="sdReportRows">
      ${issues.length ? `<h3 class="sdIssues">需要检查 · ${issues.length}</h3>${issues.join('')}` : ''}
      ${rows}
      ${searchable?'<div class="sdNoResult" hidden></div>':''}
    </div>
  </div>`;
}
function bindRouteReport(){
  const section=dialog.querySelector('.sdReport');
  if(!section)return;
  const fields=section.querySelector('.sdReportFilters');
  const chapter=fields.querySelector('select'),query=fields.querySelector('input[type=search]'),needs=fields.querySelector('input[type=checkbox]');
  const list=section.querySelector('.sdReportRows');
  const status=fields.querySelector('[role=status]'),empty=list.querySelector('.sdNoResult');
  const heading=list.querySelector('.sdIssues');
  const rows=[...list.querySelectorAll('details')].map(el=>({
    el,chapter:el.dataset.reportChapter,kind:el.dataset.reportStatus,
    text:el.textContent.toLowerCase()
  }));
  function filter(){
    const key=query.value.trim().toLowerCase();
    let count=0,issues=0;
    for(const row of rows){
      row.el.hidden=!!((key&&!row.text.includes(key))||(chapter.value&&row.chapter!==chapter.value)||(needs.checked&&row.kind==='ok'));
      if(!row.el.hidden){
        count++;
        if(row.kind==='issue')issues++;
      }
    }
    if(heading){
      heading.hidden=!issues;
      heading.textContent='需要检查 · '+issues;
    }
    status.textContent=count+' / '+rows.length+' 项';
    empty.hidden=count>0;
    empty.textContent=needs.checked&&!key?'当前范围没有需要检查的项目。':'没有匹配结果，试试其他关键词或章节。';
    list.scrollTop=0;
  }
  fields.addEventListener('input',filter);
  filter();
}


function chapterManager() {
  const chapters = chaptersOf(project);
  modal(
    '章节管理',
    `<p>每章可以有自己的目标。玩家沿剧情连线跨章，状态随之保留。调整章序会同步目录与画布，保留原有分支。</p>
 <div id="chapterList" class="${chapters.length >= 4 ? 'board' : ''}">${
   chapters
     .map((a, i) => {
       const nodes = project.nodes.filter((n) => n.chapterId === a.id);
       return `<div class="chItem"><button data-cmd="scope" data-index="${i}" class="chOpen">${chapters.length >= 4 && nodes.length ? `<div class="chCover">${scenePhoto(nodes[0])}</div>` : ''}<span>${pad(i + 1)}</span><div><b>${esc(a.title)}</b><small>${nodes.length} 场 · ${new Set(nodes.map((n) => n.route).filter(Boolean)).size} 条支线 · ${nodes.filter(freeNode).length} 场可即兴${a.goal ? '　' + esc(piece(a.goal, 34)) : ''}</small></div></button><div>${glyph('raiseCh', 'send', '上移章节', '', `data-index="${i}" ${i ? '' : 'disabled'}`)}${glyph('chapterEdit', 'pen', '编辑章节', '', `data-index="${i}"`)}</div></div>`;
     })
     .join('') || '<p>当前工程尚未分章。新建首章时会收录现有场景。</p>'
 }</div>
 <div class="seasonButtons">${button('addChapter', '新建章节', 'plus', 'primary')}${button('variables', '跨章状态', 'sliders', 'outlineBtn')}</div>
<div class="seriesLaunch"><span class="still care"></span><div><b>第七秒 · 多线版</b><small>同章不同经历，跨章解锁隐藏场景</small></div>${button('routeSample', '体验多支线', 'branch', 'outlineBtn')}</div>
 <div class="seriesLaunch"><span class="still rain"></span><div><b>第七秒 · 长篇版</b><small>六章故事，跨章选择与多个结局</small></div>${button('longStory', '新建副本', 'copy', 'outlineBtn')}</div>`,
  );
}
function chapterEdit(i) {
  const c = project.chapters?.[i],
    first = !project.chapters?.length;
  const checkboxes = project.nodes
    .map(
      (n, j) =>
        `<label><input type="checkbox" name="move_${j}" ${first || n.chapterId === c?.id ? 'checked' : ''} ${first ? 'disabled' : ''}>${esc(pad(j + 1) + '　' + n.name)}<small>${esc(currentAct(n)?.title || '')}</small></label>`,
    )
    .join('');
  form(
    c ? '编辑章节' : '新建章节',
    field('title', '章节名称', c?.title || '') +
      `<label>本章目标<textarea rows="2" maxlength="1500" name="goal" placeholder="例如，让姐姐说出反复停下磁带的原因">${esc(c?.goal)}</textarea></label>${first ? '<small>现有场景会归入第一章。</small>' : `<small>勾选要归入本章的场景。要移出场景，请到目标章勾选。</small><div class="moveScenes">${checkboxes}</div>`}`,
    (v) => {
      const p = copy(project);
      if (!p.chapters) p.chapters = [];
      const chapter = { ...c, id: c?.id || uid(), title: v.title, goal: v.goal };
      if (c) p.chapters[i] = chapter;
      else p.chapters.push(chapter);
      p.nodes.forEach((n, j) => {
        if (first || v['move_' + j]) n.chapterId = chapter.id;
      });
      for (const ch of p.chapters)
        if (ch.entryId && !p.nodes.some((n) => n.chapterId === ch.id && n.id === ch.entryId)) delete ch.entryId;
      if (tab === 'flow') ChapterFlow.markDraft(p);
      const start = p.nodes.findIndex((n) => n.chapterId === chapter.id);
      if (commit(p, start < 0 ? active : start)) {
        if (start >= 0) focusChapter(c ? i : p.chapters.length - 1);
        else message('已创建空章，可在添加场景时指定所属章节。');
      }
    },
    '保存章节',
    c && project.chapters.length > 1
      ? button('deleteCh', '合并到相邻章', 'route', 'outlineBtn', `data-index="${i}"`)
      : '',
  );
  if (c)
    project.nodes.forEach((n, j) => {
      if (n.chapterId === c.id) $('#editForm [name=move_' + j + ']').disabled = true;
    });
}
function variableManager() {
  const list = varsOf(project);
  modal(
    '跨章状态',
    `<p>${tab === 'stage' && historyList.length ? '已开始试演，修改已有初值会在重来时生效。' : ''}用 0 到 10 表示信任、好感或线索进度。分支可设进入门槛和数值变化。自由场景还能根据玩家的表达，每轮调整一项状态。</p>
 <div class="vList">${list.map((v, i) => actionRow('variableEdit', 'sliders', v.name, '初始值 ' + v.initial + ' / 10', `data-index="${i}"`)).join('') || '<p>从一项影响后续剧情的状态开始，例如信任。</p>'}</div>
 <div class="seasonButtons">${button('variableEdit', '新增状态', 'plus', 'primary') + button('close', '完成', '', 'outlineBtn')}</div>`,
  );
}
function variableEdit(i) {
  const item = varsOf(project)[i];
  form(
    item ? '编辑状态' : '新增状态',
    field('name', '名称', item?.name || '') +
      `<label>初始值（0 到 10）<input name="initial" type="number" required min="0" max="10" value="${item?.initial ?? 3}"></label>`,
    (v) => {
      const p = copy(project);
      p.variables ??= [];
      if (p.variables.some((o, k) => k !== i && o.name === v.name)) return showError('状态名称已存在');
      p.variables[item ? i : p.variables.length] = {
        id: item?.id || uid(),
        name: v.name,
        initial: Number(v.initial),
      };
      if (commit(p)) variableManager();
    },
    '保存',
    item ? button('dropVariable', '删除', 'trash', 'trash', `data-index="${i}"`) : '',
  );
}
function modeButton(n) {
  if (!active && n.ending && n.id === 'start')
    return (
      '<div class="actControl">' +
      button('node', '创建第一条分支', 'plus', 'modeBtn guided firstBranch') +
      '</div>'
    );
  const c = currentAct(n);
  const detail = freeNode(n)
    ? [
        n.pulse && piece(labelOf(n.pulse), 4) + ' ±1',
        n.gestures?.length
          ? '指定 ' + n.gestures.length + ' 项'
          : !n.pulse && (!n.gestures ? 'AI 自动选动作' : '仅对话'),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  return `<div class="actControl"><button data-cmd="mode" class="modeBtn ${modeOf(n)}"><span>${icon(freeNode(n) ? 'magic' : 'film', 15)}${esc(n.ending ? '结局设置' : freedom[modeOf(n)])}</span><small>${esc(detail || (c ? piece(c.title, 7) : '设置'))} ${icon('next', 13)}</small></button></div>`;
}

function gesturePicker(n, candidates) {
  const policy = Object.hasOwn(n, 'gestures') ? (n.gestures.length ? 'custom' : 'off') : 'auto';
  return `<details class="gateBox" id="gestureBox" ${policy === 'custom' ? 'open' : ''}>
    <summary>角色动作 <span id="gestureCount"></span></summary>
    <input type="hidden" name="motionPolicy" value="${policy}">
    <div class="motionPolicy"><button type="button" data-policy="auto">自动匹配</button><button type="button" data-policy="custom">指定范围</button><button type="button" data-policy="off">关闭</button></div>
    <small id="motionHint"></small>
    <div class="gestureChoices">${candidates.map((a, i) => `<label><input type="checkbox" name="gesture_${i}" value="${esc(a.id)}" ${n.gestures?.includes(a.id) ? 'checked' : ''}><span>${esc(a.label)}</span><small>${esc(a.id)}</small></label>`).join('') || '<small>还没有通用动作。在下方输入名称即可添加。</small>'}</div>
    <div class="newGesture">
      <label>添加通用动作<input name="gestureName" maxlength="300" placeholder="例如，轻轻点头"></label>
      <label>动作 ID（可选）<input name="gestureKey" maxlength="300" placeholder="自动生成"></label>
    </div>
    <small class="gestureTip">新动作会存入动作库，供同姿态场景复用。接入数字人时，请使用真实动作 ID。</small>
  </details>`;
}
function setGestures(p, node, candidates, v) {
  if (node.mode === 'fixed') return true;
  delete node.gestures;
  if (v.motionPolicy === 'off') {
    node.gestures = [];
    return true;
  }
  const selected = candidates.filter((a, i) => v['gesture_' + i] === a.id).map((a) => a.id);
  if (v.gestureName || v.gestureKey) {
    if (!v.gestureName) return showError('请填写动作名称，编号可以留空。');
    const id = v.gestureKey || keyId('act');
    if (p.actions.some((a) => a.id === id))
      return showError('该 ID 已在动作库中使用，请选择现有动作或换一个 ID。');
    p.actions.push({
      id,
      label: v.gestureName,
      from: node.pose,
      to: node.pose,
      shot: 'face',
      ms: 1200,
      use: 'gesture',
    });
    selected.push(id);
  }
  if (v.motionPolicy === 'custom') {
    if (!selected.length) return showError('请指定至少一个动作，或切换到自动匹配。');
    if (selected.length > 12) return showError('指定范围最多包含 12 个动作。');
    node.gestures = selected;
  }
  return true;
}
function motionOptions(n, input = '') {
  const role = SceneDirection.actor(n);
  const catalog = external
    ? project
    : {
        ...project,
        actions: project.actions.filter(
          (a) => !/^yc_[0-9a-f]{10}_\d+$/.test(a.id) || a.id.startsWith('yc_' + role.key.slice(-10) + '_'),
        ),
      };
  return MotionLibrary.candidates(catalog, n, {
    allowPreview: !external,
    input,
    previous: historyList.findLast((r) => r.status === 'completed')?.action?.id,
    ready: (a) => clips.has(actionKey({ actorId: role.id }, a)) || AvatarStudio.hasAction(a),
  });
}
function syncMotionPolicy(n, m) {
  const box = $('#gestureBox'),
    policy = box.querySelector('[name=motionPolicy]');

  const auto = policy.value === 'auto',
    custom = policy.value === 'custom',
    off = policy.value === 'off';
  box.hidden = m === 'fixed';
  for (const b of box.querySelectorAll('[data-policy]')) {
    b.setAttribute('aria-pressed', String(policy.value === b.dataset.policy));
  }
  box.querySelector('.gestureChoices').hidden = !custom;
  box.querySelector('.newGesture').hidden = off;
  box.querySelector('.gestureTip').hidden = off;
  const test = { ...n, mode: m };
  delete test.gestures;
  const pool = motionOptions(test);
  const short = pool.items
    .map((a) => a.label)
    .slice(0, 4)
    .join('、');
  const count = box.querySelectorAll('input:checked').length;
  $('#gestureCount').textContent = auto ? '自动匹配' : off ? '已关闭' : '指定 ' + count + ' 项';
  $('#motionHint').textContent = auto
    ? pool.items.length
      ? (pool.items[0].use === 'preview' ? '暂无真实动作，预演可模拟' : 'AI 随台词选择') +
        '「' +
        short +
        '」' +
        (pool.items.length > 4 ? '等' : '') +
        '。没有合适动作时只说话。'
      : '尚无可用动作。添加与「' + n.pose + '」姿态匹配的通用动作后即可自动调用。'
    : custom
      ? '限本场停留时使用，最多 12 个动作。'
      : '仅保留分支已绑定的剧情动作。';
}

function modeDialog() {
  const n = cur(),
    auto = modeOf(n),
    candidates = project.actions.filter(
      (a) =>
        a.from === n.pose &&
        a.to === n.pose &&
        a.use !== 'plot' &&
        (MotionLibrary.usage(a) === 'gesture' || n.gestures?.includes(a.id)),
    ),
    vars = varsOf(project);
  const names = [
    ['fixed', '按剧本演出', '保留关键台词与动作，适合 CG 和真相揭晓。'],
    ['guided', '自由对话', '可多轮追问或换种说法，只有走到分支时才改状态。'],
    ['free', '开放即兴', '能商量新办法，留在本场也可以改变关系。'],
  ];
  form(
    '场景与自由度',
    `<div class="two routeFields">${chapterSelect(n.chapterId)}${routeField(n.route)}</div>${
      n.ending
        ? '<small>结局固定展示编剧填写的结尾。</small>'
        : `<div class="choiceModes">${names.map(([id, title, detail]) => `<label><input type="radio" name="mode" value="${id}" ${id === auto ? 'checked' : ''}><div><b>${title}</b><small>${detail}</small></div></label>`).join('')}</div>
 <div id="openRules"><label>角色此刻想要什么<textarea rows="2" name="goal" maxlength="1500" placeholder="愿意听对方解释，但不想立刻按下播放键">${esc(n.goal)}</textarea></label>
 <label>此刻可以说的事实与边界<textarea rows="3" name="facts" maxlength="1500" placeholder="只写当前已知事实。尚未揭晓的秘密请留在后面的场景。">${esc(n.facts)}</textarea></label>
 <label id="pulseBox">即兴对话可影响的状态（每轮最多 ±1）<select name="pulse">${opts([['', '不改变'], ...vars.map((v) => [v.id, v.name])], n.pulse || '')}</select></label>
 ${gesturePicker(n, candidates)}<small>分支绑定的动作优先。接入 AI 后，角色会根据玩家的原话回应。</small></div>`
    }`,
    (v) => {
      const p = copy(project),
        node = p.nodes[active];
      if (v.chapterId) node.chapterId = v.chapterId;
      if (v.route) node.route = v.route;
      else delete node.route;
      if (!node.ending) {
        node.mode = v.mode;
        node.goal = v.goal;
        node.facts = v.facts;
        node.pulse = v.mode === 'free' ? v.pulse : '';
        if (!setGestures(p, node, candidates, v)) return;
      }
      if (commit(p)) {
        if (p.actions.length > candidates.length && v.gestureName) recentActionId = p.actions.at(-1)?.id;
        ensureShown();
      }
    },
    '保存设置',
  );
  if (!n.ending) {
    const sync = () => {
      const m = $('input[name=mode]:checked').value;
      $('#openRules').hidden = m === 'fixed';
      $('#pulseBox').hidden = m !== 'free';
      syncMotionPolicy(n, m);
    };
    for (const b of document.querySelectorAll('#gestureBox [data-policy]'))
      b.onclick = () => {
        $('#gestureBox [name=motionPolicy]').value = b.dataset.policy;
        sync();
      };
    $('#editForm').onchange = sync;
    const gestures = $('#gestureBox');
    gestures.addEventListener('toggle', () => {
      if (gestures.open && gestures.contains(document.activeElement))
        gestures.scrollIntoView({ block: 'nearest' });
    });
    sync();
  }
}
function chapterSelect(id) {
  return project.chapters?.length
    ? `<label>所属章节<select name="chapterId">${opts(
        project.chapters.map((c, i) => [c.id, pad(i + 1) + '　' + c.title]),
        id,
      )}</select></label>`
    : '';
}
function effectFields(b) {
  const variables = varsOf(project);

  const values = variables.map((v) => [v.id, v.name]);
  return `<details class="gateBox" ${b.gate || b.effect || b.requires ? 'open' : ''}><summary>进入条件与跨章影响</summary>
 ${requireField(cur(), b.requires)}
 ${
   variables.length
     ? `<div class="two"><label>进入所需状态<select name="gateKey">${opts([['', '无条件'], ...values], b.gate?.key || '')}</select></label>
 <label>至少达到<input type="number" name="min" min="0" max="10" value="${b.gate?.min ?? 4}"></label></div>
 <div class="two"><label>表演完成后改变<select name="effectKey">${opts([['', '不改变'], ...values], b.effect?.key || '')}</select></label>
 <label>增减值<input type="number" name="delta" min="-10" max="10" value="${b.effect?.delta ?? 1}"></label></div>
`
     : '<small>在「状态」中新建好感度等数值后，可再设置数值门槛。</small>'
 }
 <small>每场保留一条无条件出口。到访和状态条件同时满足才会开放。</small></details>`;
}
function seasonClick(cmd, i) {
  switch (cmd) {
    case 'allCh':
      focusChapter(-1);
      break;
    case 'scope':
      focusChapter(i);
      break;
    case 'chapters':
      chapterManager();
      break;
    case 'addChapter':
      if (tab === 'flow') {
        dialog.close();
        document.querySelector('.ubar [data-unify=addChapter]')?.click();
      } else chapterEdit(i);
      break;
    case 'chapterEdit':
      chapterEdit(i);
      break;
    case 'raiseCh': {
      if (!i) return;
      const p = copy(project);
      [p.chapters[i - 1], p.chapters[i]] = [p.chapters[i], p.chapters[i - 1]];
      if (commit(p)) chapterManager();
      break;
    }
    case 'deleteCh': {
      const p = copy(project),
        chapter = p.chapters[i],
        next = p.chapters[i ? i - 1 : 1];
      if (!next || !confirm('合并至「' + next.title + '」并保留全部场景和分支？')) return;
      if (chapter.routes?.length || p.chapters.some((c) => c.routes?.some((r) => r.to === chapter.id)))
        return showError('请先在章节去向中调整与此章有关的规则。');
      p.chapters.splice(i, 1);
      for (const n of p.nodes) if (n.chapterId === chapter.id) n.chapterId = next.id;
      if (commit(p)) chapterManager();
      break;
    }
    case 'mode':
      modeDialog();
      break;
    case 'variables':
      variableManager();
      break;
    case 'variableEdit':
      variableEdit(i);
      break;
    case 'dropVariable': {
      const p = copy(project),
        id = p.variables[i].id;
      if (
        p.nodes.some(
          (n) =>
            n.pulse === id ||
            n.setVariable?.key === id ||
            n.branches.some(
              (b) =>
                b.gate?.key === id ||
                b.gates?.some((g) => g.key === id) ||
                b.effect?.key === id ||
                b.effects?.some((ef) => ef.key === id),
            ),
        ) ||
        p.chapters?.some((c) => c.routes?.some((r) => r.gate?.key === id || r.gates?.some((g) => g.key === id)))
      )
        return showError('仍有场景或分支使用这一状态，请先解除关联。');
      p.variables.splice(i, 1);
      if (commit(p)) variableManager();
      break;
    }
    case 'longStory': {
      const stayInFlow = tab === 'flow';
      finishOpen(makeBook(samples[2], '', {}, true));
      if (stayInFlow) Workflow.enter();
      break;
    }
    case 'liveConfig':
      configureLive();
      break;
    case 'localOnly':
      liveModel = null;
      syncModelLabel();
      dialog.close();
      if (tab === 'stage') refresh();
      headerUI();
      message('当前使用本地规则');
      break;
    case 'pin':
      preserve(i);
      break;
    case 'capture':
      capture(i);
      break;
    case 'listenAI':
      configureLive();
      break;
    case 'tryState':
      testValues();
      break;
  }
}

function rememberTurns(n) {
  const done = historyList.filter((r) => r.done && (!r.auto || r.line));
  const pinned = done.filter((r) => r.pinned).slice(-4);
  const act = currentAct(n)?.id;
  const special = new Set(pinned);
  const seen = new Set();
  for (const r of done.slice(0, -8).reverse()) {
    if (special.size >= 4) break;
    const earlier = byId(r.source)?.chapterId;
    if (earlier && earlier !== act && r.shift && !seen.has(earlier)) {
      special.add(r);
      seen.add(earlier);
    }
  }
  for (let i = done.length - 1; i >= 0 && special.size < 12; i--) special.add(done[i]);
  return done.filter((r) => special.has(r)).map((r) => ({ input: r.input, line: r.line, chapter: r.chapter }));
}
function turnButtons(r, i) {
  if (!r.done || (r.auto && !r.line)) return '';
  return `<div class="roundActions">${button('pin', r.pinned ? '已记住' : '跨章记住', r.pinned ? 'check' : 'clock', 'minor small ' + (r.pinned ? 'marked' : ''), `data-index="${i}"`)}${r.improvised && !r.branch ? button('capture', '写入剧情图', 'branch', 'minor small', `data-index="${i}"`) : ''}</div>`;
}
function preserve(i) {
  const r = historyList[i];
  if (!r?.done) return;
  if (!r.pinned && historyList.filter((x) => x.pinned).length >= 4)
    return message('一次排演最多记住 4 轮，请先解除一条。');
  r.pinned = !r.pinned;
  monitor();
  message(r.pinned ? '已在本次排演锁定这轮对话，后续模型可参考。' : '已恢复常规对话记忆');
}
function capture(i) {
  const r = historyList[i];
  if (!r?.done || !r.improvised || r.branch) return;
  active = idx(r.source);
  editBranch(NaN, false, r.source, r);
}

function configureLive() {
  const hasServer = Boolean(apiStatus?.ready);
  const hasBridge = typeof bridge?.perform === 'function';
  const enabled = liveModel && liveModel.bookKey === book.key;
  const freeCount = project.nodes.filter(freeNode).length;
  const preset = project.nodes.filter((n) => !n.ending && !n.mode).length;
  const retain = enabled && liveModel.type === 'direct' && !!liveModel.token;
  form(
    '演出模型',
    `<small>当前作品「${esc(project.title)}」　·　${enabled ? '已启用' : '未启用'}　·　${freeCount} 场可自由对话</small>
 ${!freeCount ? (preset ? '<label class="sessionChoice"><input type="checkbox" name="enableDialogue" checked>将未设置模式的 ' + preset + ' 场开启自由对话</label>' : '<small>当前没有开放场景。选择一场，在场景属性中改为「自由对话」或「开放即兴」。</small>') : ''}
 <label>对话服务<select name="route" id="liveRoute">${opts([...(hasBridge ? [['bridge', '当前数字人 · 内置对话接口']] : []), ...(hasServer ? [['server', '工作台服务 · ' + apiStatus.model]] : []), ['direct', '填写兼容接口']], liveModel?.type || (hasBridge ? 'bridge' : hasServer ? 'server' : 'direct'))}</select></label>
 <div id="directFields">
 <label>完整对话接口地址<input type="url" maxlength="2048" autocomplete="off" name="url" placeholder="https://…/v1/chat/completions" value="${esc(liveModel?.url || '')}"></label>
 <div class="two"><label>模型名称<input type="text" maxlength="300" name="model" placeholder="模型 ID" value="${esc(liveModel?.model || '')}"></label>
 <label>密钥（可选）<input name="token" type="password" autocomplete="new-password" placeholder="${retain ? '留空沿用当前密钥' : '仅当前页面有效'}"></label></div>
 <label class="sessionChoice"><input type="checkbox" name="structured" ${liveModel?.structured ? 'checked' : ''}>启用严格结构化输出（接口需支持 JSON Schema）</label>
 ${retain ? '<label class="sessionChoice" id="forgetKey"><input name="forget" type="checkbox">清除当前密钥，不再随请求发送</label>' : ''}</div>
 <div class="privacyMsg"><b id="liveDest"></b><p>启用后，在开放场景手动发送的台词会连同当前出镜角色、场景提示、状态、可用分支、候选动作编号和名称、最多 12 轮对话发往此接口。固定演出与点击示例不调用此模型。密钥只保留在当前页面内，刷新或切换项目即清除。</p></div>`,
    (v) => {
      const type = v.route;
      let conf = { type, bookKey: book.key };
      if (type === 'direct') {
        let url;
        try {
          url = new URL(v.url);
        } catch {
          return showError('请填写完整的服务地址。');
        }
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if (
          url.username ||
          url.password ||
          url.hash ||
          url.search ||
          !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
        )
          return showError('请使用 HTTPS 或本机 HTTP，不要在网址中放入凭据或查询参数。');
        if (!v.model) return showError('请填写服务提供的模型名称。');
        const same = retain && url.href === liveModel.url;
        conf = {
          ...conf,
          url: url.href,
          token: v.forget ? '' : v.token || (same ? liveModel.token : ''),
          model: v.model,
          structured: !!v.structured,
        };
      } else if (type === 'bridge') {
        if (!hasBridge) return showError('未找到数字人对话接口。');
      } else if (type !== 'server' || !hasServer) return showError('本机服务没有配置模型。');
      if (v.enableDialogue && preset) {
        const p = copy(project);
        for (const node of p.nodes) if (!node.ending && !node.mode) node.mode = 'guided';
        if (!commit(p)) return;
      }
      liveModel = conf;
      syncModelLabel();
      dialog.close();
      dialog.replaceChildren();
      headerUI();
      if (tab === 'stage') refresh();
      const count = project.nodes.filter(freeNode).length;
      message(
        count
          ? '已启用演出模型 · ' + count + ' 场支持自由输入'
          : '已保存模型设置。请先在场景属性开启自由对话。',
      );
    },
    '为本作品启用',
    button('localOnly', '仅本地规则', '', 'outlineBtn'),
  );
  const fields = $('#directFields'),
    route = $('#liveRoute'),
    url = fields.querySelector('[name=url]');
  const update = () => {
    const direct = route.value === 'direct';
    fields.hidden = !direct;
    fields.querySelectorAll('input').forEach((f) => (f.disabled = !direct));
    let dest = '请核对接收剧本内容的服务';
    if (direct) {
      try {
        dest = '发送到 ' + new URL(url.value).origin;
      } catch {}
    } else
      dest =
        route.value === 'bridge' ? '交给本页提供的数字人对话接口' : '经本机工作台转发至 ' + apiStatus.model;
    const same = retain && url.value.trim() === liveModel.url;
    if (retain) {
      $('#forgetKey').hidden = !same;
      const clear = fields.querySelector('[name=forget]');
      if (!same) clear.checked = false;
      const key = fields.querySelector('[name=token]');
      key.placeholder = same ? '留空沿用当前密钥' : '仅当前页面有效';
      key.disabled = !direct || clear.checked;
    }
    $('#liveDest').textContent = dest;
  };
  if (retain) fields.querySelector('[name=forget]').onchange = update;
  route.onchange = update;
  url.oninput = () => {
    fields.querySelector('[name=token]').value = '';
    update();
  };
  update();
  dialog.addEventListener(
    'close',
    () => {
      fields.querySelector('[name=token]').value = '';
    },
    { once: true },
  );
}
const modelOn = (n) => liveModel?.bookKey === book.key && freeNode(n);
function briefChapter(n) {
  return [...[currentAct(n)?.title, n.route, n.name].filter(Boolean).join(' / ')].slice(0, 300).join('');
}
async function improvise(n, input, signal, returning = false) {
  const cfg = liveModel;
  const history = rememberTurns(n);
  const motionTurn = returning ? { items: [] } : motionOptions(n, input);
  const gestures = motionTurn.items.map(({ id, label }) => ({ id, label }));
  const data = {
    actor: SceneDirection.actor(n).name,
    chapter: briefChapter(n),
    goal: [currentAct(n)?.goal, n.goal].filter(Boolean).join('\n'),
    facts: n.facts || '',
    mode: modeOf(n),
    context: n.line,
    ...detourInput(n, returning),
    ...(gestures.length ? { gestures, ...(motionTurn.automatic ? { autoMotion: true } : {}) } : {}),
    input,
    options: returning
      ? []
      : n.branches.filter(canTake).map(({ id, name, example, line, emotion, actionId, to }) => ({
          ...(byId(to)?.route ? { route: byId(to).route } : {}),
          id,
          name,
          example,
          line,
          emotion,
          action: findAction(actionId)?.label || '',
        })),
    history,
    values: varsOf(project).map((v) => ({ name: v.name, value: world[v.id] })),
    pulse: !returning && n.mode === 'free' ? labelOf(n.pulse) : '',
  };
  const { detour, ...r } = await generatePerformance(cfg, data, signal);
  const b = n.branches.find((b) => b.id === r.branchId);
  return [b, '即兴 · ' + r.reason, r, motionTurn, detour];
}
async function generatePerformance(cfg, data, signal) {
  if (cfg.type === 'relay') return cfg.perform(data, signal);
  if (cfg.type === 'bridge') {
    const result = await bridge.perform(
      copy(PerformanceAI.validate(data)),
      signal,
      PerformanceAI.outputSchema(data),
    );
    return PerformanceAI.proposal(result, data);
  }
  const server = cfg.type === 'server';
  const headers = { 'Content-Type': 'application/json' };
  if (server) headers['X-Ying-Client'] = 'studio';
  else if (cfg.token) headers.Authorization = 'Bearer ' + cfg.token;
  const body = server
    ? PerformanceAI.validate(data)
    : PerformanceAI.requestBody(data, cfg.model, cfg.structured);
  let response;
  try {
    response = await fetch(server ? '/api/perform' : cfg.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw Error('演出模型连接失败，请检查服务和跨域配置');
  }
  if (!response.ok) throw Error('演出模型请求失败（' + response.status + '）');
  const raw = await response.text();
  if (raw.length > 1048576) throw Error('本轮回复过长');
  let res;
  try {
    res = JSON.parse(raw);
  } catch {
    throw Error('演出模型未返回可读的回复');
  }
  return server ? PerformanceAI.proposal(res, data) : PerformanceAI.decode(res, data);
}
async function decide(n, input, choice, signal, returning = false) {
  if (choice != null) {
    const b = n.branches[choice];
    if (!canTake(b)) throw Error('该分支条件尚未满足');
    return [b, '点选示例'];
  }
  if (modelOn(n)) return improvise(n, input, signal, returning);
  const allowed = n.branches.filter(canTake);
  const [b, reason] = await classify({ ...n, branches: allowed }, input, signal);
  return localExcursion(n, input, b) || [b, reason];
}
function applyRound(record, detour) {
  const before = record.before;
  const effect = record.change;
  const next = StoryRuntime.next(before, effect);
  const shifts = (Array.isArray(effect) ? effect : effect ? [effect] : [])
    .filter((ef) => ef && before[ef.key] !== next[ef.key])
    .map((ef) => labelOf(ef.key) + ' ' + before[ef.key] + ' → ' + next[ef.key]);
  if (shifts.length) record.shift = shifts.join('、');
  const a = runtimeProject().nodes[record.dest],
    b = stageNode(record.source);
  record.outcome = record.branch
    ? record.dest === index
      ? '留在本场'
      : (a.chapterId !== b.chapterId ? chapterName(a) + ' · ' : '') + '进入「' + record.target + '」'
    : record.improvised
      ? '继续交谈 · 留在本场'
      : '等待澄清 · 剧情未变';
  finishDetour(record, detour, b);
  if (record.shift) record.outcome += ' · ' + record.shift;
  record.status = 'completed';
  record.after = { ...next };
  record.done = true;
  record.committed = !!record.branch;
  world = next;
  index = record.dest;
}
function liveMonitor(n) {
  const variables = varsOf(project);
  if (!variables.length && !freeNode(n) && !n.chapterId && !n.route) return '';
  const status = modeOf(n) === 'fixed' ? '固定演出' : modelOn(n) ? '模型 · ' + freedom[modeOf(n)] : '本地规则';
  const pool = motionOptions(n);
  return `<div class="worldMonitor">${n.route ? `<div class="trackNow">${icon('branch', 15)} ${esc(n.route)}</div>` : ''}<div class="row split"><b>${esc(status)}</b>${variables.length ? button('tryState', '调整试演值', 'sliders', 'minor small') : ''}</div>
 ${variables.map((v) => `<div class="stat"><span>${esc(v.name)}</span><progress max="10" value="${world[v.id]}"></progress><em>${world[v.id]} / 10</em></div>`).join('')}
 ${modelOn(n) && pool.items.length ? `<small class="motionSummary">${icon('motion', 14)}${pool.automatic ? 'AI 自动匹配' : '指定动作'} · ${pool.items.length} 项${pool.items[0].use === 'preview' ? '（仅分镜预演）' : ''}</small>` : ''}
 ${freeNode(n) && !modelOn(n) ? `<button class="plugAI" data-cmd="listenAI">${icon('magic')}启用演出模型，体验自由交谈</button>` : ''}</div>`;
}
function testValues() {
  const vs = varsOf(project);
  form(
    '调整试演值',
    `<small>用于直接测试条件分支。只改变这一次排演，重新开始会恢复编剧设置的初始值。</small>${vs.map((v, i) => `<label>${esc(v.name)}<input name="v${i}" type="number" min="0" max="10" required value="${world[v.id]}"></label>`).join('')}`,
    (data) => {
      world = Object.fromEntries(vs.map((v, i) => [v.id, Number(data['v' + i])]));
      dialog.close();
      refresh();
    },
  );
}
function suggestionBox(n) {
  const choices = n.branches
    .map((b, i) => (canTake(b) ? button('try', b.example, '', 'chip', `data-index="${i}"`) : ''))
    .join('');
  return (
    sideSuggestions(n) +
    (!(modeOf(n)==='fixed' || n.timeout) && ((modelOn(n) && n.kind !== 'ai') || n.branches.length > 4 || n.branches.some((b) => b.example.length > 40))
      ? `<details class="hints"><summary>查看可选说法</summary><div class="suggest">${choices}</div></details>`
      : `<div class="suggest">${choices}</div>`)
  );
}
