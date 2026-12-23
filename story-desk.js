// Navigation for long scripts. The outline and search reference the live board;
// camera, layout, connections and script editing remain owned by createUnified.
function createStoryDesk({
  shell,
  area,
  world,
  bar,
  jump,
  nav,
  state,
  scene,
  groups,
  editing,
  e,
  num,
  button,
  visit,
  refit,
  save,
  chapterNotes,
}) {
  const work = area.parentElement;
  const shade = document.createElement('div');
  shade.className = 'sdShade';
  shade.hidden = true;
  const overview = document.createElement('section');
  overview.className = 'sdOverview';
  overview.hidden = true;
  overview.setAttribute('aria-label', '全剧总览');
  work.append(shade, overview);
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', '剧本目录');
  const show = () =>
    shell.classList.contains('storyDesk') && !shell.classList.contains('inRoles') && !editing();
  const enabled = () =>
    (project.chapters?.length || 0) >= 4 &&
    !!(state().dagLayout || state().deskMode || project.nodes.length >= 24);
  const current = () => groups()?.find((g) => g.ch.id === state().selectedChapter) || groups()?.[0];
  const narrow = () => area.clientWidth < 1090;
  const onMobile = () => area.clientWidth <= 600 && !state().graphMobile;
  const title = (g) => g.ch.title || g.ch.name || '未命名章节';
  const paths = {
    dots: 'M6 12a.9.9 0 1 1-1.8 0 .9.9 0 0 1 1.8 0Zm7 0a.9.9 0 1 1-1.8 0 .9.9 0 0 1 1.8 0Zm7 0a.9.9 0 1 1-1.8 0 .9.9 0 0 1 1.8 0Z',
    list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.4 M3 12h.4 M3 18h.4',
    outline: 'M4 4h16v16H4z M10 4v16 M6.5 8h1 M6.5 12h1 M6.5 16h1',
    find: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2.2 5.3L21 21',
    grid: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
    eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    verify: 'M9 3h6v4H9z M8 5H5v16h14V5h-3 M8.5 13l2.5 2.5 5-5',
    left: 'M15 6l-6 6 6 6',
    right: 'M9 6l6 6-6 6',
    collapse: 'M17 6l-6 6 6 6M6 5v14',
    center: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15',
    merge: 'M3 5h7v5H3Zm11 9h7v5h-7ZM10 7.5h4.5a2 2 0 0 1 2 2V14',
  };
  const ic = (n, w = 16) =>
    paths[n]
      ? `<svg width="${w}" height="${w}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="${paths[n]}"/></svg>`
      : icon(n, w);
  const action = (a, label, symbol, cls = '', extra = '') =>
    `<button type="button" data-sd="${a}" class="${cls}" aria-label="${label}" title="${label}" ${extra}>${ic(symbol, 17)}</button>`;
  let drawer = false,
    query = '',
    highlight = 0,
    menu = '',
    previousScroll = 0,
    navSize = 0;
  const searchInput = () => nav.querySelector('input');
  // A reading view over the same nodes and exits. It never stores a second script.
  const reader = document.createElement('section');
  let lastY = 0,
    lastFocus = '';
  reader.hidden = true;
  reader.setAttribute('aria-label', '本章节点清单');
  reader.className = 'sdReader';
  work.append(reader);
  function reading() {
    return show() && (area.clientWidth <= 600 ? !state().graphMobile : !!state().nodeList);
  }
  const nodeTitle = (n) => n.name || '未命名节点';
  const kindColors = {
    dialogue: 'dialogue',
    choice: 'choice',
    ai: 'ai',
    condition: 'condition',
    variable: 'variable',
    video: 'video',
    ending: 'ending',
  };
  let spyRaf = 0;
  function updateStructActive() {
    if (reader.hidden) return;
    const rows = [...reader.querySelectorAll('article[data-sd-row]')];
    if (!rows.length) return;
    const topEdge = reader.getBoundingClientRect().top + 110;
    let activeId = rows[0].dataset.sdRow;
    for (const row of rows) {
      if (row.getBoundingClientRect().top <= topEdge) activeId = row.dataset.sdRow;
      else break;
    }
    reader.querySelectorAll('[data-sd-jump]').forEach((btn) => {
      const hit = btn.dataset.sdJump === activeId;
      btn.classList.toggle('isHere', hit);
      if (hit) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
  }
  reader.addEventListener(
    'scroll',
    () => {
      if (spyRaf) return;
      spyRaf = requestAnimationFrame(() => {
        spyRaf = 0;
        updateStructActive();
      });
    },
    { passive: true },
  );
  function readerHTML(g) {
    if (!g) return '';
    const number = (n) => num(project.nodes.indexOf(n));
    const kindOf = (n) => n.kind || (n.ending ? 'ending' : 'choice');
    const jumpTo = (dest) => {
      if (!dest) return '<small class="sdUnlinked">待连接</small>';
      const chapter = groups().find((h) => h.ch.id === dest.chapterId);
      const isCross = chapter && chapter !== g;
      const caption = isCross ? '第 ' + num(chapter.i) + ' 章 · ' : '';
      return `<button type="button" class="sdDestChip${isCross ? ' isCross' : ''}" data-sd-go="${e(dest.id)}" title="定位到${e(nodeTitle(dest))}">${ic('arrow', 13)}<span>${e(caption + nodeTitle(dest))}</span></button>`;
    };
    function noteSection(chapter, name) {
      const notes = chapterNotes(chapter);
      return notes.length
        ? `<details class="sdNotes" data-scope="${chapter ? 'chapter' : 'all'}"><summary>${name} · ${notes.length}</summary>
      ${notes.map((note) => `<textarea aria-label="${name}" data-sd-note="${note.index}" maxlength="2000" rows="3" placeholder="记录人物设定、表演提示…">${e(note.text)}</textarea>`).join('')}
      </details>`
        : '';
    }
    const memos = noteSection(g.ch.id, '本章便签') + noteSection(null, '全剧便签');
    const choiceCount = g.nodes.filter((n) => ['choice', 'ai', 'condition'].includes(kindOf(n))).length;
    const endingCount = g.nodes.filter((n) => kindOf(n) === 'ending').length;
    const beatCount = g.nodes.reduce(
      (sum, n) => sum + (n.pages?.length ? n.pages.length : n.line && !['variable', 'video', 'condition'].includes(kindOf(n)) ? 1 : 0),
      0,
    );
    const outTargets = [];
    for (const n of g.nodes) {
      for (const b of n.branches) {
        const dest = scene(b.to);
        const cg = dest && groups().find((h) => h.ch.id === dest.chapterId);
        if (cg && cg !== g && !outTargets.some((x) => x.ch.id === cg.ch.id)) outTargets.push(cg);
      }
    }
    const crossChips = outTargets.length
      ? outTargets.map((cg) => `<button type="button" class="sdHeroCross" data-sd-chapter="${cg.i}">→ 第 ${num(cg.i)} 章</button>`).join('')
      : '';
    const structItems = g.nodes
      .map((n, idx) => {
        const k = kindOf(n);
        const meta =
          k === 'ending'
            ? '结局'
            : ['choice', 'ai', 'condition'].includes(k) && n.branches.length
              ? n.branches.length + (k === 'condition' ? ' 路' : ' 选')
              : n.pages?.length
                ? n.pages.length + ' 页'
                : '';
        return `<button type="button" class="sdStructItem${idx === 0 ? ' isHere' : ''}" data-sd-jump="${e(n.id)}" data-kind="${e(kindColors[k] || 'choice')}">
          <i class="sdDot" aria-hidden="true"></i>
          <span class="sdStructNum">${number(n)}</span>
          <span class="sdStructTitle">${e(nodeTitle(n))}</span>
          ${meta ? `<small>${e(meta)}</small>` : ''}
        </button>`;
      })
      .join('');
    const hero = `<header class="sdChapHero">
      <div class="sdChapEyebrow"><span>第 ${num(g.i)} 章</span>${crossChips}</div>
      <h2>${e(title(g))}</h2>
      ${g.ch.goal ? `<p class="sdChapGoal">${e(g.ch.goal)}</p>` : ''}
      <div class="sdChapStats">
        <span><b>${g.nodes.length}</b> 节点</span>
        <span><b>${choiceCount}</b> 分支点</span>
        <span><b>${endingCount}</b> 结局</span>
        <span><b>${beatCount}</b> 段对白</span>
      </div>
      ${g.nodes.length ? `<div class="sdJumpChips" aria-label="本章节点快速跳转">${g.nodes.map((n) => `<button type="button" data-sd-jump="${e(n.id)}" data-kind="${e(kindColors[kindOf(n)] || 'choice')}">${number(n)} ${e(nodeTitle(n))}</button>`).join('')}</div>` : ''}
    </header>`;
    const renderScript = (n, kind) => {
      if (['variable', 'condition', 'video'].includes(kind)) {
        const text = kind === 'video' ? n.videoName || n.line : n.line;
        return text ? `<div class="sdLogicNote">${e(text)}</div>` : '';
      }
      const rows = n.pages?.length
        ? n.pages.map((p) => {
            const raw = (p.name || '').trim();
            const who = raw || '旁白';
            return { who, isNarr: who === '旁白', text: p.text || p.line || '' };
          })
        : n.line
          ? [{ who: '旁白', isNarr: true, text: n.line }]
          : [];
      if (!rows.length) return '';
      return `<div class="sdPageLines">${rows
        .map((r) => {
          const rc = DialoguePages.colorOf(r.who);
          return `<div class="sdPageRow${r.isNarr ? ' isNarrator' : ''}" style="--spk:${e(rc)}">
            <span class="sdSpeaker${r.isNarr ? ' isNarrator' : ''}">${e(r.who)}：</span>
            <span class="sdLineText">${e(r.text)}</span>
          </div>`;
        })
        .join('')}</div>`;
    };
    const cards =
      g.nodes
        .map((n) => {
          const kind = kindOf(n);
          const auto = ['dialogue', 'video', 'variable'].includes(kind);
          const cast =
            n.pages?.length
              ? Array.from(new Set(n.pages.map((p) => (p.name || '').trim() || '旁白'))).join('、')
              : '';
          const metaParts = [];
          if (n.pages?.length) metaParts.push(n.pages.length + ' 页');
          if (n.timeout) metaParts.push('限时 ' + n.timeout + ' 秒');
          if (cast) metaParts.push(cast);
          const exits = n.branches
            .map((b, i) => {
              const guard = flagDesc(b);
              const opt = auto ? '自动衔接' : b.example || '路线 ' + num(i);
              return `<div class="sdExit${auto ? ' sdAuto' : ''}">
        <div class="sdExitOpt">${auto ? '' : '<i>' + num(i) + '</i>'}<span>${e(opt)}</span></div>${jumpTo(scene(b.to))}
        ${auto ? '' : `<button type="button" data-rule="${e(n.id)}" data-edge="${i}" class="${guard ? 'sdSet' : ''}" title="编辑条件与后果">${ic('sliders', 13)}<span>${e(guard || '设条件')}</span></button>`}
        </div>`;
            })
            .join('');
          const exitBlock = auto
            ? ''
            : exits
              ? `<div class="sdExits"><div class="sdExitHead">分支走向 · ${n.branches.length}${kind === 'condition' ? ' 条路线' : ' 个选项'}</div>${exits}</div>`
              : kind !== 'ending'
                ? `<div class="sdExits sdExitsEmpty"><button type="button" data-connect="${e(n.id)}">${ic('plus', 14)}接下一节点</button></div>`
                : '';
          return `<article data-sd-row="${e(n.id)}" data-kind="${e(kind)}">
        <div class="sdRowTop"><button type="button" class="sdOpenNode" data-sd-edit="${e(n.id)}" title="编辑节点">
        ${!['variable', 'condition', 'video'].includes(kind) ? scenePhoto(n) : ''}
        <div class="sdNodeHead">
          <div class="sdNodeMeta"><b class="sdNum">${number(n)}</b><em class="sdKindPill" data-kind="${e(kind)}">${e(kinds[kind] || '节点')}</em>${metaParts.length ? `<small>${e(metaParts.join(' · '))}</small>` : ''}</div>
          <strong>${e(nodeTitle(n))}</strong>
        </div></button>
        <div class="sdRowActions">
          <button type="button" data-pip-node="${e(n.id)}" aria-label="试演此节点" title="从这里试演">${ic('play', 14)}<span>试演</span></button>
          <button type="button" data-sd-edit="${e(n.id)}" aria-label="编辑节点" title="编辑节点">${ic('pen', 14)}<span>编辑</span></button>
        </div></div>
        ${renderScript(n, kind)}${exitBlock}
      </article>`;
        })
        .join('') || '<div class="sdNone">本章还没有节点</div>';
    const nextGroup = groups()[g.i + 1];
    const rail = g.nodes.length
      ? `<aside class="sdStructRail" aria-label="本章结构导航"><div class="sdStructHead"><b>本章结构</b><small>${g.nodes.length} 节点</small></div><nav class="sdStructList">${structItems}</nav></aside>`
      : '';
    return `<div class="sdPaper${rail ? ' hasRail' : ''}">${rail}<div class="sdStream">${hero}${memos}${cards}
    <div class="sdReaderEnd">${button('addScene', ic('plus') + '添加节点', '', 'data-chapter="' + e(g.ch.id) + '"')}${nextGroup ? `<button type="button" data-sd="next">下一章 · ${e(title(nextGroup))}${ic('right')}</button>` : ''}</div></div></div>`;
  }
  let lastSwitchBox = null;
  let switchPending = false;
  function captureSwitchBox() {
    const active = bar.querySelector('.sdSwitch button[aria-pressed="true"]');
    if (active && active.offsetWidth) {
      lastSwitchBox = { x: active.offsetLeft, w: active.offsetWidth };
    }
  }
  function syncSwitchThumb(animate = true) {
    const sw = bar.querySelector('.sdSwitch');
    const thumb = sw?.querySelector('.sdSwitchThumb');
    const active = sw?.querySelector('button[aria-pressed="true"]');
    if (!sw || !thumb || !active || !active.offsetWidth) return;
    const x = active.offsetLeft;
    const w = active.offsetWidth;
    const shouldSlide =
      animate &&
      switchPending &&
      lastSwitchBox &&
      (Math.abs(lastSwitchBox.x - x) > 0.5 || Math.abs(lastSwitchBox.w - w) > 0.5);
    thumb.style.transform = `translate3d(${x}px, 0, 0)`;
    thumb.style.width = `${w}px`;
    if (shouldSlide && typeof thumb.animate === 'function') {
      thumb.animate(
        [
          { transform: `translate3d(${lastSwitchBox.x}px, 0, 0)`, width: `${lastSwitchBox.w}px` },
          { transform: `translate3d(${x}px, 0, 0)`, width: `${w}px` },
        ],
        { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      switchPending = false;
    }
    if (!switchPending || (Math.abs((lastSwitchBox?.x ?? x) - x) <= 0.5 && Math.abs((lastSwitchBox?.w ?? w) - w) <= 0.5)) {
      lastSwitchBox = { x, w };
    }
  }
  window.addEventListener('resize', () => {
    switchPending = false;
    syncSwitchThumb(false);
  }, { passive: true });
  function syncReader(force = false) {
    const listOn = reading();
    const g = current();
    if (listOn && (reader.hidden || force)) {
      const y = reader.dataset.chapter === g?.ch.id ? (reader.hidden ? lastY : reader.scrollTop) : 0;
      const scopes =
        reader.dataset.chapter === g?.ch.id
          ? [...reader.querySelectorAll('.sdNotes[open]')].map((el) => el.dataset.scope)
          : [];
      reader.innerHTML = readerHTML(g);
      for (const note of reader.querySelectorAll('.sdNotes')) note.open = scopes.includes(note.dataset.scope);
      reader.dataset.chapter = g?.ch.id;
      reader.hidden = false;
      reader.scrollTop = y;
      updateStructActive();
      if (lastFocus) {
        const btn = [...reader.querySelectorAll('.sdOpenNode')].find((b) => b.dataset.sdEdit === lastFocus);
        btn?.focus({ preventScroll: true });
        lastFocus = '';
      }
    }
    reader.hidden = !listOn;
    shell.classList.toggle('sdReading', listOn);
    shell.classList.toggle('listStory', listOn);
    bar.querySelector('[data-sd=read]')?.setAttribute('aria-pressed', String(listOn));
    bar.querySelector('[data-sd=merge]')?.setAttribute('aria-pressed', String(!listOn && !!state().wideView));
    bar.querySelector('[data-sd=draw]')?.setAttribute('aria-pressed', String(!listOn && !state().wideView));
    syncSwitchThumb(true);
  }
  function setRead(mode) {
    if (mode === 'read') {
      if (area.clientWidth <= 600) state().graphMobile = false;
      else state().nodeList = true;
      state().wideView = false;
      visit(current());
    } else if (mode === 'merge') {
      state().nodeList = false;
      if (area.clientWidth <= 600) state().graphMobile = true;
      visit(null, '', false, { merge: true });
    } else {
      if (area.clientWidth <= 600) state().graphMobile = true;
      else state().nodeList = false;
      state().wideView = false;
      visit(current());
    }
    save();
  }
  function locate(id) {
    const el = [...reader.querySelectorAll('[data-sd-row]')].find((x) => x.dataset.sdRow === id);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.querySelector('button')?.focus({ preventScroll: true });
    el.classList.add('sdFound');
    setTimeout(() => el.classList.remove('sdFound'), 2300);
  }

  function prepare(s, on) {
    const use = on && enabled();
    shell.classList.toggle('storyDesk', use);
    if (!use || editing()) {
      drawer = false;
      menu = '';
      if (!reader.hidden) lastY = reader.scrollTop;
      overview.hidden = shade.hidden = nav.hidden = reader.hidden = true;
      shell.classList.remove('sdReading', 'sdWide');
      shell.classList.remove('sdIndex', 'sdDock', 'sdOpen');
      return;
    }
    if (!s.deskMode) {
      s.deskMode = true;
      // The legacy camera was fitted to a single row of all chapters.
      s.fit = true;
    }
    if (!project.chapters.some((c) => c.id === s.selectedChapter))
      s.selectedChapter = project.chapters.find((c) => s.open.includes(c.id))?.id || project.chapters[0].id;
    if (!s.wideView && !s.open.includes(s.selectedChapter)) s.open.push(s.selectedChapter);
  }
  function layout() {
    if (!show()) return;
    const dock = !narrow() && !state().navClosed;
    if (dock) drawer = false;
    const open = dock || drawer;
    nav.hidden = !open;
    shade.hidden = !drawer;
    shell.classList.toggle('sdDock', dock);
    shell.classList.toggle('sdOpen', open);
    bar.querySelector('[data-sd=outline]')?.setAttribute('aria-expanded', String(open));
    syncReader();
    if (open && navSize !== nav.clientHeight) keepVisible();
    navSize = nav.clientHeight;
  }
  function frame() {
    const L = shell.classList.contains('sdDock') ? nav.offsetWidth : 0;
    const ref = work.querySelector('.sdRefBar:not([hidden])');
    const T = bar.getBoundingClientRect().bottom - area.getBoundingClientRect().top + (ref ? 48 : 0);
    const side = area.clientWidth > 900 && shell.classList.contains('pipOpen') ? 356 : 0;
    const availW = Math.max(0, area.clientWidth - L - side);
    const availH = Math.max(0, area.clientHeight - T - 54);
    const padX = Math.max(18, Math.min(48, Math.round(availW * 0.042)));
    const padT = Math.max(16, Math.min(34, Math.round(availH * 0.045)));
    const padB = Math.max(66, Math.min(84, 54 + Math.round(availH * 0.04)));
    return { L: L + padX, T: T + padT, R: area.clientWidth - padX - side, B: area.clientHeight - padB };
  }
  function keepVisible() {
    const list = nav.querySelector('.sdList');
    if (!list) return;
    list.scrollTop = previousScroll;
    const sel = list.querySelector('.dagNow');
    if (!sel) return;
    const a = sel.getBoundingClientRect(),
      b = list.getBoundingClientRect();
    if (a.top < b.top) list.scrollTop -= b.top - a.top;
    else if (a.bottom > b.bottom) list.scrollTop += a.bottom - b.bottom;
  }
  function toolbar(s, wires, model, idx) {
    const view = (cmd, txt, sym, val, cls = '') =>
      button(cmd, ic(sym) + txt + '<i>' + ic('check', 14) + '</i>', cls, `aria-pressed="${!!val}"`);
    const allOpen = s.open.length >= (project.chapters?.length || 1);
    const count = project.nodes.length;
    return `<div class="sdTrail">
      <div class="sdNavGroup" role="group" aria-label="大纲与搜索">
        ${action('outline', '章节目录', 'outline', 'sdOutline')}
        ${action('search', '搜索章节、节点和台词 (Ctrl+K)', 'find', 'sdSearch')}
      </div>
      <div class="sdChapterCapsule" role="group" aria-label="章节切换">
        <button type="button" data-sd="home" title="返回本章并居中" class="sdHere"></button>
        ${button('renameChapter', ic('pen', 15), 'sdRename', 'title="重命名章节" aria-label="重命名章节" data-chapter="' + e(s.selectedChapter) + '"')}
        <div class="sdStep">${action('prev', '上一章', 'left')}${action('next', '下一章', 'right')}</div>
      </div>
    </div>
    <div class="sdTools">
      <div class="sdCluster sdBuild" role="group" aria-label="章节与变量">
      ${button('addChapter', ic('plus') + '<span>添加章节</span>', 'newChapter', 'aria-label="添加章节" title="新建章节"')}
      ${button('chapterRoutes', ic('route') + '<span>章节去向</span>', 'sdRoutes', 'title="设置章节入口和去向" aria-label="章节去向" data-chapter="' + e(s.selectedChapter) + '"')}
      <button type="button" data-cmd="variables" class="sdVarsBtn" aria-label="状态变量" title="管理好感、信任与状态变量">${ic('sliders')}<span>变量</span></button>
      ${s.wideView ? button('all', ic('center') + '<span>总览全图</span>', 'sdMergeFit', 'title="适应画布完整查看所有章节的超大流程图 (快捷键 F)"') : ''}
      </div>
      <div class="sdCluster sdDisplay" role="group" aria-label="画布显示">
      <div class="sdSwitch" role="group" aria-label="画布模式">
        <i class="sdSwitchThumb" aria-hidden="true"></i>
        <button type="button" data-sd="draw" aria-label="连线图" title="单章连线图 · 专注编辑当前章节点与台词">${ic('branch')}<span>连线图</span></button>
        <button type="button" data-sd="merge" aria-label="合并视图" title="合并视图 · 把每一章的流程图放在同一张大图里，方便全局展示与跨章开发">${ic('merge')}<span>合并视图</span></button>
        <button type="button" data-sd="read" aria-label="节点清单" title="节点清单 · 线性查看台词、选项与条件">${ic('list')}<span>节点清单</span></button>
      </div>
      <button type="button" data-sd="view" aria-expanded="false" aria-label="视图" title="视图">${ic('eye', 17)}<span>视图</span>${ic('down', 13)}</button>
      ${action('more', '剧本工具', 'dots', 'sdMore', 'aria-expanded="false"')}
      </div>
    </div>
    <div class="sdPanel" data-panel="view" hidden>
      <b>画布视图</b>
      <button type="button" data-sd="home">${ic('center')}${s.wideView ? '返回本章' : '居中本章<kbd>F</kbd>'}</button>
      <button type="button" data-dag-fit data-sd="all">${ic('expand')}查看全部连线</button>
      ${button('chapterRoutes', ic('route') + '章节去向', 'sdSmall', 'data-chapter="' + e(s.selectedChapter) + '"')}
      ${button('renameChapter', ic('pen') + '重命名章节', 'sdSmall', 'data-chapter="' + e(s.selectedChapter) + '"')}
      <hr>
      ${view('wires', '显示连线', 'branch', wires, 'wireSwitch')}
      ${view('compactGraph', '精简卡片', 'grid', s.compact, 'compactSwitch')}
      ${view('dagLayout', '自动横排', 'route', s.dagLayout, 'dagSwitch')}
      <hr>
      ${button('expandChapters', ic('outline') + (allOpen ? '收起所有章节' : '展开所有章节'), 'allChapters')}
      ${s.places?.length || s.frames?.length ? button('arrange', ic('reset') + '恢复自动排列') : ''}
    </div>
    <div class="sdPanel" data-panel="more" hidden>
      <b>剧本工具</b>
      <button type="button" data-sd="addNote">${ic('note')}添加本章便签</button>
      <button type="button" data-cmd="chapters">${ic('script')}章节管理</button>
      <button type="button" data-cmd="variables">${ic('sliders')}状态变量</button>
      <button type="button" data-cmd="liveConfig">${ic('magic')}演出模型${model ? '<small>已启用</small>' : ''}</button>
      <hr>
      <div class="sdJump"></div>
    </div>`;
  }
  function updateTitle() {
    const g = current(),
      s = state();
    if (!g) return;
    const focus = bar.querySelector('.sdHere');
    if (!focus) return;
    focus.innerHTML =
      s.wideView && !onMobile()
        ? `${ic('merge')}<strong>全剧</strong><small>${groups().length} 章 · ${project.nodes.length} 节点</small>`
        : `<em>${num(g.i)}</em><strong>${e(title(g))}</strong><small>${g.nodes.length} 个节点</small>`;
    bar.querySelector('[data-sd=merge]')?.setAttribute('aria-pressed', String(!reading() && !!s.wideView));
    bar.querySelector('[data-sd=draw]')?.setAttribute('aria-pressed', String(!reading() && !s.wideView));
    bar.querySelector('[data-sd=prev]').disabled = g.i === 0;
    bar.querySelector('[data-sd=next]').disabled = g.i === groups().length - 1;
    const newButton = bar.querySelector('[data-unify=addScene]');
    if (newButton) {
      newButton.dataset.chapter = g.ch.id;
      newButton.title = '在「' + title(g) + '」添加节点';
    }
    for (const frame of world.querySelectorAll('[data-cframe]'))
      frame.classList.toggle('sdCurrent', frame.dataset.cframe === g.ch.id);
    shell.classList.toggle('sdWide', !!s.wideView);
    syncSwitchThumb(true);
  }
  const kinds = {
    dialogue: '对话',
    choice: '选择',
    ending: '结局',
    condition: '条件',
    variable: '变量',
    video: '视频',
    ai: 'AI 对话',
  };
  function list() {
    const list = nav.querySelector('.sdList');
    if (!list) return;
    const key = query.trim().toLocaleLowerCase();
    const has = (v) =>
      String(v || '')
        .toLocaleLowerCase()
        .includes(key);
    const now = current();
    const items = [],
      mentions = [];
    for (const g of groups()) {
      const name = title(g),
        id = e(g.ch.id);
      if (!key || has(name) || has(num(g.i)))
        items.push(
          `<button type="button" data-dag-chapter="${id}" class="sdChapter${now === g ? ' dagNow' : ''}" ${now === g ? 'aria-current="true"' : ''} title="${e(name)} · ${g.nodes.length} 个节点"><span>${num(g.i)}</span><strong>${e(name)}</strong><small>${g.nodes.length}</small></button>`,
        );
      if (!key) continue;
      for (const n of g.nodes) {
        const texts = [
          n.name,
          n.line,
          ...(n.pages || []).flatMap((p) => [p.name, p.line, p.text]),
          ...n.branches.map((b) => b.example),
        ];
        const match = texts.find(has);
        if (!match && !has(num(project.nodes.indexOf(n)))) continue;
        const kind = n.kind || (n.ending ? 'ending' : 'choice');
        const start = Math.max(0, (match || '').toLowerCase().indexOf(key) - 5);
        const detail = match && match !== n.name ? (start ? '…' : '') + match.slice(start, start + 50) : name;
        (has(n.name) ? items : mentions).push(
          `<button type="button" data-dag-chapter="${id}" data-sd-node="${e(n.id)}" class="sdResult" title="${e(name + ' · ' + n.name + '\n' + (match || ''))}"><strong>${e(n.name)}</strong><small>${num(g.i)} · ${kinds[kind] || '节点'}　${e(detail)}</small></button>`,
        );
      }
    }
    items.push(...mentions);
    highlight = 0;
    list.innerHTML =
      items.join('') || '<div class="sdNone">没有匹配的内容<br><small>试试章节名、台词或选项</small></div>';
    nav.querySelector('.sdCount').textContent = key ? items.length + ' 项结果' : '章节目录';
    nav.querySelector('[data-sd=clear]').hidden = !key;
    if (key) list.firstElementChild?.classList.add('sdMatch');
    else keepVisible();
  }
  function render() {
    if (!show()) {
      nav.hidden = true;
      return;
    }
    if (!query) previousScroll = nav.querySelector('.sdList')?.scrollTop || 0;
    menu = '';
    const all = groups();
    const jumpBox = bar.querySelector('.sdJump');
    if (jumpBox) {
      jumpBox.append(jump);
      const clips = jump.querySelector('[data-uquick]');
      if (clips?.options.length <= 1) {
        clips.hidden = true;
        jump.insertAdjacentHTML(
          'beforeend',
          '<small class="sdEmptyMoves">尚未绑定动作。打开对话节点，选择末页动作后可在这里查找引用。</small><button data-wf="motions">' +
            ic('run', 15) +
            '浏览动作库</button>',
        );
      }
    }
    nav.innerHTML = `<div class="sdNavTop">
      <div class="sdHeading"><b>剧本大纲</b><small>${all.length} 章</small>${action('outline', '收起目录', 'collapse')}</div>
      <div class="sdFind">${ic('find', 16)}<input type="search" value="${e(query)}" placeholder="搜索节点或台词" aria-label="搜索章节、节点、台词或选项" autocomplete="off" maxlength="120" spellcheck="false"><kbd>⌘K</kbd>${action('clear', '清空搜索', 'close')}</div>
    </div>
    <div class="sdLabel"><span class="sdCount" aria-live="polite">章节目录</span>${button('addChapter', ic('plus', 17), 'sdPlus', 'aria-label="新建章节" title="新建章节"')}</div>
    <div class="sdList"></div>
    <div class="sdNavEnd"><button type="button" data-cmd="variables">${ic('sliders')}变量</button></div>`;
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) nav.querySelector('kbd').textContent = 'Ctrl K';
    syncReader(true);
    layout();
    list();
    updateTitle();
  }
  function summary() {
    const all = groups();
    const ends = (arr) => arr.filter((n) => n.ending || n.kind === 'ending').length;
    const opts = (arr) =>
      arr.filter((n) => ['choice', 'ai', 'condition'].includes(n.kind) || n.branches.length > 1).length;
    const cells = all.map((g) => {
      const targets = new Set();
      for (const n of g.nodes)
        for (const b of n.branches) {
          const dest = project.nodes.find((k) => k.id === b.to)?.chapterId;
          if (dest && dest !== g.ch.id) targets.add(dest);
        }
      for (const dest of g.ch.routes || []) if (dest.to && dest.to !== g.ch.id) targets.add(dest.to);
      const next = all.filter((o) => targets.has(o.ch.id)).map((o) => num(o.i));
      const cnt = ends(g.nodes),
        branches = opts(g.nodes);
      const ticks = g.nodes
        .map(
          (n) => `<i data-kind="${e(n.kind || (n.ending ? 'ending' : 'choice'))}" title="${e(n.name)}"></i>`,
        )
        .join('');
      return `<button type="button" data-dag-chapter="${e(g.ch.id)}" ${g === current() ? 'aria-current="true"' : ''}><div><em>${num(g.i)}</em><b>${e(title(g))}</b>${ic('right')}</div><div class="sdTrack">${ticks}</div><div class="sdStats">${g.nodes.length} 节点 · ${branches} 分支点 · ${cnt} 结局</div>
      <small>${next.length ? '前往第 ' + next.join('、') + ' 章' : g.ch.routes?.length ? '按章节条件跳转' : g.nodes.length ? '无跨章连线' : '还没有节点'}</small></button>`;
    });
    const names = {
      dialogue: '对话',
      video: '视频',
      choice: '选择',
      ai: 'AI 对话',
      condition: '条件',
      variable: '变量',
      ending: '结局',
    };
    const inUse = new Set(project.nodes.map((n) => n.kind || (n.ending ? 'ending' : 'choice')));
    const legend = Object.entries(names)
      .filter(([kind]) => inUse.has(kind))
      .map(([kind, name]) => `<span><i data-kind="${kind}"></i>${name}</span>`)
      .join('');
    overview.innerHTML = `<div class="sdSummary"><header><h2>全剧总览</h2>${action('close', '返回画布', 'close')}</header>
      <div class="sdSummaryMeta"><p>${all.length} 章　/　${project.nodes.length} 个节点　/　${opts(project.nodes)} 个分支点　/　${ends(project.nodes)} 个结局</p><div class="sdTrack sdLegend">${legend}</div></div>
      <div class="sdGrid">${cells.join('')}</div>
      <footer><button type="button" data-sd="all">${ic('branch')}查看全部连线</button><button type="button" data-cmd="validate">${ic('verify')}剧情检查</button></footer></div>`;
    overview.hidden = false;
    shell.classList.add('sdIndex');
    overview.querySelector('[data-sd=close]').focus({ preventScroll: true });
    overview.scrollTop = 0;
  }
  function popup(id = '') {
    menu = id;
    for (const p of bar.querySelectorAll('[data-panel]')) {
      p.hidden = p.dataset.panel !== id;
      bar.querySelector('[data-sd=' + p.dataset.panel + ']').setAttribute('aria-expanded', String(!p.hidden));
    }
  }
  function closeDrawer() {
    if (drawer) {
      drawer = false;
      layout();
    }
  }
  function closeSummary() {
    if (!overview.hidden) {
      overview.hidden = true;
      shell.classList.remove('sdIndex');
      overview.innerHTML = '';
    }
  }
  function find() {
    if (nav.hidden) {
      drawer = true;
      layout();
    }
    const input = searchInput();
    input?.focus();
    input?.select();
  }
  function go(g, id = '', fromPip = false) {
    if (!g) return;
    closeDrawer();
    closeSummary();
    query = '';
    visit(g, id, fromPip);
    if (!id && reading()) reader.scrollTop = 0;
  }
  function onClick(ev) {
    if (!show() || ev.target.matches('.chapterTitleInput')) return;
    const b = ev.target.closest('button');
    const cmd = b?.dataset.sd;
    const inDesk =
      b &&
      (bar.contains(b) ||
        nav.contains(b) ||
        overview.contains(b) ||
        reader.contains(b) ||
        b.hasAttribute('data-sd-go'));
    if (menu && !bar.querySelector('[data-panel="' + menu + '"]')?.contains(ev.target) && menu !== cmd)
      popup();
    if (b?.hasAttribute('data-sd-jump')) {
      ev.stopPropagation();
      const targetId = b.dataset.sdJump;
      const row = [...reader.querySelectorAll('article[data-sd-row]')].find((el) => el.dataset.sdRow === targetId);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'start' });
        reader.querySelectorAll('article.sdFound').forEach((el) => el.classList.remove('sdFound'));
        row.classList.add('sdFound');
        reader.querySelectorAll('[data-sd-jump]').forEach((el) => el.classList.toggle('isHere', el.dataset.sdJump === targetId));
        setTimeout(() => row.classList.remove('sdFound'), 1800);
      }
      return;
    }
    if (b?.hasAttribute('data-sd-chapter')) {
      ev.stopPropagation();
      go(groups()[Number(b.dataset.sdChapter)]);
      return;
    }
    if (!inDesk) {
      if (!nav.contains(ev.target)) closeDrawer();
      return;
    }
    if (b.dataset.sdEdit) {
      ev.stopPropagation();
      lastY = reader.scrollTop;
      lastFocus = b.dataset.sdEdit;
      [...world.querySelectorAll('[data-us]')].find((el) => el.dataset.us === b.dataset.sdEdit)?.click();
      return;
    }
    if (b.dataset.sdGo) {
      ev.stopPropagation();
      const n = scene(b.dataset.sdGo);
      if (n)
        go(
          groups().find((o) => o.ch.id === n.chapterId),
          n.id,
          !!b.closest('.pipHead'),
        );
      return;
    }
    if (!cmd && !b.hasAttribute('data-dag-chapter')) {
      popup();
      closeDrawer();
      closeSummary();
      return;
    }
    ev.stopPropagation();
    const g = current();
    if (cmd === 'view' || cmd === 'more') {
      popup(menu === cmd ? '' : cmd);
      return;
    }
    popup();
    if (b.hasAttribute('data-dag-chapter')) {
      captureSwitchBox();
      switchPending = true;
      go(
        groups().find((x) => x.ch.id === b.dataset.dagChapter),
        b.dataset.sdNode,
      );
      return;
    }
    if (cmd === 'outline') {
      if (narrow()) {
        drawer = !drawer;
        layout();
      } else {
        state().navClosed = !nav.hidden;
        drawer = false;
        layout();
        refit();
        save();
      }
    } else if (cmd === 'overview' || cmd === 'all') {
      closeSummary();
      closeDrawer();
      if (area.clientWidth <= 600) state().graphMobile = true;
      state().nodeList = false;
      visit(null);
    } else if (cmd === 'addNote') {
      work.querySelector('[data-wf=note]')?.click();
    } else if (cmd === 'read' || cmd === 'draw' || cmd === 'merge') {
      captureSwitchBox();
      switchPending = true;
      setRead(cmd);
    } else if (cmd === 'close') {
      closeSummary();
      bar.querySelector('.sdHere')?.focus();
    } else if (cmd === 'prev' || cmd === 'next') go(groups()[g.i + (cmd === 'prev' ? -1 : 1)]);
    else if (cmd === 'home') go(g);
    else if (cmd === 'search') find();
    else if (cmd === 'clear') {
      query = searchInput().value = '';
      list();
      searchInput().focus();
    }
  }
  function keys(ev) {
    if (ev.target.closest('.chapterTitleInput')) return;
    if (
      shell.dataset.view !== 'canvas' ||
      !show() ||
      !shell.isConnected ||
      !area.offsetWidth ||
      document.querySelector('dialog[open]') ||
      ev.isComposing
    )
      return;
    const searching = ev.target === searchInput();
    if (ev.key === 'Escape') {
      if (!overview.hidden) closeSummary();
      else if (menu) {
        bar.querySelector('[data-sd=' + menu + ']')?.focus();
        popup();
      } else if (searching && query) {
        query = searchInput().value = '';
        list();
      } else if (drawer) {
        closeDrawer();
        bar.querySelector('.sdOutline')?.focus();
      } else if (searching) ev.target.blur();
      else return;
    } else if (!overview.hidden) {
      if (ev.key === 'Tab') {
        const tabs = overview.querySelectorAll('button');
        const first = tabs[0],
          last = tabs[tabs.length - 1];
        if (ev.shiftKey && ev.target === first) last.focus();
        else if (!ev.shiftKey && ev.target === last) first.focus();
        else return;
      } else return;
    } else if (
      ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') ||
      (ev.key === '/' && !ev.target.closest('input,textarea,select,[contenteditable]'))
    ) {
      popup();
      find();
    } else if (searching && ['Enter', 'ArrowDown', 'ArrowUp'].includes(ev.key)) {
      const items = nav.querySelectorAll('.sdList button');
      if (ev.key === 'Enter') items[highlight]?.click();
      else if (items.length) {
        items[highlight]?.classList.remove('sdMatch');
        highlight = (highlight + items.length + (ev.key === 'ArrowUp' ? -1 : 1)) % items.length;
        items[highlight].classList.add('sdMatch');
        items[highlight].scrollIntoView({ block: 'nearest' });
      }
    } else return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }
  nav.addEventListener('input', (ev) => {
    if (ev.target === searchInput()) {
      query = ev.target.value;
      list();
    }
  });
  shell.addEventListener('click', onClick, true);
  window.addEventListener('keydown', keys, true);
  return {
    prepare,
    toolbar,
    render,
    current,
    show,
    frame,
    layout,
    onMobile,
    reading,
    locate,
    destroy() {
      window.removeEventListener('keydown', keys, true);
      shell.removeEventListener('click', onClick, true);
    },
  };
}
// Saving replaces the editor DOM. Keep the writing position even on a long dialogue.
function chapterEditorBookmark(root, id) {
  if (!root || root.dataset.editNode !== id || !root.querySelector('.sdCrumb')) return null;
  const selectors = ['.stageplan', '.noviceGroup', '.advGroup'];
  const scroll = selectors.map((s) => root.querySelector(s)?.scrollTop || 0);
  const fields = 'input,textarea,select';
  const active = document.activeElement;
  const idx = [...root.querySelectorAll(fields)].indexOf(active);
  const start = active?.selectionStart,
    end = active?.selectionEnd;
  const page = [...root.querySelectorAll('.pageRow')].findIndex((row) => row.classList.contains('sdOnAir'));
  return {
    page: Math.max(0, page),
    restore(node) {
      const field = node.querySelectorAll(fields)[idx];
      if (field && field.tagName === active.tagName && field.type === active.type) {
        field.focus({ preventScroll: true });
        if (start != null) field.setSelectionRange(start, end);
      }
      selectors.forEach((s, i) => {
        const area = node.querySelector(s);
        if (area) area.scrollTop = scroll[i];
      });
    },
  };
}

// Keep the frame inspector bound to the current input, including unsaved lines.
// Never add preview controls to the form fields that are read on save.
function setupChapterEditor(root, n, bookmark) {
  const q = (s) => root.querySelector(s);
  const chapter = project.chapters?.find((c) => c.id === n.chapterId);
  const num = (i) => String(i + 1).padStart(2, '0');
  const main = q('.noviceGroup'),
    side = q('.advGroup');
  const hasStill = ['choice', 'dialogue', 'ai', 'ending'].includes(n.kind);
  const cancel = q('[data-unify=cancel]');
  cancel.innerHTML = icon('back', 16) + '返回画布';
  const crumbs = document.createElement('div');
  crumbs.className = 'sdCrumb';
  const chapterName = document.createElement('span');
  chapterName.textContent = chapter?.title || '剧本';
  const name = document.createElement('strong');
  name.textContent = n.name;
  crumbs.append(chapterName);
  crumbs.insertAdjacentHTML('beforeend', icon('next', 14));
  crumbs.append(name);
  q('header .wsp').before(crumbs);
  bindStoryTargets(root, n);
  const guide = q('.noviceBanner');
  main.querySelector('.stepHead').replaceWith(guide);
  guide.querySelector('b')?.remove();
  if (!['condition', 'variable', 'video'].includes(n.kind)) guide.hidden = true;
  const head = side.querySelector('.stepHead');
  if (head) head.textContent = ['choice', 'ai'].includes(n.kind) ? '演出设置' : '分镜与演出';
  if (n.kind === 'dialogue') {
    const fields = side.querySelector('.advGrid');
    const action = main.querySelector('[data-ucaction]')?.closest('label');
    const next = main.querySelector('.beatNext');
    if (action) fields.append(action);
    if (next) fields.append(next);
  }
  const image = document.createElement('div');
  image.className = 'sdPreview';
  if (hasStill) {
    const pages = ['dialogue', 'ending'].includes(n.kind);
    image.innerHTML = `<div class="sdScreen">${scenePhoto(n)}<button type="button" class="sdFrameBtn" data-cmd="picture" title="更换当前分镜图">${icon('image', 13)}换图</button><div class="sdSubtitles"><small></small><p></p></div></div>
       ${pages ? `<div class="sdScreenLine"><span>分镜预览</span><button type="button" data-sd-page="-1" aria-label="上一页">${icon('back', 14)}</button><small></small><button type="button" data-sd-page="1" aria-label="下一页">${icon('arrow', 14)}</button></div>` : ''}`;
    head ? head.before(image) : side.prepend(image);
  }
  const hint = document.createElement('div');
  hint.className = 'sdTimeoutHint';
  q('.timeoutPick')?.after(hint);
  let page = bookmark?.page || 0;
  function update(target) {
    name.textContent = q('[data-beat-name]').value.trim() || n.name;
    const rows = [...root.querySelectorAll('.pageRow')];
    if (rows.length) {
      const focused = rows.indexOf(target?.closest('.pageRow'));
      if (focused >= 0) page = focused;
      page = Math.max(0, Math.min(rows.length - 1, page));
      rows.forEach((r, i) => r.classList.toggle('sdOnAir', i === page));
      q('.sdScreenLine small').textContent = page + 1 + ' / ' + rows.length;
      q('[data-sd-page="-1"]').disabled = page === 0;
      q('[data-sd-page="1"]').disabled = page === rows.length - 1;
    }
    const seconds = Number(q('[data-node-timeout]')?.value || 0);
    const options = [...root.querySelectorAll('[data-option]')];
    hint.hidden = !seconds;
    if (seconds) {
      const last = options.at(-1),
        exit = n.branches.at(-1);
      const gated = exit && (exit.gate || exit.gates?.length || exit.requires || exit.unless);
      hint.textContent =
        seconds < 2 || seconds > 30 || !Number.isInteger(seconds)
          ? '须为 2~30 的整数，填 0 关闭'
          : last && gated
            ? '超时将走最后满足条件的选项'
            : last
              ? '超时默认：' + num(options.length - 1) + ' · ' + last.value.replace(/（超时默认）$/, '')
              : '添加选项后，超时将默认选最后一项';
      hint.classList.toggle('sdProblem', seconds < 2 || seconds > 30 || !Number.isInteger(seconds));
    }
    if (!hasStill) return;
    const row = rows[page],
      role = row?.querySelector('[data-page-role]') || q('[data-scene-role]');
    const text = row?.querySelector('[data-page-text]')?.value ?? q('[data-ucline]')?.value ?? '';
    const speaker =
      role?.value === '+'
        ? row?.querySelector('[data-role-name]')?.value
        : role?.selectedOptions?.[0]?.textContent?.replace(/^跟随主演\s*·\s*/, '');
    q('.sdSubtitles small').textContent = n.kind === 'ending' ? '结局' : speaker || '';
    q('.sdSubtitles small').style.color =
      n.kind === 'ending' ? '' : DialoguePages.colorOf(speaker || '旁白');
    q('.sdSubtitles p').textContent = text;
    q('.sdSubtitles p').title = text;
  }
  for (const key of ['input', 'focusin', 'change']) root.addEventListener(key, (ev) => update(ev.target));
  image.addEventListener('click', (ev) => {
    const move = ev.target.closest('[data-sd-page]');
    if (!move) return;
    page += +move.dataset.sdPage;
    update();
    const row = q('.sdOnAir');
    row?.scrollIntoView({ block: 'nearest' });
    if (root.clientWidth > 835) row?.querySelector('textarea')?.focus({ preventScroll: true });
  });
  update();
  bookmark?.restore(root);
}

// Keep long scripts searchable at the point where the writer chooses a destination.
// Buttons hold pending destinations until the surrounding editor is saved.
function storyTargetTitle(from, dest) {
  if (!dest) return '选择去向';
  const ci = project.chapters?.findIndex((ch) => ch.id === dest.chapterId) ?? -1;
  const prefix =
    ci >= 0 && from.chapterId !== dest.chapterId ? '第 ' + String(ci + 1).padStart(2, '0') + ' 章 · ' : '';
  return prefix + dest.name;
}
function storyTargetButton(from, branch, e) {
  const title = storyTargetTitle(
    from,
    project.nodes.find((n) => n.id === branch.to),
  );
  return `<button type="button" class="sdTarget" data-retarget="${e(branch.id)}" data-target-id="${e(branch.to)}" title="更改去向 · ${e(title)}" aria-haspopup="dialog"><strong>${e(title)}</strong>${icon('down', 13)}</button>`;
}
function bindStoryTargets(root, from, after) {
  const buttons = () => [...root.querySelectorAll('[data-retarget]')];
  const warning = document.createElement('div');
  warning.className = 'sdRewireHint';
  warning.setAttribute('role', 'status');
  warning.hidden = true;
  if (!buttons().length) return;
  const initial = ChapterFlow.reachable(project);
  function preview(anchor) {
    const changes = new Map(
      buttons()
        .filter((b) => b.classList.contains('sdStaged'))
        .map((b) => [b.dataset.retarget, b.dataset.targetId]),
    );
    if (!changes.size) {
      warning.hidden = true;
      return;
    }
    const changedNode = {
      ...from,
      branches: from.branches.map((b) => (changes.has(b.id) ? { ...b, to: changes.get(b.id) } : b)),
    };
    const draft = { ...project, nodes: project.nodes.map((n) => (n.id === from.id ? changedNode : n)) };
    const reachable = ChapterFlow.reachable(draft);
    const lost = [...initial].filter((id) => !reachable.has(id));
    const byId = (id) => project.nodes.find((n) => n.id === id);
    const poseChange = from.branches.some(
      (b) => changes.has(b.id) && byId(changes.get(b.id))?.pose !== byId(b.to)?.pose,
    );
    warning.hidden = !lost.length && !poseChange;
    warning.textContent =
      (lost.length
        ? '保存后，「' +
          byId(lost[0])?.name +
          '」' +
          (lost.length > 1 ? '等 ' + lost.length + ' 个节点' : '') +
          '将无法从开场到达，内容仍会保留。'
        : '') + (poseChange ? '目标姿态已变，保存时会重新匹配过渡动作。' : '');
    anchor.closest('.beatOption,.beatRule,.beatNext,.wireRow')?.after(warning);
    if (!warning.hidden) requestAnimationFrame(() => warning.scrollIntoView({ block: 'nearest' }));
  }
  root.addEventListener('click', (ev) => {
    const anchor = ev.target.closest('[data-retarget]');
    if (!anchor) return;
    ev.preventDefault();
    ev.stopPropagation();
    const branch = from.branches.find((b) => b.id === anchor.dataset.retarget);
    if (!branch) return;
    chooseStoryTarget(anchor, from, branch, (dest) => {
      if (!anchor.isConnected || anchor.dataset.targetId === dest.id) return;
      anchor.dataset.targetId = dest.id;
      const title = storyTargetTitle(from, dest);
      anchor.querySelector('strong').textContent = title;
      anchor.title = '更改去向 · ' + title;
      anchor.classList.toggle('sdStaged', branch.to !== dest.id);
      preview(anchor);
      after?.(dest);
      anchor.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}
function chooseStoryTarget(anchor, from, branch, choose) {
  const shell = anchor.closest('.wf');
  const dlg = document.createElement('dialog');
  dlg.className = 'sdPicker';
  dlg.setAttribute('aria-label', '更改去向');
  const list = (project.chapters || []).map((ch, i) => ({ ...ch, order: String(i + 1).padStart(2, '0') }));
  const current = anchor.dataset.targetId;
  const rows = project.nodes.flatMap((n, i) => {
    if (n.id === from.id && from.kind !== 'ai') return [];
    const ch = list.find((c) => c.id === n.chapterId);
    const name = ch ? ch.order + ' · ' + ch.title : '未分章';
    const content = [
      n.line,
      ...(n.pages || []).map((p) => p.text || p.line),
      ...n.branches.map((b) => b.example),
    ]
      .filter(Boolean)
      .join(' ');
    const text = [n.name, name, content].join(' ').toLowerCase();
    return [{ n, i, text, content, name, ch: ch?.id || '' }];
  });
  dlg.innerHTML = `<header><div><h3>更改去向</h3><small></small></div><button type="button" data-dismiss aria-label="关闭">${icon('close', 18)}</button></header>
    <div class="sdFilterTo"><input type="search" placeholder="搜索节点、台词或选项" aria-label="搜索去向" autocomplete="off" autofocus>
    <select aria-label="按章节筛选"><option value="">全部章节</option>${list.map((ch) => '<option value="' + esc(ch.id) + '">' + esc(ch.order + ' · ' + ch.title) + '</option>').join('')}</select></div>
    <div class="sdPickRows"></div><footer><small role="status"></small><button type="button" data-dismiss>取消</button></footer>`;
  const q = (s) => dlg.querySelector(s);
  const field = q('input'),
    chapter = q('select'),
    results = q('.sdPickRows');
  q('header small').textContent =
    from.name + '　→　' + storyTargetTitle(from, rows.find((r) => r.n.id === current)?.n);
  let cursor = 0;
  function highlight(index, scroll = true) {
    const items = results.querySelectorAll('button');
    if (!items.length) return;
    items[cursor]?.classList.remove('sdSuggest');
    cursor = (index + items.length) % items.length;
    items[cursor].classList.add('sdSuggest');
    if (scroll) items[cursor].scrollIntoView({ block: 'nearest' });
  }
  function render() {
    const terms = field.value.toLowerCase().trim().split(/\s+/);
    const hits = rows.filter(
      (r) => (!chapter.value || chapter.value === r.ch) && terms.every((s) => r.text.includes(s)),
    );
    function priority(r) {
      const title = r.n.name.toLowerCase();
      const matches = terms.every((s) => title.includes(s));
      const tier = title === terms.join(' ') ? 0 : matches ? 1 : 2;
      return tier * 3 + (r.n.id === current ? 0 : r.n.chapterId === from.chapterId ? 1 : 2);
    }
    hits.sort((a, b) => priority(a) - priority(b));
    results.innerHTML =
      hits
        .map(({ n, name, i, content }) => {
          const same = n.id === current;
          const token = terms.find((s) => s && !(n.name + ' ' + name).toLowerCase().includes(s));
          const start = token ? Math.max(0, content.toLowerCase().indexOf(token) - 7) : 0;
          const excerpt = token
            ? '<small class="sdExcerpt">' +
              (start ? '…' : '') +
              esc(content.slice(start, start + 46)) +
              '</small>'
            : '';
          const kind = StoryTools.kindNames[n.kind] || (n.ending ? '结局' : '选择');
          return `<button type="button" data-to-index="${i}" ${same ? 'aria-current="true"' : ''}>
        <span><strong>${esc(n.name)}</strong><small>${esc(name)} · ${esc(kind)}</small>${excerpt}</span>
        ${same ? '<em>当前去向</em>' : branch.to === n.id ? '<em>原去向</em>' : icon('arrow', 15)}</button>`;
        })
        .join('') || '<p>没有匹配的节点。试试其他关键词或切回全部章节。</p>';
    q('footer small').textContent = hits.length + ' 个节点 · 保存后生效';
    results.scrollTop = 0;
    cursor = 0;
    highlight(0, false);
  }
  field.oninput = chapter.onchange = render;
  dlg.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const button = ev.target.closest('button');
    if (button?.hasAttribute('data-to-index')) {
      const dest = project.nodes[+button.dataset.toIndex];
      dlg.close();
      choose(dest);
    } else if (button?.hasAttribute('data-dismiss')) dlg.close();
    else if (ev.target === dlg) {
      const r = dlg.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom)
        dlg.close();
    }
  });
  dlg.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') ev.preventDefault();
    if (ev.isComposing) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      dlg.close();
      return;
    }
    if (ev.target !== field) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      highlight(cursor + (ev.key === 'ArrowDown' ? 1 : -1));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      results.querySelector('.sdSuggest')?.click();
    }
  });
  dlg.addEventListener(
    'close',
    () => {
      dlg.remove();
      anchor.focus({ preventScroll: true });
    },
    { once: true },
  );
  shell.append(dlg);
  render();
  dlg.showModal();
}
