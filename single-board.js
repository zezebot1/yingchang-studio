// One world and camera. Layout and projected links are derived, never written to the script.
function createUnified(ctx) {
  const { f, area, world, shell, q, e, save } = ctx;
  const host = document.createElement('div'),
    bar = document.createElement('div');
  const jump = document.createElement('div');
  jump.className = 'ujump';
  const workHost = shell.querySelector('.wwork');
  workHost.append(jump);
  host.className = 'uboard';
  bar.className = 'ubar';
  world.prepend(host);
  workHost.append(bar);
  const refBar = document.createElement('div');
  refBar.className = 'sdRefBar';
  refBar.hidden = true;
  workHost.append(refBar);
  let refIndex = -1;
  // Capture before the desk navigates and replaces the current button.
  shell.addEventListener(
    'click',
    (ev) => {
      if (refBar.contains(ev.target) && ev.target.closest('[data-sd-go]')) refIndex++;
    },
    true,
  );
  const traceBanner = document.createElement('div');
  traceBanner.className = 'traceBanner';
  traceBanner.hidden = true;
  const miniWrap = document.createElement('div');
  miniWrap.className = 'miniMapWrap';
  miniWrap.hidden = true;
  miniWrap.innerHTML = '<svg class="miniMap" aria-label="剧情全景小地图"></svg>';
  const pipPanel = document.createElement('aside');
  pipPanel.className = 'pipStage';
  pipPanel.hidden = true;
  const dagNav = document.createElement('div');
  dagNav.className = 'dagNav';
  dagNav.hidden = true;
  workHost.append(traceBanner, miniWrap, pipPanel, dagNav);
  let extent,
    positions,
    groups,
    shapes,
    dirty = false,
    editing = f.board?.edit || '',
    branch = f.board?.choice || 0,
    cameraTimer,
    pipTimer = null,
    origin,
    tracedId = '',
    pipSession = null,
    branchPorts = new Map();
  const clearPipTimer = () => {
    if (pipTimer) {
      clearInterval(pipTimer);
      pipTimer = null;
    }
  };
  const top = 620;
  const compact = () => !!state().compact && (area.clientWidth >= 716 || state().graphMobile);
  const metrics = () =>
    compact()
      ? { width: 190, height: 80, step: 328, row: 144 }
      : desk.show()
        ? { width: 260, height: 184, step: 446, row: 222 }
        : state().dagLayout
          ? { width: 256, height: 184, step: 392, row: 234 }
          : { width: 244, height: 180, step: 372, row: 226 };
  const shotLabels = { closeup: '特写', medium: '半身', wide: '全景', orbit: '环绕' };
  const shotLabel = (id) => {
    const n = scene(id);
    if (n && ['condition', 'variable'].includes(n.kind)) return '';
    return shotLabels[state().shots?.[id]] || '';
  };
  const shotSelect = (id) => {
    const val = state().shots?.[id] || '';
    return `<label class="shotPick">3DGS 机位<select data-node-shot aria-label="3DGS 镜头景别">${pick(
      [
        ['', '跟随默认'],
        ['closeup', '特写（表情）'],
        ['medium', '半身（对话）'],
        ['wide', '全景（环境）'],
        ['orbit', '微环绕（3DGS）'],
      ],
      val,
    )}</select></label>`;
  };
  const saveShot = (id, val) => {
    const s = state();
    s.shots ??= {};
    if (val) s.shots[id] = val;
    else delete s.shots[id];
    if (!Object.keys(s.shots).length) delete s.shots;
  };
  let wiresVisible = true,
    highlightTimer,
    edgeViews = new Map();
  function markLinks(src, dst, index) {
    clearTimeout(highlightTimer);
    highlightTimer = null;
    const matches = new Set();
    host.querySelectorAll('.graphEdge,.graphLabel').forEach((el) => {
      const d = el.dataset;
      const hit =
        src &&
        (dst
          ? d.src === src && d.dst === dst && (index == null || Number(d.wireIndex) === index)
          : d.src === src || d.dst === src);
      el.classList.toggle('edgeLit', !!hit);
      if (hit) {
        matches.add(d.src);
        matches.add(d.dst);
      }
    });
    host.classList.toggle('tracing', matches.size > 0);
    host
      .querySelectorAll('.uscene')
      .forEach((el) => el.classList.toggle('traceNode', matches.has(el.dataset.us)));
  }
  function pulse(src, dst) {
    markLinks(src, dst);
    highlightTimer = setTimeout(() => markLinks(), 2000);
  }
  const state = () =>
    (f.board ??= {
      open: [project.chapters?.[0]?.id || ''],
      focus: 'nod_soft',
      refsOff: true,
      storyboard: 1,
    });
  const box = (x, y, w, h) => ({ x, y, w, h });
  const style = ({ x, y, w, h }) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  const button = (cmd, label, cls = '', extra = '') =>
    `<button type="button" data-unify="${cmd}" class="${cls}" ${extra}>${label}</button>`;
  const pick = (arr, id) =>
    arr.map(([v, l]) => `<option value="${e(v)}" ${v === id ? 'selected' : ''}>${e(l)}</option>`).join('');
  const num = (i) => String(i + 1).padStart(2, '0');
  const clipList = () => [...new Map([...project.actions, ...ctx.selected()].map((c) => [c.id, c])).values()];
  const label = (c) => c?.label || c?.name || c?.id || '无动作';
  const scene = (id) => project.nodes.find((n) => n.id === id);
  // The long-script directory overlays the same world, so reserve its real
  // bounds when fitting, jumping or bringing a new node into view.
  const desk = createStoryDesk({
    shell,
    area,
    world,
    bar,
    jump,
    nav: dagNav,
    state,
    scene,
    groups: () => groups,
    editing: () => editing,
    e,
    num,
    button,
    visit: visitChapter,
    refit: fit,
    save,
    chapterNotes: (id) =>
      f.notes.flatMap((text, i) => {
        const chapter = f.layout[i + 6]?.chapterId;
        const visible = id ? chapter === id : !chapter || !groups.some((g) => g.ch.id === chapter);
        return visible ? [{ text, index: i + 6 }] : [];
      }),
  });
  // Local focus uses the original scene positions. Full graph mode reveals
  // neighbouring chapters and all inter-chapter connections for linking.
  const localView = () => desk.show() && !state().wideView;
  const frameRect = (g) =>
    localView() && g.open && g.nodes.length
      ? box(g.rect.x + 14, g.rect.y + 56, g.rect.w - 28, g.rect.h - 66)
      : g.rect;
  // Keep a chapter note relative to its group across overview reflows,
  // retaining the original absolute position for older projects or merged chapters.
  function pinNote(index, pt) {
    const old = f.layout[index];
    const g = localView()
      ? desk.current()
      : old?.chapterId && groups.find((item) => item.ch.id === old.chapterId);
    return g ? { ...pt, chapterId: g.ch.id, frameX: g.rect.x, frameY: g.rect.y } : pt;
  }
  function arrangeNotes() {
    for (const el of world.querySelectorAll('.wnote')) {
      const p = f.layout[+el.dataset.node];
      const g = p?.chapterId && groups.find((item) => item.ch.id === p.chapterId);
      el.hidden = !!(desk.show() && g && (state().wideView || g !== desk.current()));
      if (!g) continue;
      el.style.left = p.x + (g.rect.x - p.frameX) + 'px';
      el.style.top = p.y + (g.rect.y - p.frameY) + 'px';
    }
  }
  function chapterBounds(g) {
    const rect = frameRect(g);
    let x = rect.x,
      y = rect.y,
      right = x + rect.w,
      bottom = y + rect.h;
    for (const el of world.querySelectorAll('.wnote:not([hidden])')) {
      if (!el.offsetWidth || f.layout[+el.dataset.node]?.chapterId !== g.ch.id) continue;
      x = Math.min(x, el.offsetLeft - 16);
      y = Math.min(y, el.offsetTop - 16);
      right = Math.max(right, el.offsetLeft + el.offsetWidth + 16);
      bottom = Math.max(bottom, el.offsetTop + el.offsetHeight + 16);
    }
    return box(x, y, right - x, bottom - y);
  }
  function showNote(el) {
    if (!desk.show() || !el || desk.reading()) return;
    const rect = box(el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight);
    if (ctx.camera().z < 0.66) {
      camera(rect, 0.92);
      capture();
    } else if (!state().fit) panIntoView(rect, ctx.camera());
  }

  function viewBounds() {
    if (desk.show()) return desk.frame();
    const mobile = innerWidth < 820;
    const L = mobile ? 10 : 24;
    return {
      L,
      R: area.clientWidth - L,
      T: Math.max(
        100,
        (mobile ? jump : bar).getBoundingClientRect().bottom - area.getBoundingClientRect().top + 12,
      ),
      B: area.clientHeight - (mobile ? 132 : 72),
    };
  }
  function camera(rect, limit = 1.08, min = 0.04) {
    if (!rect) return;
    const { L, R, T, B } = viewBounds(),
      W = R - L,
      H = B - T;
    if (W <= 0 || H <= 0) return;
    const z = Math.max(min, Math.min(limit, W / rect.w, H / rect.h));
    ctx.move(z, L + W / 2 - (rect.x + rect.w / 2) * z, T + H / 2 - (rect.y + rect.h / 2) * z);
  }
  function panIntoView(rect, cam) {
    if (!rect || !cam) return;
    const z = cam.z;
    const { L, R, T, B } = viewBounds();
    const sx = cam.x + rect.x * z,
      sy = cam.y + rect.y * z,
      sw = rect.w * z,
      sh = rect.h * z;
    let nx = cam.x,
      ny = cam.y;
    if (sw > R - L) nx = (L + R) / 2 - (rect.x + rect.w / 2) * z;
    else if (sx < L) nx += L + 12 - sx;
    else if (sx + sw > R) nx += R - 12 - (sx + sw);
    if (sh > B - T) ny = (T + B) / 2 - (rect.y + rect.h / 2) * z;
    else if (sy < T) ny += T + 12 - sy;
    else if (sy + sh > B) ny += B - 12 - (sy + sh);
    state().fit = false;
    ctx.move(z, nx, ny);
    capture();
  }
  function fit() {
    if (!extent) return;
    const s = state();
    if (editing) return;
    s.fit = true;
    if (desk.show() && !s.wideView) {
      const g = desk.current();
      if (g) return camera(chapterBounds(g), 1.08, 0.16);
    }
    let x = extent.x,
      y = extent.y,
      r = x + extent.w,
      b = y + extent.h;
    for (const n of world.querySelectorAll('.wnode')) {
      if (!n.offsetWidth) continue;
      x = Math.min(x, n.offsetLeft);
      y = Math.min(y, n.offsetTop);
      r = Math.max(r, n.offsetLeft + n.offsetWidth);
      b = Math.max(b, n.offsetTop + n.offsetHeight);
    }
    camera(box(x, y, r - x, b - y), 1.18);
  }
  function capture(auto = false) {
    hideRouteTip();
    if (!f.story || !extent) return;
    const s = state();
    if (!auto) s.fit = false;
    if (desk.show()) {
      const z = ctx.camera().z;
      host.style.setProperty('--sd-inv', String(1 / z));
      host.style.setProperty('--hit-scale', String(Math.max(1, Math.min(1.98, 0.94 / z))));
      // A five-column chapter still fits with labels at tablet widths.
      const maxText = s.wideView ? 1.68 : 1.76;
      host.style.setProperty('--read-scale', String(Math.min(maxText, Math.max(1, 0.86 / z))));
      host.classList.toggle('sdFar', z < 0.55);
      host.classList.toggle('sdTiny', s.wideView ? z < 0.42 : z < 0.22);
      shell.classList.toggle('sdOverviewZoom', s.wideView && z < 0.42);
    }
    const lastSize = { w: area.clientWidth, h: area.clientHeight };
    s.camera = { ...ctx.camera(), ...lastSize };
    clearTimeout(cameraTimer);
    cameraTimer = setTimeout(save, 250);
  }
  function restore() {
    if (!f.story || !extent) return;
    const s = state(),
      c = s.camera;
    if (editing) return;
    if (desk.show()) desk.layout();
    if (miniWrap.hidden === mapEnabled()) updateMiniMap();
    if (!c || s.fit) return fit();
    ctx.move(c.z, c.x + (area.clientWidth - c.w) / 2, c.y + (area.clientHeight - c.h) / 2);
  }
  function centerScene() {
    if (shell.classList.contains('ufocused')) return;
    const p = positions.get(editing);
    if (!p) return;
    state().fit = false;
    camera(p, 1.12, 0.48);
  }
  function columns(nodes) {
    // Collapse cycles to a return edge, then assign the longest forward path to each scene.
    const ids = new Set(nodes.map((n) => n.id)),
      depths = new Map(),
      seen = new Set(),
      stack = new Set(),
      sorted = [],
      skip = new Set();
    function visit(n) {
      if (seen.has(n.id)) return;
      seen.add(n.id);
      stack.add(n.id);
      for (const b of n.branches)
        if (ids.has(b.to)) {
          if (stack.has(b.to)) skip.add(b);
          else visit(scene(b.to));
        }
      stack.delete(n.id);
      sorted.push(n);
    }
    nodes.forEach(visit);
    for (const n of sorted.reverse())
      for (const b of n.branches) {
        if (!skip.has(b) && ids.has(b.to))
          depths.set(b.to, Math.max(depths.get(b.to) || 0, (depths.get(n.id) || 0) + 1));
      }
    const result = [];
    for (const n of nodes) (result[depths.get(n.id) || 0] ??= []).push(n);
    if (state().dagLayout && result.length > 1) {
      const colOf = new Map();
      result.forEach((col, c) => col.forEach((n, r) => colOf.set(n.id, { c, r })));
      for (let pass = 0; pass < 2; pass++) {
        for (let c = 1; c < result.length; c++) {
          const parents = new Map();
          for (const src of nodes)
            for (const [i, b] of src.branches.entries())
              if (colOf.get(src.id)?.c < c && ids.has(b.to)) {
                // Preserve the author's option order for siblings with the same parent.
                const rank = colOf.get(src.id).r + i / (src.branches.length + 1);
                (parents.get(b.to) ?? (parents.set(b.to, []), parents.get(b.to))).push(rank);
              }
          result[c].sort((a, b) => {
            const pa = parents.get(a.id),
              pb = parents.get(b.id);
            const ma = pa?.length ? pa.reduce((s, x) => s + x, 0) / pa.length : 1e6;
            const mb = pb?.length ? pb.reduce((s, x) => s + x, 0) / pb.length : 1e6;
            return ma - mb;
          });
          result[c].forEach((n, r) => colOf.set(n.id, { c, r }));
        }
      }
    }
    return result;
  }
  function layout() {
    const s = state(),
      dag = !!s.dagLayout,
      chapters = project.chapters?.length ? project.chapters : [{ id: '', title: '故事' }];
    const frames = new Map((s.frames || []).map((o) => [o.id, o]));
    const places = new Map((s.places || []).map((o) => [o.id, o]));
    const maxCols = area.clientWidth >= 1230 ? 4 : 3;
    let y = top + (s.refsOff ? 0 : 72),
      xCur = 0;
    positions = new Map();
    shapes = [];
    groups = chapters.map((ch, i) => {
      const nodes = project.nodes.filter((n) => (n.chapterId || '') === ch.id);
      const open = s.open.includes(ch.id),
        saved = frames.get(ch.id);
      const cols = [];
      if (open) {
        if (dag || nodes.some((n) => n.branches.length)) cols.push(...columns(nodes));
        else nodes.forEach((n, k) => (cols[k % maxCols] ??= []).push(n));
      }
      const { width, height, step, row } = metrics();
      const wideCompact = desk.show() && !!s.wideView && !open;
      const w = open
        ? Math.max(624, cols.length ? (cols.length - 1) * step + width + 96 : 0)
        : wideCompact
          ? 332
          : 540;
      const rows = Math.max(0, ...cols.map((a) => a.length));
      const h = open ? (rows ? rows * row + 74 : 204) : wideCompact ? 118 : 70;
      const baseX = saved?.x ?? (dag ? xCur : 0),
        baseY = saved?.y ?? (dag ? top + (s.refsOff ? 0 : 72) : y);
      const rect = box(baseX, baseY, w, h);
      const group = { i, ch, nodes, open, cols, rect };
      if (open) {
        const planned = [];
        cols.forEach((col, j) =>
          col.forEach((n, k) => {
            const x =
              48 +
              j * step +
              (cols.length === 1 ? 0 : Math.max(0, w - (cols.length - 1) * step - width - 96) / 2);
            const y = 84 + k * row + ((rows - col.length) * row) / 2;
            const pt = places.get(n.id);
            planned.push({
              n,
              custom: !!pt,
              x: pt ? Math.round((pt.x * step) / 372) : x,
              y: pt ? Math.round(70 + ((pt.y - 70) * row) / 226) : y,
            });
          }),
        );
        // Preserve pinned cards and flow the other cards into available space.
        const occupied = [];
        for (const pt of planned.sort((a, b) => Number(b.custom) - Number(a.custom))) {
          let { n, x, y } = pt;
          const chHeight = height;
          while (occupied.some((o) => Math.abs(x - o.x) < width + 34 && Math.abs(y - o.y) < chHeight + 16))
            y += row;
          occupied.push({ x, y });
          rect.w = Math.max(rect.w, x + width + 48);
          rect.h = Math.max(rect.h, y + chHeight + 32);
          const cardRect = box(x + rect.x, y + rect.y, width, chHeight);
          positions.set(n.id, cardRect);
          shapes.push({ n, rect: cardRect });
        }
      } else for (const n of nodes) positions.set(n.id, rect);
      y += rect.h + 70;
      xCur += rect.w + 88;
      return group;
    });
    // In the global view flow long chapter runs onto rows. Only the
    // projection changes. Saved chapter frames and per-node offsets win.
    const atlas = desk.show() && !!s.wideView;
    if (atlas) {
      const folded = groups.every((g) => !g.open);
      const perRow = folded
        ? Math.min(4, Math.max(2, Math.ceil(Math.sqrt(groups.length * 1.15))))
        : Math.max(2, Math.min(5, Math.round(Math.sqrt(groups.length * 0.84))));
      let rowY = top;
      for (let start = 0; start < groups.length; start += perRow) {
        const lane = groups.slice(start, start + perRow);
        const height = Math.max(...lane.map((g) => g.rect.h));
        let x = 0;
        for (const g of lane) {
          const dx = x - g.rect.x,
            dy = rowY - g.rect.y;
          if (!frames.has(g.ch.id)) {
            g.rect.x += dx;
            g.rect.y += dy;
            if (g.open)
              for (const n of g.nodes) {
                const item = positions.get(n.id);
                item.x += dx;
                item.y += dy;
              }
          }
          x += g.rect.w + (folded ? 170 : 172);
        }
        rowY += height + (folded ? 124 : 420);
      }
    }
    // Reserve manually positioned groups first. A newly created or expanded group
    // can no longer cover the cards of an existing group after a drag.
    const occupied = [];
    const priority = new Map([...frames.keys()].map((id, i) => [id, i + 1]));
    const ordered = [...groups].sort((a, b) => (priority.get(b.ch.id) || 0) - (priority.get(a.ch.id) || 0));
    for (const g of ordered) {
      const r = g.rect,
        y0 = r.y;
      for (const box of occupied) {
        if (r.x + r.w + 30 <= box.x || r.x >= box.x + box.w + 30) continue;
        if (r.y + r.h + 22 > box.y && r.y < box.y + box.h + 22) r.y = box.y + box.h + 70;
      }
      if (g.open && r.y !== y0) for (const n of g.nodes) positions.get(n.id).y += r.y - y0;
      occupied.push(r);
      occupied.sort((a, b) => a.y - b.y);
    }
    const minX = Math.min(...groups.map((g) => g.rect.x)) - 55;
    const minY =
      Math.min(...groups.map((g) => g.rect.y)) - (atlas && s.open.length ? 185 : s.refsOff ? 12 : 72);
    const right = Math.max(...groups.map((g) => g.rect.x + g.rect.w)) + 55;
    const bottom = Math.max(...groups.map((g) => g.rect.y + g.rect.h)) + 26;
    extent = box(minX, minY, right - minX, bottom - minY);
  }
  const beats = createNodeEditor({
    ctx,
    host,
    button,
    pick,
    num,
    scene,
    picker,
    actionOptions,
    modeHint,
    shotSelect,
    onShotSave: saveShot,
  });
  function wireNodes(from, to, parallel = false, branchIndex = null) {
    const old = scene(from);
    if (branchIndex == null && !parallel && old?.branches.some((b) => b.to === to)) {
      wiresVisible = true;
      drawBoard();
      pulse(from, to);
      message('已高亮「' + old.name + '」到「' + scene(to).name + '」的连线');
      return;
    }
    const {
      p,
      scene: dest,
      from: source,
      fork,
    } = StoryTools.wire(project, {
      from,
      to,
      parallel,
      bridge: true,
      branchIndex,
    });
    connected(p, dest, source, fork, true, false);
    pulse(from, fork ? undefined : to);
  }
  const chaptersUI = createChapterEditor({
    ctx,
    state,
    scene,
    wire: wireNodes,
    openRule,
    redraw: (resize) => {
      drawBoard();
      if (resize) fit();
    },
  });
  function sceneClips(n, key) {
    const role = ctx.roleBy(key);
    const clips = ctx.allowedClips(key);
    const compatible = new Set(clips.map((c) => c.id));
    const authored = project.actions.filter(
      (c) => !role || compatible.has(c.id) || c.use === 'plot' || c.use === 'preview',
    );
    return [...new Map([...clips, ...authored].map((c) => [c.id, c])).values()].filter(
      (c) => !c.from || c.from === n.pose,
    );
  }
  function actionOptions(n, key, id) {
    return pick(
      [
        ['', freeNode(n) && !Object.hasOwn(n, 'gestures') ? '自动匹配 / 无动作' : '无动作'],
        ...sceneClips(n, key).map((c) => [c.id, label(c)]),
      ],
      id,
    );
  }
  function picker(n, key, ids) {
    const clips = sceneClips(n, key).filter((c) => !c.use || (c.use === 'gesture' && c.to === n.pose));
    return clips.length
      ? clips
          .map(
            (c) =>
              `<label><input data-player-move type="checkbox" value="${e(c.id)}" ${ids.includes(c.id) ? 'checked' : ''}><span>${e(label(c))}</span></label>`,
          )
          .join('')
      : '<small>这个角色尚无可开放的动作。</small>';
  }
  host.addEventListener('castchange', refreshMotion);
  function refreshMotion() {
    const select = q('[data-ucaction]');
    if (!select || !editing) return;
    const n = scene(editing),
      key = q('.pageBook')
        ? DialoguePages.read(host, ctx, false).at(-1)?.key || ''
        : q('[data-scene-role]').value;
    const current = select.value,
      ids = [...host.querySelectorAll('[data-player-move]:checked')].map((b) => b.value);
    select.innerHTML = actionOptions(n, key, current);
    if (q('.playerMoves')) q('.playerMoves').innerHTML = picker(n, key, ids);
    if (current && !select.value) message('原动作与新角色不兼容，请重新选择动作。');
  }
  function portrait(n, key) {
    const role = ctx.roleBy(key);
    if (!needsImage(n)) return scenePhoto(n);
    if (role?.sample || role?.builtin)
      return `<img src="${WorkflowArt.portrait}" alt="角色参考"><span>角色参考 · 添加分镜</span>`;
    if (role?.thumb && /^data:image\//.test(role.thumb))
      return `<img src="${e(role.thumb)}" alt="角色参考"><span>添加分镜</span>`;
    return scenePhoto(n);
  }

  function editor(n) {
    if (beats.supports(n)) return beats.render(n);
    const b = n.branches[branch];
    const d = SceneDirection.read(n),
      roleKey = d?.key || '';
    const options = n.branches.map((o, i) => [String(i), num(i) + '　' + o.example]);
    const dest = scene(b?.to);
    const change = b ? flagDesc(b) : '';
    const mode = modeOf(n);
    const opt = (attr, caption, text, limit = 1500) =>
      `<label>${caption}<textarea ${attr} maxlength="${limit}" rows="3">${e(text)}</textarea></label>`;
    return `<section class="ueditor">
      <header>${button('cancel', icon('back', 16) + '剧情总览', '', 'aria-label="返回剧情总览"')}<i> / </i><button class="uenm" data-us="${e(n.id)}">${e(n.name)}</button>
        <span class="wsp"></span><button data-cmd="liveConfig" title="配置演出模型">${icon('magic', 15)}${liveModel?.bookKey === book.key ? 'AI 已启用' : '演出模型'}</button>${button('intro', '改名')}<button data-cmd="picture">${icon('image', 16)}分镜</button></header>
      <div class="noviceBanner edgePad"><b>编辑指引</b><span>左栏改「本幕台词与分镜」，右栏改「玩家选项名字、点完去哪、点「条件与后果」加减好感」。下方「进阶演出参数」可保持默认。</span></div>
      <div class="stageplan">
        <div class="beats">
          <h3>${icon('film', 17)}${n.ending && project.nodes.length > 1 ? '结局' : '1 · 本幕剧情与角色'}</h3>
          <div class="rolePair"><label>出场角色<select data-scene-role aria-label="本场出场角色">${ctx.castOptions(roleKey)}</select></label>
          <button class="dramastill" data-cmd="picture" title="更换场景分镜">${portrait(n, roleKey)}</button></div>
          ${opt(b ? 'data-intro' : 'data-ucline', b || project.nodes.length === 1 ? '开场台词' : '结局字幕', n.line)}
          <div class="advGroup">
            <div class="stepHead"><span>2</span><b>进阶演出参数</b><small>不懂可保持默认</small></div>
            ${shotSelect(n.id)}
            ${!n.ending && (n.kind === 'choice' || !n.kind) ? `<label class="timeoutPick">限时 QTE 秒数（0=不限时，2–30s 超时走末项）<input type="number" min="0" max="30" step="1" data-node-timeout value="${e(n.timeout || 0)}"></label>` : ''}
            ${
              b
                ? `<label>玩家可以怎样参与<select data-freedom>${pick(
                    [
                      ['free', '自由行动 · 可产生新支线'],
                      ['guided', '自由对话 · 按预设走向推进'],
                      ['fixed', '固定剧情 · 仅预设走向'],
                    ],
                    mode,
                  )}</select></label>
             <div class="loopmap" ${mode === 'free' ? '' : 'hidden'}>玩家新办法 <b>→</b> 即兴支线 <b>↩</b> 本场</div><p class="modehint">${modeHint(mode)}</p>
             <section class="motionPolicy"><div><strong>本场玩家自选动作</strong><small>所有选项共用</small></div>
                <div class="playerMoves">${picker(n, roleKey, d?.moves || [])}</div>
                <small>玩家不选时，按当前选项的设定表演。</small>
             </section><button class="settings" data-cmd="mode">${icon('sliders', 15)}场景目标与即兴规则</button>`
                : ''
            }
          </div>
        </div>
        <div class="beats">
          <h3>${icon('branch', 17)}选项与演出<small>${b ? branch + 1 + ' / ' + options.length : '终场'}</small></h3>
          ${
            b
              ? `<select data-ucbranch aria-label="切换编辑的玩家选项">${pick(options, String(branch))}</select>
           <label>玩家看到的按钮文字<input data-player maxlength="300" value="${e(b.example)}"></label>
           ${opt('data-ucline', b.direct ? '角色回应（留空直接跳转）' : '角色回应', b.line)}
           <div class="perfgrid"><label><span class="previewAct">说完后的动作<button type="button" data-wf="motions">${icon('play', 13)}动作库与预览</button></span><select data-ucaction aria-label="回应动作">${actionOptions(n, roleKey, b.actionId || '')}</select></label>
           <label>接下来去哪里<select data-target>${pick([...project.nodes.map((o) => [o.id, (o.ending ? '结局 · ' : '') + o.name]), ['__finish__', '＋ 新建独立结局']], b.to)}</select></label></div>
           <div class="finishline">${dest?.ending ? opt('data-finish', '结局字幕' + (project.nodes.flatMap((o) => o.branches).filter((o) => o.to === dest.id).length > 1 ? '（多条路线共用）' : ''), dest.line) : ''}</div>
           <div class="editorRules">${button('insert', icon('plus', 15) + '插入节点', 'settings')}${button('rules', icon('sliders', 15) + '条件与后果' + (change ? '<span>' + e(change) + '</span>' : ''), 'settings', 'title="' + e(change || '设置前置、门槛与状态变化') + '"')}${button('branch', '选项详情', 'settings')}</div>`
              : '<p>这条路线在此结束。添加新场景或接入已有场景，让故事继续。</p>'
          }
         </div>
      </div>
      <footer>${button('child', icon('plus', 16) + '新场景')}${button('link', '连接已有场景')}<span class="wsp"></span>
      ${button('try', icon('play', 15) + '从这里试演')}${button('save', '保存修改', 'wprimary')}</footer>
    </section>`;
  }
  function modeHint(mode) {
    if (mode === 'fixed') return '玩家可点选或输入已有选项，走向由你决定。';
    if (mode === 'guided') return '接入演出模型后，角色可以接话，剧情沿已有线路推进。';
    return (
      (liveModel?.bookKey === book.key
        ? '演出模型已启用。'
        : '本地规则可试走支线，接入演出模型后可即兴生成。') + '玩家可探索三轮，随时回到当前场景。'
    );
  }

  function pinOffsets(count, height) {
    if (!count) return [];
    const mid = height / 2;
    if (desk.show())
      return (
        [
          [56],
          [52, 130],
          [36, 62, 128],
          [34, 58, 122, 146],
          [32, 54, 114, 134, 154],
          [28, 49, 70, 114, 134, 154],
        ][Math.min(count, 6) - 1] || []
      );
    return [26, 56, height - 56, height - 26].filter((y) => Math.abs(y - mid) > 16).slice(0, count);
  }
  function card({ n, rect }, hits, connectedIds, reachable) {
    const i = project.nodes.indexOf(n),
      hit = hits.get(n.id) || 0;
    const kind = n.kind || (n.ending ? 'ending' : 'choice');
    const { name, ic, tone } = {
      dialogue: { name: '对话', ic: 'chat', tone: 'Talk' },
      choice: { name: '选择', ic: 'branch', tone: 'Ask' },
      ai: { name: 'AI 对话', ic: 'magic', tone: 'AI' },
      variable: { name: '变量', ic: 'sliders', tone: 'State' },
      condition: { name: '条件', ic: 'diamond', tone: 'Check' },
      video: { name: '视频', ic: 'film', tone: 'Video' },
      ending: { name: '结局', ic: 'flag', tone: 'End' },
    }[kind];
    const detail = n.branches.map(
      (b) => b.example + ' → ' + scene(b.to)?.name + (flagDesc(b) ? ' · ' + flagDesc(b) : ''),
    );
    const who = n.pages
      ? n.pages.length + ' 页 · ' + [...new Set(n.pages.map((p) => p.name || project.actor))].join('、')
      : ['choice', 'ai', 'dialogue'].includes(kind)
        ? SceneDirection.actor(n).name
        : '';
    const rich = desk.show();
    const ending = rich && kind === 'ending' && /^【([^】]{1,10})】(.+)$/.exec(n.name);
    const tag = rich ? (ending ? ending[1] : name) : [name, who, n.route].filter(Boolean).join(' · ');
    const shotName = shotLabel(n.id);
    const shotPill = shotName ? `<span class="shotBadge">${e(shotName)}</span>` : '';
    const qtePill = n.timeout ? `<span class="qteBadge">${icon('clock', 13)} ${n.timeout} 秒</span>` : '';
    const asks = ['choice', 'ai', 'condition'].includes(kind);
    const withRules = n.branches.filter(StoryTools.changed),
      first = withRules[0] || n.branches[0];
    const hasOptions = asks && !!first;
    const summary = rich
      ? n.branches.length + (kind === 'condition' ? ' 条路线' : ' 个选项')
      : first
        ? withRules.length
          ? first.example + ' · ' + flagDesc(first)
          : n.branches.map((b) => b.example).join(' / ')
        : '';
    const rule = hasOptions
      ? `<button type="button" class="sceneRules ${withRules.length ? 'hasRules' : ''}" data-rule="${e(n.id)}" data-edge="${n.branches.indexOf(first)}"
      aria-label="${e(n.name + ' · 选项条件与后果')}" title="${e(detail.join('\n') + '\n点击编辑条件与后果')}"
      style="${style(box(rect.x + 6, rect.y + rect.h - 37, rect.w - 12, 31))}"><span>${e(summary)}</span><small>${icon('sliders', 13)}${rich ? (withRules.length ? withRules.length + ' 项规则' : '设条件') : '条件' + (withRules.length ? ' ' + withRules.length : '')}</small></button>`
      : '';
    const hasChapterRoute =
      ChapterFlow.isExit(n) && project.chapters?.find((c) => c.id === n.chapterId)?.routes?.length;
    const status =
      kind === 'ending'
        ? '本线结束'
        : hasChapterRoute
          ? '按章节去向继续'
          : first
            ? (first.actionId ? label(project.actions.find((a) => a.id === first.actionId)) + ' · ' : '') +
              '→ ' +
              scene(first.to)?.name
            : asks
              ? '点 ＋ 添加路线'
              : '待连接';
    const cross =
      rich && localView()
        ? n.branches.map((b) => scene(b.to)).filter((o) => o && o.chapterId !== n.chapterId)
        : [];
    const crossing = cross[0] && groups.find((g) => g.ch.id === cross[0].chapterId);
    const caption =
      kind === 'ending' ? n.line || status : who && first && !first.actionId && wiresVisible ? who : status;
    const shortcut = crossing
      ? `<button type="button" class="sdTo" ${cross.length === 1 ? `data-sd-go="${e(cross[0].id)}"` : `data-after="${e(n.id)}"`} style="${style(box(rect.x + 8, rect.y + rect.h - 37, rect.w - 16, 30))}" title="${e(cross.map((o) => o.name).join(' / '))}">${icon('route', 15)}<span>${cross.length === 1 ? '第 ' + num(crossing.i) + ' 章 · ' + e(cross[0].name) : cross.length + ' 条跨章路线'}</span>${icon('arrow', 14)}</button>`
      : '';
    const ports = `<button class="inPort ${connectedIds.has(n.id) ? 'plugged' : ''}" data-before="${e(n.id)}" style="left:${rect.x - 10}px;top:${rect.y + rect.h / 2 - 10}px" title="查看前置节点，或反向拖动连接" aria-label="${e(n.name)} · 输入端">${icon('next', 13)}</button>
     <button class="outPort ${first ? 'plugged' : ''}" data-connect="${e(n.id)}" style="left:${rect.x + rect.w - 10}px;top:${rect.y + rect.h / 2 - 10}px" title="拖到另一个节点连接，单击接出新节点。按住 Shift 拖动可增加同目标选项" aria-label="${e(n.name)} · 输出端">${icon('plus', 14)}</button>`;
    const branchPins =
      !compact() && asks && n.branches.length
        ? pinOffsets(Math.min(n.branches.length, 6), rect.h)
            .map((off, idx) => {
              const b = n.branches[idx];
              branchPorts.set(n.id + ':' + idx, { x: rect.x + rect.w + 10, y: rect.y + off });
              return `<button type="button" class="branchPin" data-branch-from="${e(n.id)}" data-branch-index="${idx}" style="left:${rect.x + rect.w - 8}px;top:${rect.y + off - 9}px" title="拖动重连「${e(b.example)}」，点击直接改文案与去向" aria-label="${e(b.example)} · 分支端口"><span class="pinTag">${e(b.example)}</span><i class="pinDot">${idx + 1}</i></button>`;
            })
            .join('')
        : '';
    const quickBar = `<div class="sceneQuick" style="left:${rect.x + rect.w - (desk.show() ? 86 : n.branches.length ? 104 : 78)}px;top:${desk.show() ? rect.y - 6 : rect.y + 7}px"><button type="button" data-pip-node="${e(n.id)}" title="在画布内即时试演此幕">${icon('play', 11)}</button><button type="button" class="${tracedId === n.id ? 'traceOn' : ''}" data-trace-node="${e(n.id)}" title="溯源到达此节点的前置路径与条件">溯源</button></div>`;
    const isGoodEnd =
      kind === 'ending' && /重逢|明天|一起|真相|安全|成功|家|天亮|芳华|黎明|新生/.test(n.name + n.line);
    const endCls = state().dagLayout && kind === 'ending' ? ' dagEnding' + (isGoodEnd ? ' goodEnd' : '') : '';
    const pipCls = pipSession && pipActiveId() === n.id ? ' pipNow' : '';
    if (compact())
      return `<div class="sceneWrap beat${tone} miniWrap${endCls}">
      <button class="uscene miniCard${pipCls}" style="${style(rect)}" data-us="${e(n.id)}" title="${e([n.name, n.line, ...detail].join('\n'))}">
      <span class="miniCaption">${icon(ic, 15)}${e(name)}<small>${i === 0 ? '起点' : !reachable.has(n.id) ? '未接入' : kind === 'ending' ? '终点' : n.branches.length > 1 ? n.branches.length + ' 条路径' : hasChapterRoute ? '跨章' : !first ? '待连接' : num(i)}</small></span><b>${e(n.name)}</b></button>${ports}
      ${quickBar}
      ${n.branches.length ? `<button class="exitPeek" data-after="${e(n.id)}" style="left:${rect.x + rect.w - 30}px;top:${rect.y + 8}px" title="查看去向">${icon('route', 14)}</button>` : ''}
    </div>`;
    const condSummary =
      kind === 'condition'
        ? n.branches.length
          ? n.branches
              .slice(0, 3)
              .map((b, idx) => {
                const cond = flagDesc(b);
                const dest = scene(b.to)?.name || '未连接';
                return cond ? `${idx + 1}. ${cond} → ${dest}` : `默认 → ${dest}`;
              })
              .join('\n')
          : '尚无路线 · 点右侧 + 添加'
        : '';
    const variable = n.setVariable,
      text =
        kind === 'condition'
          ? condSummary
          : variable
            ? labelOf(variable.key) +
              (variable.delta != null
                ? (variable.delta >= 0 ? ' + ' : ' − ') + Math.abs(variable.delta)
                : ' = ' + variable.value)
            : n.videoName || n.line;
    return `<div class="sceneWrap beat${tone} ${hasOptions ? 'ruleCard' : 'endcard'}${endCls}">
     <button class="uscene ${hit ? 'uhit' : ''}${pipCls}" style="${style(rect)}" data-us="${e(n.id)}" title="${e([n.name, who, n.route, (text || '').slice(0, 140), ...detail].filter(Boolean).join('\\n'))}">
     <div>${needsImage(n) || ['variable', 'video', 'condition'].includes(kind) ? `<div class="scriptquote">${e(text)}</div>` : scenePhoto(n)}
     <span class="utag">${icon(ic, 14)}${e(tag)}${shotPill}${qtePill}</span>${hit ? `<span class="ubadge">${icon('run', 15)} ${hit}</span>` : !reachable.has(n.id) ? '<span class="ubadge loneBadge">未接入</span>' : ''}</div>
     <div class="stitle"><span>${num(i)}</span><b>${e(ending ? ending[2] : n.name)}</b>${rich ? '' : asks ? `<span>${n.branches.length} ${kind === 'condition' ? '路线' : '选项'}</span>` : icon(ic, 15)}</div>
     ${hasOptions ? `<p class="choicePad" aria-hidden="true">${e(summary)}</p><small class="mexit">${detail.map((v) => '↳ ' + e(v)).join('<br>')}</small>` : `<p>${rich ? e(caption) : e(status)}</p>`}</button>${hasOptions ? rule : shortcut}${hasOptions && shortcut ? `<button class="sdCross" data-after="${e(n.id)}" style="left:${rect.x + 24}px;top:${rect.y + 72}px" title="查看跨章路线">${icon('route', 13)}跨章 ${cross.length}</button>` : ''}${ports}${branchPins}${quickBar}
     ${kind === 'ending' ? `<details class="readend"><summary>${n.pages?.length > 1 ? `结局尾声 · ${n.pages.length} 幕` : '结局全文'}</summary>${n.pages?.length > 1 ? n.pages.map((p) => `<p>${p.name && p.name !== '旁白' ? '<b>' + e(p.name) + '：</b>' : ''}${e(p.line)}</p>`).join('') : `<p>${e(n.line)}</p>`}</details>` : ''}
     ${n.branches.length ? `<button class="exitPeek" data-after="${e(n.id)}" style="left:${rect.x + rect.w - 28}px;top:${rect.y + 7}px" title="查看或断开后续连接" aria-label="${e(n.name)} · 查看后续">${icon('route', 14)}</button>` : ''}
    </div>`;
  }
  function frameGroup(g, hits, links, reachable, connectedIds) {
    const { i, rect, ch, nodes, open } = g;
    const wideCompact = desk.show() && state().wideView && !open;
    const uses = nodes.reduce((a, n) => a + (hits.get(n.id) || 0), 0);
    const total = links.filter((o) => o.from === ch.id).reduce((a, b) => a + b.items.length, 0);
    const input = links.some((o) => o.to === ch.id);
    const noted = state().wideView && f.notes.some((_, i) => f.layout[i + 6]?.chapterId === ch.id);
    const attrs = `data-chapter="${e(ch.id)}"`;
    const portTop = wideCompact ? Math.round(rect.h / 2) - 13 : 21;
    const port = (
      inbound,
    ) => `<button data-ch-port="${inbound ? 'in' : 'out'}" ${attrs} title="${inbound ? '章节入口 · 拖线连接或点击设置入口' : '章节出口 · 拖线连接或点击设置去向'}" aria-label="${e(ch.title)} · 章节${inbound ? '入口' : '出口'}"
      class="chapterPort ${inbound ? 'chapIn' : 'chapOut'} ${(inbound ? input : total) ? 'plugged' : ''}" style="left:${rect.x + (inbound ? 0 : rect.w) - 13}px;top:${rect.y + portTop}px">${icon(inbound ? 'next' : 'arrow', 15)}</button>`;
    const endsCount = nodes.filter((n) => n.kind === 'ending' || (!n.kind && n.ending)).length;
    const choiceCount = nodes.filter((n) => ['choice', 'ai', 'condition'].includes(n.kind) || n.branches.length > 1).length;
    const outChapters = [...new Set(links.filter((o) => o.from === ch.id).map((o) => groups.find((x) => x.ch.id === o.to)).filter(Boolean))];
    const dots = nodes
      .slice(0, 14)
      .map((n) => `<i data-kind="${e(n.kind || (n.ending ? 'ending' : 'choice'))}"></i>`)
      .join('');
    return `<div class="chapterFrame${wideCompact ? ' chMergedCard' : ''}" data-cframe="${e(ch.id)}"><div class="ugroup ${open ? 'uopen' : ''}" style="${style(frameRect(g))}"></div>
      ${desk.show() && state().wideView && open ? `<button type="button" class="sdAtlasTitle" data-sd-chapter="${i}" title="进入${e(ch.title)}${noted ? ' · 含便签' : ''}" style="left:${rect.x}px;top:${rect.y}px;width:${rect.w}px"><span>${num(i)}</span><b>${e(ch.title)}</b>${noted ? icon('note', 14) : ''}<small>${nodes.length} 个节点</small>${icon('next', 16)}</button>` : ''}
      <div class="chapterBar" style="${style({ ...rect, h: wideCompact ? rect.h : 68 })}">
        <button class="uhead" data-fold="${i}" aria-expanded="${open}" title="${open ? '折叠章节，查看章间连线' : '在当前图内展开本章节点'}">${icon(open ? 'down' : 'next', 18)}<strong>${num(i)}</strong></button>
        <div class="titleGrip" title="拖动章节，双击名称编辑"><b>${e(ch.title)}</b></div>
        ${button('renameChapter', icon('pen', 15), 'chRename', attrs + ' aria-label="重命名章节" title="重命名章节"')}
        <span class="chCount">${nodes.length} 节点</span>${uses ? `<em>动作 × ${uses}</em>` : ''}
        <span class="wsp"></span>
        ${button('chapterRoutes', icon('branch', 15) + '去向' + (total ? ' ' + total : ''), 'chRoutes', attrs)}
        ${wideCompact ? `<button type="button" class="chEnter" data-sd-chapter="${i}" title="切换到单章视图">${icon('next', 14)}进入</button>` : button('addScene', icon('plus', 15) + '节点', 'chAdd', attrs + ' title="在本章添加节点"')}
        ${wideCompact ? `<div class="chCardMeta"><div class="chCardTrack">${dots}</div><div class="chCardInfo"><span>${choiceCount} 分支点 · ${endsCount} 结局</span><b>${outChapters.length ? '→ ' + outChapters.map((x) => num(x.i)).join('、') + ' 章' : '终点章'}</b></div></div>` : ''}
      </div>
      ${port(true)}${port(false)}
      ${open && !nodes.length ? button('addScene', icon('plus', 20) + '添加第一个节点', 'chapterEmpty', attrs + ' style="' + style(box(rect.x + 28, rect.y + 74, rect.w - 56, 104)) + '"') : ''}
      ${open ? nodes.map((n) => card({ n, rect: positions.get(n.id) }, hits, connectedIds, reachable)).join('') : ''}
    </div>`;
  }
  function drawBoard() {
    hideRouteTip();
    const on = f.story;
    shell.classList.toggle('uhas', on);
    if (!on) {
      desk.prepare(null, false);
      shell.classList.remove('udetail', 'ufocused', 'dagFlow', 'pipOpen');
      jump.innerHTML = '';
      extent = null;
      host.innerHTML = bar.innerHTML = '';
      refBar.hidden = traceBanner.hidden = miniWrap.hidden = pipPanel.hidden = dagNav.hidden = true;
      clearPipTimer();
      editing = '';
      dirty = false;
      return;
    }
    const s = state();
    if (!s.storyboard) {
      s.refsOff = true;
      s.storyboard = 1;
      s.storyOff = false;
      s.prodOff = false;
    }

    shell.classList.toggle('listStory', !s.graphMobile);
    shell.classList.toggle('dagFlow', !!s.dagLayout);
    area.querySelector('.wireMenu')?.remove();
    host.classList.remove('tracing');
    edgeViews.clear();
    branchPorts.clear();
    if (!scene(editing) || (!s.dagLayout && !s.open.includes(scene(editing)?.chapterId || ''))) {
      editing = '';
      dirty = false;
    }
    if (editing) {
      active = project.nodes.findIndex((n) => n.id === editing);
      if (!scene(editing).branches[branch]) branch = 0;
    }
    shell.classList.toggle('ufocused', !!editing);
    desk.prepare(s, true);
    // All entry points, including reload and chapter management, must
    // agree on the node passed to the assistant and the advanced editor.
    let authorIndex = active;
    if (shell.classList.contains('storyDesk')) {
      if (editing) {
        s.selectedChapter = scene(editing).chapterId;
        s.selectedNode = editing;
      }
      const chapter = project.chapters.find((c) => c.id === s.selectedChapter);
      const target =
        [scene(s.selectedNode), scene(chapter?.entryId), project.nodes[active]].find(
          (n) => n && n.chapterId === s.selectedChapter,
        ) || project.nodes.find((n) => n.chapterId === s.selectedChapter);
      authorIndex = project.nodes.indexOf(target);
      if (authorIndex >= 0) active = authorIndex;
      s.selectedNode = target?.id || '';
      ctx.refreshContext();
    }
    if (jump.parentElement !== workHost) workHost.append(jump);
    s.edit = editing;
    s.choice = branch;
    const clips = clipList().sort((a, b) => Number(!!WorkflowArt[b.id]) - Number(!!WorkflowArt[a.id])),
      tracked = clips.find((c) => c.id === s.focus) || clips[0];
    s.focus = tracked?.id || '';
    const hits = new Map();
    if (tracked && !s.refsOff)
      for (const n of project.nodes) {
        const count = n.branches.filter((b) => b.actionId === s.focus).length;
        if (count) hits.set(n.id, count);
      }
    const uses = [...hits.values()].reduce((a, b) => a + b, 0);
    bar.innerHTML = editing
      ? ''
      : desk.show()
        ? desk.toolbar(s, wiresVisible, liveModel?.bookKey === book.key, authorIndex)
        : `${button('addScene', icon('plus', 15) + '添加节点', 'newBeat')}${button('addChapter', icon('plus', 15) + '新建章节', 'newChapter')}<i class="ubarSep" aria-hidden="true"></i>${button('dagLayout', icon('branch', 15) + '有向图横排', 'dagSwitch', 'title="横排有向图模式：自动展开全章、分支扇出" aria-pressed="' + !!s.dagLayout + '"')}${button('compactGraph', s.compact ? '详细卡片' : '精简视图', 'compactSwitch', 'aria-pressed="' + !!s.compact + '"')}${button('wires', icon('branch', 15) + (wiresVisible ? '隐藏连线' : '显示连线'), 'wireSwitch', 'title="从右侧圆点拖到目标节点，即可连接" aria-pressed="' + wiresVisible + '"')}${(project.chapters?.length || 0) > 1 ? button('expandChapters', s.open.length === project.chapters.length ? '收起全剧' : '展开全剧', 'allChapters') : ''}<i class="ubarSep" aria-hidden="true"></i><button data-cmd="chapters">章节管理</button><button data-cmd="variables">状态</button>${s.places?.length || s.frames?.length ? button('arrange', '自动排列') : ''}` +
          `<button data-cmd="liveConfig" title="配置演出模型">${icon('magic', 15)}${liveModel?.bookKey === book.key ? 'AI 已启用' : '演出模型'}</button>`;
    layout();
    arrangeNotes();
    jump.innerHTML = `<select data-ujump aria-label="按章节定位场景"><option value="">${editing ? e(scene(editing).name) : '定位场景 · ' + project.nodes.length}</option>${groups
      .map(
        (g) =>
          `<optgroup label="${num(g.i)} · ${e(g.ch.title || g.ch.name)}">${pick(
            g.nodes.map((n) => [n.id, num(project.nodes.indexOf(n)) + ' ' + n.name]),
            '',
          )}</optgroup>`,
      )
      .join('')}</select>
   <select data-uquick aria-label="按动作查看引用"><option value="">${s.refsOff ? '查动作引用' : e(label(tracked)) + ' · ' + uses + ' 次'}</option>${pick(
     clips.map((c) => [
       c.id,
       label(c) +
         ' · ' +
         project.nodes.reduce((total, n) => total + n.branches.filter((b) => b.actionId === c.id).length, 0) +
         ' 次',
     ]),
     '',
   )}</select>`;
    if (tracked)
      jump.innerHTML += s.refsOff
        ? `<button data-unify="refs" data-focus="${e(tracked.id)}" title="在图中标出引用这个动作的场景">${icon('run', 15)}追踪${e(label(tracked))}</button>`
        : button('refs', '结束追踪 ' + icon('close', 13));
    jump.innerHTML += button('graphMode', s.graphMobile ? '场景卡' : '连线图', 'switchgraph');
    const actions =
      desk.show() || s.refsOff || !tracked
        ? ''
        : `<button class="traceclip" data-focus="${e(tracked.id)}" style="top:${top}px">${icon('run', 16)} ${e(label(tracked))} · ${uses} 次</button>`;
    const svg = [];
    const line = (kind, d, w = 1, x = 0, y = 0, title = '') => {
      const color = { ref: '#b39dfb', story: '#f3a76d', prod: '#67d6bd' }[kind];
      svg.push(
        `<path d="${d}" data-kind="${kind}" data-weight="${w}" stroke="${color}" fill="none" stroke-width="${kind === 'ref' ? 1.9 : 2.4}" ${kind === 'ref' ? 'stroke-dasharray="6 6" opacity=".7"' : `marker-end="url(#ua${kind})"`}><title>${e(title)}</title></path>`,
      );
      if (w > 1)
        svg.push(
          `<circle cx="${x}" cy="${y}" r="12" fill="#25242b" stroke="${color}"/><text x="${x}" y="${y + 5}" text-anchor="middle" fill="${color}" font-size="14">${w}</text>`,
        );
    };
    const links = ChapterFlow.pairs(project);
    const reachable = ChapterFlow.reachable(project);
    const connectedIds = new Set(project.nodes.flatMap((n) => n.branches.map((b) => b.to)));
    const byChapter = new Map(groups.map((g) => [g.ch.id, g]));
    const refs = new Map();
    for (const n of project.nodes) {
      const a = positions.get(n.id);
      if (!desk.show() && a && hits.has(n.id)) refs.set(a, (refs.get(a) || 0) + hits.get(n.id));
    }
    const sx = 110,
      sy = top + 40;
    for (const [p, w] of refs) {
      const x = p.x + p.w * 0.65,
        y = p.y;
      const own = groups.find((g) => g.rect === p || g.nodes.some((n) => positions.get(n.id) === p));
      const rail = own.rect.y - 12;
      const outer = own.i > 0;
      let d = `M${sx} ${sy}`;
      if (outer)
        d += ` Q${sx} ${sy + 12} ${sx - 20} ${sy + 12} H0 Q-8 ${sy + 12} -8 ${sy + 23} V${rail - 10} Q-8 ${rail} 4 ${rail}`;
      d += ` C${outer ? x * 0.35 : sx} ${rail + 6} ${x} ${rail - 6} ${x} ${y}`;
      line('ref', d, w, x, y - 13, label(tracked));
    }
    const local = localView() ? desk.current() : null;
    shell.classList.toggle('sdLocal', !!local);
    const groupMarkup = editing
      ? ''
      : groups.map((g) => frameGroup(g, hits, links, reachable, connectedIds)).join('');
    const edgeTags = [];
    if (wiresVisible && !editing) {
      const graph = GraphWires.render({
        project,
        groups: local ? [local] : groups,
        positions,
        shapes,
        readable: !compact(),
        branchPorts,
        escape: e,
        flagDesc,
      });
      svg.push(graph.svg);
      edgeTags.push(graph.labels);
      edgeViews = graph.views;
    }
    // Chapter ports collect cross-chapter transitions. Route them cleanly with clickable link badges.
    const placedChTags = [];
    for (const [index, pair] of links.entries()) {
      if (local) break;
      const from = byChapter.get(pair.from),
        to = byChapter.get(pair.to);
      if (!from || !to) continue;
      // Unfolding both groups exposes actual card-to-card edges, not a duplicate summary.
      const visibleItems = pair.items.filter((it) => it.route || !from.open || !to.open || !wiresVisible);
      if (!visibleItems.length) continue;
      const a = from.rect,
        b = to.rect;
      const aWideFold = desk.show() && state().wideView && !from.open,
        bWideFold = desk.show() && state().wideView && !to.open;
      const x = a.x + a.w + 12,
        y = a.y + (aWideFold ? Math.round(a.h / 2) : 34),
        u = b.x - 15,
        v = b.y + (bWideFold ? Math.round(b.h / 2) : 34);
      const dir = v >= y ? 1 : -1,
        gap = 18 + (index % 3) * 10;
      let d,
        tagPt;
      if (u > x + 30 && (Math.abs(y - v) < 110 || (a.x + a.w < b.x && a.y + a.h > b.y && b.y + b.h > a.y))) {
        d = `M${x} ${y} C${(x + u) / 2} ${y} ${(x + u) / 2} ${v} ${u} ${v}`;
        tagPt = [(x + u) / 2, (y + v) / 2];
      } else if (b.y >= a.y + a.h + 44 && u <= x + 30) {
        const stubOut = x + 22 + (index % 3) * 8,
          stubIn = u - 22 - (index % 3) * 8;
        const rowBottom = Math.max(
          a.y + a.h,
          ...groups.filter((g) => g.rect.y < b.y && g.rect.y + g.rect.h > a.y).map((g) => g.rect.y + g.rect.h),
        );
        const midY = Math.round((rowBottom + b.y) / 2) + ((index % 3) - 1) * 14;
        const d1 = midY >= y ? 1 : -1,
          d2 = v >= midY ? 1 : -1,
          hx = stubIn < stubOut ? -1 : 1;
        d = `M${x} ${y} H${stubOut - 10} q10 0 10 ${d1 * 10} V${midY - d1 * 10} q0 ${d1 * 10} ${hx * 10} ${d1 * 10} H${stubIn - hx * 10} q${hx * 10} 0 ${hx * 10} ${d2 * 10} V${v - d2 * 10} q0 ${d2 * 10} 10 ${d2 * 10} H${u}`;
        tagPt = [(stubOut + stubIn) / 2, midY];
      } else {
        const rail = dir > 0 ? a.y + a.h + gap + 5 : a.y - gap - 5;
        const endDir = rail < v ? 1 : -1;
        const startDir = rail > y ? 1 : -1;
        let left = Math.min(u - gap, x - gap);
        const right = Math.max(x + gap, u + gap);
        // An intervening group can sit farther left than either endpoint.
        for (const g of groups) {
          if (g === from || g === to) continue;
          const box = g.rect;
          if (box.y + box.h <= Math.min(v, rail) || box.y >= Math.max(v, rail)) continue;
          if (box.x < left + 16 && box.x + box.w > left - 16) left = box.x - 16 - gap;
        }
        d = `M${x} ${y} H${right - 10} q10 0 10 ${startDir * 10} V${rail - startDir * 10} q0 ${startDir * 10} -10 ${startDir * 10} H${left + 10} q-10 0 -10 ${endDir * 10} V${v - endDir * 10} q0 ${endDir * 10} 10 ${endDir * 10} H${u}`;
        tagPt = [(right + left) / 2, rail];
      }
      const guardedCount = visibleItems.filter((it) => it.requires || it.unless || it.gate || it.gates?.length).length;
      const hint = from.ch.title + ' → ' + to.ch.title + ' · ' + visibleItems.length + ' 条路径';
      svg.push(
        `<path class="chapterLink" data-kind="story" data-weight="${visibleItems.length}" data-ch-from="${e(pair.from)}" data-ch-to="${e(pair.to)}" d="${d}" stroke="#8cb2fb" fill="none" stroke-width="2.2" marker-end="url(#uaChapter)"><title>${e(hint)}</title></path>`,
      );
      if (desk.show() && state().wideView && tagPt) {
        let [tx, ty] = tagPt;
        const collides = (px, py) =>
          groups.some((g) => px + 46 > g.rect.x && px - 46 < g.rect.x + g.rect.w && py + 15 > g.rect.y && py - 15 < g.rect.y + g.rect.h) ||
          placedChTags.some((pt) => Math.abs(px - pt[0]) < 84 && Math.abs(py - pt[1]) < 28);
        if (collides(tx, ty)) {
          const alts = [[tx, ty - 26], [tx, ty + 26], [(x + u) / 2, y], [tx + 60, ty], [tx - 60, ty]];
          const ok = alts.find(([px, py]) => !collides(px, py));
          if (ok) [tx, ty] = ok;
        }
        placedChTags.push([tx, ty]);
        const badgeText =
          (visibleItems.length > 1 ? visibleItems.length + ' 路' : '去向') +
          (guardedCount ? ' · 条件' : '');
        edgeTags.push(
          `<button type="button" class="chapterLinkTag" data-unify="chapterRoutes" data-chapter="${e(pair.from)}" data-ch-from="${e(pair.from)}" data-ch-to="${e(pair.to)}" style="left:${Math.round(tx)}px;top:${Math.round(ty)}px" title="${e(hint)}（点击管理跨章跳转）">${e(badgeText)}</button>`,
        );
      }
    }
    host.innerHTML = editing
      ? editor(scene(editing))
      : `<svg class="ulinks"><defs><marker id="uaChapter" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0 0L6 3 0 6Z" fill="#8cb2fb"/></marker>${['prod', 'story'].map((k, i) => `<marker id="ua${k}" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto"><path d="M0 0L5 3 0 6Z" fill="${i ? '#f3a76d' : '#67d6bd'}"/></marker>`).join('')}</defs>${svg.join('')}</svg>` +
        actions +
        edgeTags.join('') +
        groupMarkup;
    applyTrace();
    updateMiniMap();
    desk.render();
    refBar.hidden = !desk.show() || !tracked || s.refsOff;
    if (!refBar.hidden) {
      const ids = [...hits.keys()];
      refBar.innerHTML = `${icon('run', 15)}<span>追踪 · ${e(label(tracked))}</span><small>全剧 ${uses} 处</small>${ids.length ? `<button type="button" data-sd-go="${e(ids[(refIndex + 1) % ids.length])}">${ids.length > 1 ? '下一处' : '定位'}</button>` : ''}<button type="button" data-unify="refs" title="结束追踪" aria-label="结束追踪">${icon('close', 15)}</button>`;

      workHost
        .querySelectorAll('[data-sd-row]')
        .forEach((el) => el.classList.toggle('sdRefHit', hits.has(el.dataset.sdRow)));
    }
    renderPip();
  }
  function visitChapter(g, nodeId, fromPip = false, opts = {}) {
    const s = state();
    s.wideView = !g && (!desk.onMobile() || !!opts.merge);
    if (s.wideView) s.open = groups.map((group) => group.ch.id);
    if (g) {
      if (nodeId || s.selectedChapter !== g.ch.id)
        s.selectedNode = nodeId || g.ch.entryId || g.nodes[0]?.id || '';
      s.selectedChapter = g.ch.id;
      if (!s.open.includes(g.ch.id)) s.open.push(g.ch.id);
    }
    drawBoard();
    fit();
    if (nodeId && desk.reading()) desk.locate(nodeId);
    else if (nodeId && positions.has(nodeId)) {
      const item = [...host.querySelectorAll('[data-us]')].find((el) => el.dataset.us === nodeId);
      if (desk.onMobile()) item?.scrollIntoView({ block: 'center' });
      else if (ctx.camera().z < 0.7) {
        camera(positions.get(nodeId), 1);
        capture();
      }
      item?.focus({ preventScroll: true });
      item?.classList.add('sdFound');
      setTimeout(() => item?.classList.remove('sdFound'), 2400);
    }
    if (fromPip && pipSession) pipSession.lastFrame = ctx.camera();
    save();
  }
  function applyTrace() {
    if (!tracedId || !scene(tracedId)) {
      tracedId = '';
      traceBanner.hidden = true;
      return;
    }
    const target = scene(tracedId);
    const rev = new Map();
    for (const src of project.nodes)
      src.branches.forEach((b, i) =>
        (rev.get(b.to) ?? (rev.set(b.to, []), rev.get(b.to))).push({ src: src.id, b, i }),
      );
    const seen = new Set([tracedId]),
      queue = [tracedId],
      edges = new Set(),
      reqs = new Set();
    while (queue.length) {
      const id = queue.shift();
      for (const item of rev.get(id) || []) {
        edges.add(item.src + ':' + item.i);
        const rule = flagDesc(item.b);
        if (rule) reqs.add(rule);
        if (!seen.has(item.src)) {
          seen.add(item.src);
          queue.push(item.src);
        }
      }
    }
    host.classList.add('tracing');
    host
      .querySelectorAll('.uscene')
      .forEach((el) => el.classList.toggle('traceNode', seen.has(el.dataset.us)));
    host.querySelectorAll('.graphEdge,.graphLabel').forEach((el) => {
      el.classList.toggle('edgeLit', edges.has(el.dataset.src + ':' + el.dataset.wireIndex));
    });
    const list = [...reqs].slice(0, 4).join(' · ');
    traceBanner.innerHTML = `<strong>溯源「${e(target.name)}」</strong><small>${seen.size} 个相关节点${list ? ' · 条件/状态：' + e(list) : ' · 已高亮全部前置路径'}</small><button type="button" data-clear-trace>清除高亮</button>`;
    traceBanner.hidden = false;
  }

  function mapEnabled() {
    return false;
  }
  function updateMiniMap() {
    miniWrap.hidden = !mapEnabled();
    if (miniWrap.hidden) return;
    const svg = miniWrap.querySelector('.miniMap');
    const local = localView() ? desk.current() : null;
    const bounds = local ? chapterBounds(local) : extent;
    miniWrap.classList.toggle('sdMini', !!local);
    miniWrap.querySelector('[data-sd-all]')?.remove();
    if (local) {
      miniWrap.insertAdjacentHTML(
        'beforeend',
        `<button type="button" data-sd-all title="展开全剧的所有章节和跨章连线">${icon('expand', 14)}全剧连线</button>`,
      );
    }
    svg.setAttribute('aria-label', local ? '本章小地图，拖动定位' : '全剧小地图，拖动定位');
    svg.setAttribute('viewBox', `${bounds.x - 12} ${bounds.y - 12} ${bounds.w + 24} ${bounds.h + 24}`);
    const chBoxes = local
      ? ''
      : groups
          .map(
            (g) =>
              `<rect x="${g.rect.x}" y="${g.rect.y}" width="${g.rect.w}" height="${g.rect.h}" rx="12" fill="#212730" stroke="#3c4856" stroke-width="4"/>`,
          )
          .join('');
    const dots = shapes
      .filter(({ n }) => !local || n.chapterId === local.ch.id)
      .map(({ n, rect }) => {
        const k = n.kind || (n.ending ? 'ending' : 'choice');
        const col =
          k === 'ending'
            ? '#f38c95'
            : k === 'condition'
              ? '#efb376'
              : k === 'ai'
                ? '#efb0e4'
                : k === 'choice'
                  ? '#c39af8'
                  : '#62cfc1';
        const lit = tracedId === n.id || pipActiveId() === n.id;
        return `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" rx="8" fill="${col}" fill-opacity="${lit ? 0.95 : 0.65}" stroke="${lit ? '#ffffff' : 'none'}" stroke-width="8"/>`;
      })
      .join('');
    svg.innerHTML = chBoxes + dots + '<rect class="mmViewport" x="0" y="0" width="0" height="0"/>';
    syncMap();
  }
  function syncMap() {
    if (miniWrap.hidden || !extent) return;
    const vp = miniWrap.querySelector('.mmViewport');
    if (!vp) return;
    const cam = ctx.camera();
    const { L, T, R, B } = desk.show()
      ? viewBounds()
      : { L: 0, T: 0, R: area.clientWidth, B: area.clientHeight };
    vp.setAttribute('x', String((L - cam.x) / cam.z));
    vp.setAttribute('y', String((T - cam.y) / cam.z));
    vp.setAttribute('width', String(Math.max(0, (R - L) / cam.z)));
    vp.setAttribute('height', String(Math.max(0, (B - T) / cam.z)));
    vp.setAttribute('vector-effect', 'non-scaling-stroke');
  }
  miniWrap.onclick = (ev) => {
    if (ev.target.closest('[data-sd-all]')) visitChapter(null);
  };
  miniWrap.onpointerdown = (ev) => {
    if (!extent || ev.button !== 0 || ev.target.closest('button')) return;
    ev.stopPropagation();
    const svg = miniWrap.querySelector('.miniMap');
    const matrix = svg.getScreenCTM();
    if (!matrix || !svg.clientWidth) return;
    // Pointer capture can clear :hover. Freeze the projection and the
    // enlarged thumbnail for the entire drag, even outside its bounds.
    if (localView() && svg.clientWidth > 100) miniWrap.classList.add('isPanning');
    const inverse = matrix.inverse();
    const panTo = (event) => {
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
      const bounds = localView() ? chapterBounds(desk.current()) : extent;
      const x = Math.max(bounds.x, Math.min(point.x, bounds.x + bounds.w));
      const y = Math.max(bounds.y, Math.min(point.y, bounds.y + bounds.h));
      const { L, T, R, B } = viewBounds();
      const { z } = ctx.camera();
      ctx.move(z, (L + R) / 2 - x * z, (T + B) / 2 - y * z);
      capture();
    };
    miniWrap.setPointerCapture(ev.pointerId);
    panTo(ev);
    miniWrap.onpointermove = panTo;
    miniWrap.onpointerup =
      miniWrap.onpointercancel =
      miniWrap.onlostpointercapture =
        () => {
          miniWrap.classList.remove('isPanning');
          miniWrap.onpointermove =
            miniWrap.onpointerup =
            miniWrap.onpointercancel =
            miniWrap.onlostpointercapture =
              null;
        };
  };

  function pipActiveId() {
    return pipSession?.script?.nodes[pipSession.index]?.id || '';
  }
  function pipStepAuto(sess) {
    const rt = StoryRuntime.transport();
    rt.clear();
    let guard = 0;
    while (guard++ < 40) {
      const node = sess.script.nodes[sess.index];
      if (!node || !rt.logic(node) || node.ending) break;
      if (rt.repeated(sess.index, sess.world, sess.visits)) break;
      if (node.kind === 'variable' && node.setVariable) {
        sess.world = StoryRuntime.next(sess.world, node.setVariable);
      }
      const nextIdx =
        node.kind === 'condition'
          ? rt.select(node.branches, (b) => StoryRuntime.allowed(b, sess.world, sess.visits))
          : 0;
      const branch = node.branches[nextIdx];
      if (!branch) break;
      const destIdx = sess.script.nodes.findIndex((n) => n.id === branch.to);
      if (destIdx < 0) break;
      sess.visits.add(node.id);
      sess.index = destIdx;
    }
  }
  function openPip(startNodeId, replaying = false) {
    try {
      const compiled = StoryRuntime.prepare(copy(project), ChapterFlow);
      const startIdx = Math.max(
        0,
        compiled.nodes.findIndex((n) => n.id === startNodeId),
      );
      const world = Object.fromEntries((compiled.variables || []).map((v) => [v.id, v.initial]));
      const s = state();
      // A temporary preview can narrow the canvas and change the zoom.
      // On closing, retain any deliberate pan or change of chapter.
      const originView = (replaying && pipSession?.originView) || {
        camera: ctx.camera(),
        fit: s.fit,
        chapter: s.selectedChapter,
        wide: !!s.wideView,
      };
      pipSession = {
        originView,
        startId: startNodeId || compiled.nodes[0]?.id,
        script: compiled,
        index: startIdx,
        pageIdx: 0,
        world,
        visits: new Set(),
        stack: [],
        lastReply: '',
      };
      pipStepAuto(pipSession);
      drawBoard();
      if (desk.show() && !desk.reading()) {
        if (state().fit) fit();
        else panIntoView(positions.get(pipActiveId()), ctx.camera());
        pipSession.lastFrame = ctx.camera();
      }
    } catch (err) {
      message(err.message);
    }
  }
  function advancePip(branchIndex, customReply = '') {
    if (!pipSession) return;
    const node = pipSession.script.nodes[pipSession.index];
    const b = node?.branches[branchIndex];
    if (!b) return;
    if (!StoryRuntime.allowed(b, pipSession.world, pipSession.visits))
      return message('当前条件未满足，无法进入这条分支。');
    pipSession.stack.push({
      index: pipSession.index,
      pageIdx: pipSession.pageIdx || 0,
      world: { ...pipSession.world },
      visits: new Set(pipSession.visits),
      lastReply: pipSession.lastReply,
    });
    const prevId = node.id;
    pipSession.visits.add(prevId);
    const fx = [...(b.effect ? [b.effect] : []), ...(b.effects || [])];
    if (fx.length) pipSession.world = StoryRuntime.next(pipSession.world, fx);
    pipSession.lastReply = customReply || b.line || '';
    const destIdx = pipSession.script.nodes.findIndex((n) => n.id === b.to);
    if (destIdx >= 0) pipSession.index = destIdx;
    pipSession.pageIdx = 0;
    pipSession.clock = null;
    pipStepAuto(pipSession);
    drawBoard();
    pulse(prevId, pipActiveId());
  }
  function renderPip() {
    clearPipTimer();
    const show = !!(pipSession && !editing && f.story && pipSession.script?.nodes[pipSession.index]);
    shell.classList.toggle('pipOpen', show);
    if (!show) {
      pipPanel.hidden = true;
      return;
    }
    const node = pipSession.script.nodes[pipSession.index];
    pipPanel.hidden = false;
    const pages = node.pages?.length ? node.pages : null;
    const pageIdx = pages ? Math.min(Math.max(0, pipSession.pageIdx || 0), pages.length - 1) : 0;
    const page = pages?.[pageIdx] || null;
    const vars = (pipSession.script.variables || [])
      .map((v) => `<span>${e(v.name)}：<b>${pipSession.world[v.id]}</b></span>`)
      .join('');
    const shot = shotLabel(node.id);
    const interactiveNode = ['choice', 'ai'].includes(node.kind) || (!node.kind && !node.ending);
    const speaker = page ? SceneDirection.speaker(page).name : SceneDirection.actor(node).name;
    const qteSecs =
      !node.ending && !page && interactiveNode && node.timeout && node.branches.length ? node.timeout : 0;
    const fallbackIdx = qteSecs
      ? [...node.branches.keys()]
          .reverse()
          .find((idx) => StoryRuntime.allowed(node.branches[idx], pipSession.world, pipSession.visits))
      : null;
    const readingEnding = !!(node.ending && page && pageIdx < pages.length - 1);
    const optionsHtml = readingEnding
      ? `<div class="pipPageRow">${pageIdx ? '<button type="button" data-pip-page="-1">上一幕</button>' : ''}<button type="button" data-pip-page="1">下一幕（${pageIdx + 1}/${pages.length}）→</button>${pages.length - pageIdx >= 3 ? '<button type="button" data-pip-skip>直达落幕</button>' : ''}</div>`
      : node.ending
        ? `${page && pageIdx ? '<div class="pipPageRow"><button type="button" data-pip-page="-1">回看尾声上一幕</button></div>' : ''}<p class="pipTag">已到达结局${pages ? `（共 ${pages.length} 幕）` : ''}</p>`
        : page && pageIdx < pages.length - 1
          ? `<div class="pipPageRow">${pageIdx ? '<button type="button" data-pip-page="-1">上一句</button>' : ''}<button type="button" data-pip-page="1">下一句（${pageIdx + 1}/${pages.length}）→</button>${pages.length - pageIdx >= 3 ? '<button type="button" data-pip-skip>快进末页</button>' : ''}</div>`
          : interactiveNode
            ? node.branches
                .map((b, i) => {
                  const ok = StoryRuntime.allowed(b, pipSession.world, pipSession.visits);
                  const tip = [i === fallbackIdx ? '超时默认' : '', flagDesc(b)].filter(Boolean).join(' · ');
                  const choice = qteSecs ? b.example.replace(/（超时默认）$/, '') : b.example;
                  return `<button type="button" data-pip-choice="${i}" ${ok ? '' : 'disabled'} title="${e(tip)}">${e(choice)}${tip ? ` <small>（${e(tip)}）</small>` : ''}</button>`;
                })
                .join('')
            : node.branches[0]
              ? `${page && pageIdx ? '<button type="button" data-pip-page="-1">上一句</button>' : ''}<button type="button" data-pip-choice="0">继续 → ${e(pipSession.script.nodes.find((o) => o.id === node.branches[0].to)?.name || '下一幕')}</button>`
              : '';
    const allowInput = interactiveNode && !node.ending && node.mode && node.mode !== 'fixed';
    pipPanel.innerHTML = `<div class="pipHead"><span class="pipTag">${shot ? '📷 ' + e(shot) : pages ? `分页 ${pageIdx + 1}/${pages.length}` : qteSecs ? `⏱ ${qteSecs}s` : '即时试演'}</span><b title="${e(node.name)}">${e(node.name)}</b>${desk.show() && scene(node.id) ? `<button type="button" data-sd-go="${e(node.id)}" title="在画布上定位" aria-label="定位到正在试演的节点">${icon('expand', 15)}</button>` : ''}<button type="button" data-pip-close aria-label="关闭即时试演">${icon('close', 16)}</button></div>
      <div class="pipBody">
        ${vars ? `<div class="pipVars">${vars}</div>` : ''}
        ${qteSecs ? `<div class="pipQteBar"><span>${icon('clock', 15)}限时抉择 <b data-pip-sec>${qteSecs.toFixed(1)}s</b><button type="button" data-pip-pause>${pipSession.clock?.paused ? '继续计时' : '暂停'}</button></span><div class="pipQteTrack"><i data-pip-fill></i></div></div>` : ''}
        <div class="pipCard"><small>${e(speaker)}</small>${pipSession.lastReply && !pageIdx ? `<p style="color:#9beed5">↳ ${e(pipSession.lastReply)}</p>` : ''}<p>${e(page?.line || node.line || node.videoName || '（当前节点无台词）')}</p></div>
        <div class="pipChoices">${optionsHtml}</div>
        ${allowInput ? `<div class="pipFreeRow"><input data-pip-input maxlength="200" placeholder="测试自由输入关键词或意图…"><button type="button" data-pip-say>发送</button></div>` : ''}
      </div>
      <div class="pipFoot"><button type="button" data-pip-back ${pipSession.stack.length ? '' : 'disabled'}>退回上步</button><button type="button" data-pip-reset>重播本段</button></div>`;
    if (qteSecs) {
      const secEl = pipPanel.querySelector('[data-pip-sec]');
      const fillEl = pipPanel.querySelector('[data-pip-fill]');
      const pause = pipPanel.querySelector('[data-pip-pause]');
      const clock = (pipSession.clock ??= { left: qteSecs, paused: false });
      let last = performance.now();
      function updateClock() {
        secEl.textContent = clock.left.toFixed(1) + 's';
        fillEl.style.transform = `scaleX(${clock.left / qteSecs})`;
      }
      updateClock();
      pause.onclick = () => {
        clock.paused = !clock.paused;
        pause.textContent = clock.paused ? '继续计时' : '暂停';
        last = performance.now();
      };
      pipTimer = setInterval(() => {
        if (!pipSession || pipSession.script.nodes[pipSession.index]?.id !== node.id) return clearPipTimer();
        const now = performance.now(),
          delta = (now - last) / 1000;
        last = now;
        if (
          clock.paused ||
          document.hidden ||
          !pipPanel.offsetWidth ||
          shell.classList.contains('sdIndex') ||
          document.querySelector('dialog[open]')
        )
          return;
        clock.left = Math.max(0, clock.left - delta);
        updateClock();
        if (clock.left <= 0) {
          clearPipTimer();
          if (fallbackIdx != null) advancePip(fallbackIdx, '（超时未作抉择）');
        }
      }, 100);
    }
    pipPanel.querySelector('[data-pip-input]')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault();
        pipPanel.querySelector('[data-pip-say]')?.click();
      }
    });
  }

  // The canvas can shrink, but the full wording of a branch must stay legible.
  const routeTip = document.createElement('div');
  routeTip.className = 'sdRouteTip';
  routeTip.hidden = true;
  routeTip.setAttribute('aria-hidden', 'true');
  workHost.append(routeTip);
  let tipTimer;
  function hideRouteTip() {
    clearTimeout(tipTimer);
    routeTip.hidden = true;
  }
  function scheduleTip(el, immediate = false) {
    if (!localView() || !el || desk.reading() || compact() || shell.classList.contains('whand')) return;
    const from = scene(el.dataset.src || el.dataset.branchFrom);
    const i = Number(el.dataset.wireIndex ?? el.dataset.branchIndex);
    const b = from?.branches[i];
    const dest = b && scene(b.to);
    if (!dest || ['variable', 'dialogue', 'video'].includes(from.kind)) return;
    hideRouteTip();
    const display = () => {
      if (!el.isConnected || host.matches('.dragWire,.movingGroup') || area.querySelector('.wireMenu'))
        return;
      const rule = flagDesc(b);
      const beyond = dest.chapterId !== from.chapterId;
      const to = groups.find((g) => g.ch.id === dest.chapterId);
      const heading = beyond && to ? '第 ' + num(to.i) + ' 章 · ' : '';
      routeTip.innerHTML = `<small>${num(i)}　${e(from.name)} ${icon('arrow', 13)} ${e(heading + dest.name)}</small>
        <strong>${e(b.example)}</strong>${rule ? `<div>${icon('sliders', 13)}${e(rule)}</div>` : ''}`;
      const { L, R, T, B } = viewBounds();
      const hit = el.getBoundingClientRect(),
        base = workHost.getBoundingClientRect();
      const top = hit.top - base.top,
        bottom = hit.bottom - base.top;
      const mid = hit.left - base.left + hit.width / 2;
      routeTip.style.maxWidth = Math.max(200, Math.min(330, R - L)) + 'px';
      routeTip.hidden = false;
      const h = routeTip.offsetHeight;
      routeTip.style.left =
        Math.max(L, Math.min(mid - routeTip.offsetWidth / 2, R - routeTip.offsetWidth)) + 'px';
      routeTip.style.top = Math.max(T, bottom + h + 10 < B ? bottom + 10 : top - 10 - h) + 'px';
    };
    if (immediate) display();
    else tipTimer = setTimeout(display, 210);
  }
  const tipHit = '[data-branch-from],.graphLabel';
  host.addEventListener('pointerover', (ev) => {
    const el = ev.target.closest(tipHit);
    if (ev.pointerType !== 'touch' && el && !el.contains(ev.relatedTarget)) scheduleTip(el);
  });
  host.addEventListener('pointerout', (ev) => {
    const el = ev.target.closest(tipHit);
    if (el && !el.contains(ev.relatedTarget)) hideRouteTip();
  });
  host.addEventListener('focusin', (ev) => {
    if (ev.target.matches(':focus-visible')) scheduleTip(ev.target.closest(tipHit), true);
  });
  host.addEventListener('focusout', hideRouteTip);
  host.addEventListener('pointerdown', hideRouteTip);

  function focusEdge(ev) {
    if (tracedId || host.matches('.movingGroup,.dragWire') || area.querySelector('.wireMenu')) return;
    const edge = ev.target.closest('[data-wire-index]');
    if (edge) {
      const { src, dst, wireIndex } = edge.dataset;
      markLinks(src, dst, +wireIndex);
      return;
    }
    const card = ev.target.closest('.sceneWrap');
    if (card) markLinks(card.querySelector('[data-us]')?.dataset.us);
  }
  host.addEventListener('pointerover', (ev) => {
    if (ev.pointerType === 'touch') return;
    const item = ev.target.closest('.sceneWrap,[data-wire-index]');
    if (item && !item.contains(ev.relatedTarget)) focusEdge(ev);
  });
  host.addEventListener('pointerout', (ev) => {
    const item = ev.target.closest('.sceneWrap,[data-wire-index]');
    if (
      !tracedId &&
      item &&
      !item.contains(ev.relatedTarget) &&
      !area.querySelector('.wireMenu') &&
      !highlightTimer
    )
      markLinks();
  });
  function dismiss() {
    if (!area.querySelector('.wireMenu')) return;
    area.querySelector('.wireMenu').remove();
    if (!tracedId) markLinks();
    else applyTrace();
  }
  shell.addEventListener(
    'pointerdown',
    (ev) => {
      if (!ev.target.closest('.wireMenu,.sdPicker')) dismiss();
    },
    true,
  );
  shell.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      dismiss();
      if (tracedId) {
        tracedId = '';
        drawBoard();
      }
    }
  });
  host.addEventListener('click', (ev) => {
    const pin = ev.target.closest('.branchPin');
    const edge = ev.target.closest('[data-wire-index]') || pin;
    if (!edge) return;
    ev.stopPropagation();
    ev.preventDefault();
    const src = edge.dataset.src || pin?.dataset.branchFrom;
    const wireIndex = edge.dataset.wireIndex ?? pin?.dataset.branchIndex;
    const n = scene(src),
      i = Number(wireIndex),
      b = n?.branches[i];
    if (!n || !b) return;
    const auto = ['video', 'dialogue', 'variable'].includes(n.kind);
    const dst = b.to;
    const title = n.name + ' → ' + (scene(dst)?.name || dst) + (flagDesc(b) ? ' ｜ ' + flagDesc(b) : '');
    const r = area.getBoundingClientRect(),
      loc = edge.getBoundingClientRect();
    dismiss();
    const menu = document.createElement('div');
    menu.className = 'wireMenu';
    const x = (ev.clientX || loc.left + loc.width / 2) - r.left,
      y = (ev.clientY || loc.top) - r.top;
    menu.style.left = Math.max(8, Math.min(x - 150, r.width - 336)) + 'px';
    menu.style.top = Math.max(6, Math.min(y + 12, r.height - 220)) + 'px';
    const actorNode = ['choice', 'ai', 'dialogue'].includes(n.kind || (n.ending ? 'ending' : 'choice'));
    const roleKey = SceneDirection.read(n)?.key || '';
    const destOpts = project.nodes
      .filter((o) => o.id !== n.id || n.kind === 'ai')
      .map((o) => `<option value="${e(o.id)}" ${o.id === b.to ? 'selected' : ''}>${e(o.name)}</option>`)
      .join('');
    menu.innerHTML = `<strong>${e(title)}</strong>
      ${auto ? '' : `<label>选项 / 玩家意图文字<input data-wire-text maxlength="300" value="${e(b.example)}" placeholder="输入按钮或语义意图"></label>`}
      <div class="wireRow"><label>连接到目标节点<select data-wire-to>${destOpts}</select></label>
      ${actorNode ? `<label>动作绑定<select data-wire-act>${actionOptions(n, roleKey, b.actionId || '')}</select></label>` : ''}</div>
      <div class="wireActions"><button class="wireSave" data-save-wire>保存连线</button>${auto ? '' : '<button data-guard>条件与后果</button>'}<button data-between>插入节点</button><button data-disconnect>断开</button></div>`;
    markLinks(src, dst, i);
    area.append(menu);
    if (desk.show()) {
      const dest = menu.querySelector('[data-wire-to]');
      dest.hidden = true;
      dest.insertAdjacentHTML('afterend', storyTargetButton(n, b, e));
      bindStoryTargets(menu, n, (choice) => {
        dest.value = choice.id;
        menu.querySelector('strong').textContent =
          n.name + ' → ' + storyTargetTitle(n, choice) + (flagDesc(b) ? ' ｜ ' + flagDesc(b) : '');
        const room = viewBounds();
        menu.style.top = Math.max(room.T - 9, Math.min(y + 12, room.B - menu.offsetHeight + 30)) + 'px';
      });
      const { L, R, T } = viewBounds();
      menu.style.left = Math.max(L - 8, Math.min(x - menu.offsetWidth / 2, R - menu.offsetWidth)) + 'px';
      menu.style.top = Math.max(T - 9, Math.min(y + 12, r.height - menu.offsetHeight - 12)) + 'px';
    }
    const saveInline = () => {
      try {
        const text = menu.querySelector('[data-wire-text]')?.value;
        const to = menu.querySelector('[data-wire-to]')?.value;
        const actionId = menu.querySelector('[data-wire-act]')?.value;
        const { p, from } = StoryTools.quickEdit(project, n.id, i, { text, to, actionId });
        dismiss();
        ctx.commit(p, p.nodes.indexOf(from));
        drawBoard();
        save();
        pulse(n.id, to || dst);
        message('连线已更新');
      } catch (err) {
        message(err.message);
      }
    };
    menu.querySelector('[data-wire-text]')?.addEventListener('keydown', (e2) => {
      if (e2.key === 'Enter' && !e2.isComposing) {
        e2.preventDefault();
        saveInline();
      }
    });
    menu.onclick = (event) => {
      event.stopPropagation();
      const btnEl = event.target.closest('button');
      if (!btnEl || btnEl.hasAttribute('data-retarget')) return;
      if (btnEl.hasAttribute('data-save-wire')) return saveInline();
      dismiss();
      if (btnEl.hasAttribute('data-guard')) openRule(n, i);
      if (btnEl.hasAttribute('data-between')) openAdd(false, n.chapterId, n.id, '', n.branches[i].id);
      if (btnEl.hasAttribute('data-disconnect')) chaptersUI.cut(n, i);
    };
  });
  // Dragging the header moves the whole chapter. Dragging either port changes only the script.
  host.addEventListener('dblclick', (ev) => {
    const title = ev.target.closest('.titleGrip');
    if (title && !editing) {
      ev.stopPropagation();
      chaptersUI.rename(title.closest('[data-cframe]').dataset.cframe);
    }
  });
  let cancelDrag;
  host.addEventListener('pointerdown', (ev) => {
    const el = ev.target.closest('.outPort,.inPort,.chapterPort,.branchPin,.uscene,.chapterBar');
    if (
      !el ||
      ev.button !== 0 ||
      !ev.isPrimary ||
      editing ||
      shell.classList.contains('whand') ||
      ev.target.closest('input,.chRename,.chRoutes,.chAdd,.sceneQuick') ||
      (shell.classList.contains('listStory') &&
        area.clientWidth < 716 &&
        getComputedStyle(el).position !== 'absolute')
    )
      return;
    const chapter = el.matches('.chapterPort,.chapterBar'),
      port = el.matches('.outPort,.inPort,.chapterPort,.branchPin');
    const branchIndex = el.matches('.branchPin') ? Number(el.dataset.branchIndex) : null;
    const reverse = el.matches('.inPort,.chapIn');
    const frame = el.closest('[data-cframe]'),
      chapterId = frame?.dataset.cframe;
    const id = chapter
      ? chapterId
      : el.dataset.us || el.dataset.connect || el.dataset.before || el.dataset.branchFrom;
    const g = groups.find((o) => o.ch.id === chapterId);
    if (!g) return;
    const rect = chapter ? g.rect : positions.get(id);
    const { z } = ctx.camera(),
      origin = world.getBoundingClientRect();
    let moved = false,
      target,
      draftWire,
      dx = 0,
      dy = 0;
    // Only the incident paths need a live preview during a move. On release the full router
    // recomputes obstacles and labels. A cancelled drag restores the original geometry.
    const incident = [];
    const elements = chapter
      ? [
          ...frame.querySelectorAll(
            '.ugroup,.chapterBar,.chapterPort,.chapterEmpty,.uscene,.outPort,.inPort,.exitPeek,.sceneRules',
          ),
        ]
      : [...el.closest('.sceneWrap').children];
    const findTarget = (event) => {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const dest = chapter
        ? hit?.closest('[data-cframe]')
        : hit?.closest('.sceneWrap')?.querySelector('.uscene');
      if (!dest) return null;
      if (
        !chapter &&
        dest.dataset.us === id &&
        scene(id)?.kind === 'ai' &&
        hit.closest(reverse ? '.outPort' : '.inPort')
      )
        return dest;
      return (chapter ? dest.dataset.cframe : dest.dataset.us) !== id ? dest : null;
    };
    function move(event) {
      if (event.pointerId !== ev.pointerId) return;
      const x = event.clientX - ev.clientX,
        y = event.clientY - ev.clientY;
      if (!moved && Math.hypot(x, y) < 5) return;
      if (!moved) {
        moved = true;
        host.setPointerCapture(ev.pointerId);
        if (port) {
          draftWire = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          draftWire.setAttribute('class', 'linkDraft');
          host.querySelector('.ulinks').append(draftWire);
          host.classList.add('dragWire');
        } else {
          (chapter ? frame : el).classList.add('movingScene');
          host.classList.add('movingGroup');
          const moving = new Set(chapter ? g.nodes.map((n) => n.id) : [id]);
          for (const edge of host.querySelectorAll('.graphEdge')) {
            const { src, dst } = edge.dataset;
            if (!moving.has(src) && !moving.has(dst)) continue;
            const paths = [...edge.querySelectorAll('path')];
            incident.push({
              edge,
              paths,
              initial: paths[0].getAttribute('d'),
              from: positions.get(src),
              to: positions.get(dst),
              start: moving.has(src),
              end: moving.has(dst),
            });
            edge.classList.add('liveWire');
          }
        }
      }
      if (port) {
        const pinPos = branchIndex != null ? branchPorts.get(id + ':' + branchIndex) : null;
        const sx = pinPos ? pinPos.x : rect.x + (reverse ? 0 : rect.w),
          sy = pinPos ? pinPos.y : rect.y + (chapter ? 34 : rect.h / 2),
          u = (event.clientX - origin.left) / z,
          v = (event.clientY - origin.top) / z,
          bend = reverse ? -56 : 56;
        draftWire.setAttribute(
          'd',
          'M' +
            sx +
            ' ' +
            sy +
            ' C' +
            (sx + bend) +
            ' ' +
            sy +
            ' ' +
            (u - bend) +
            ' ' +
            v +
            ' ' +
            u +
            ' ' +
            v,
        );
        target?.classList.remove('linkTarget');
        target = findTarget(event);
        target?.classList.add('linkTarget');
      } else {
        dx = Math.round(x / z);
        dy = Math.round(y / z);
        if (!chapter) {
          dx = Math.max(14 + g.rect.x - rect.x, dx);
          dy = Math.max(70 + g.rect.y - rect.y, dy);
        }
        for (const item of elements) item.style.translate = dx + 'px ' + dy + 'px';
        for (const line of incident) {
          const a = line.from,
            b = line.to;
          const x = a.x + a.w + 10 + (line.start ? dx : 0),
            y = a.y + a.h / 2 + (line.start ? dy : 0);
          const u = b.x - 14 + (line.end ? dx : 0),
            v = b.y + b.h / 2 + (line.end ? dy : 0);
          const bend = Math.max(42, Math.abs(u - x) * 0.48);
          for (const path of line.paths)
            path.setAttribute(
              'd',
              'M' +
                x +
                ' ' +
                y +
                ' C' +
                (x + bend) +
                ' ' +
                y +
                ' ' +
                (u - bend) +
                ' ' +
                v +
                ' ' +
                u +
                ' ' +
                v,
            );
        }
      }
    }
    function finish(event) {
      if (event.pointerId !== ev.pointerId) return;
      cancelDrag = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      if (!moved) return;
      if (host.hasPointerCapture(ev.pointerId)) host.releasePointerCapture(ev.pointerId);
      host.classList.remove('dragWire', 'movingGroup');
      for (const line of incident) {
        line.edge.classList.remove('liveWire');
        for (const path of line.paths) path.setAttribute('d', line.initial);
      }
      draftWire?.remove();
      target?.classList.remove('linkTarget');
      (chapter ? frame : el).classList.remove('movingScene');
      for (const item of elements) item.style.removeProperty('translate');
      if (event.type === 'pointercancel' || !host.isConnected) return;
      if (port) {
        target = findTarget(event);
        if (target) {
          const other = chapter ? target.dataset.cframe : target.dataset.us;
          try {
            const start = reverse ? other : id,
              end = reverse ? id : other;
            if (chapter) chaptersUI.link(start, end);
            else wireNodes(start, end, event.shiftKey, branchIndex);
          } catch (err) {
            message(err.message);
          }
        } else if (!chapter && !reverse) {
          const hit = document.elementFromPoint(event.clientX, event.clientY);
          if (hit?.closest('.warea') && !hit.closest('.sceneWrap,button')) openAdd(false, chapterId, id);
        }
        return;
      }
      const s = state(),
        limit = (n) => Math.max(-50000, Math.min(50000, n));
      if (chapter) {
        s.frames = [
          ...(s.frames || []).filter((p) => p.id !== id),
          { id, x: limit(rect.x + dx), y: limit(rect.y + dy) },
        ];
        s.selectedChapter = id;
      } else {
        const x = rect.x + dx,
          y = rect.y + dy;
        if (
          shapes.some(
            ({ n, rect: r }) =>
              n.id !== id &&
              (n.chapterId || '') === chapterId &&
              Math.abs(x - r.x) < rect.w + 34 &&
              Math.abs(y - r.y) < rect.h + 16,
          )
        )
          return message('请将节点移到空白处，避免重叠。');
        s.places = [
          ...(s.places || []).filter((p) => p.id !== id),
          {
            id,
            x: limit(Math.round(((x - g.rect.x) * 372) / metrics().step)),
            y: limit(Math.round(70 + ((y - g.rect.y - 70) * 226) / metrics().row)),
          },
        ];
      }
      s.fit = false;
      drawBoard();
      capture();
      save();
    }
    cancelDrag = () => finish({ type: 'pointercancel', pointerId: ev.pointerId });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  });
  host.addEventListener('dragstart', (ev) => ev.preventDefault());
  function discard() {
    if (!dirty) return true;
    if (dirty && !confirm('放弃这个节点尚未保存的修改？')) return false;
    dirty = false;
    drawBoard();
    return true;
  }
  function collapse() {
    editing = '';
    dirty = false;
    drawBoard();
    if (origin && !origin.fit) {
      state().fit = false;
      ctx.move(origin.z, origin.x, origin.y);
      capture();
    } else fit();
    origin = null;
    save();
  }

  function apply() {
    const p = copy(project),
      n = p.nodes.find((o) => o.id === editing),
      b = n.branches[branch];
    if (beats.supports(n)) {
      const direction = beats.apply(p, n);
      ctx.commit(p, p.nodes.indexOf(n), direction);
      dirty = false;
      drawBoard();
      save();
      return;
    }
    const line = q('[data-ucline]').value.trim();
    const key = q('[data-scene-role]').value;
    const role = ctx.roleBy(key);
    if (key && !role) throw Error('未找到本场角色，请重新选角。');
    const moves = [...host.querySelectorAll('[data-player-move]:checked')].map((c) => c.value);
    const direction = {
      id: n.id,
      key,
      driver: key ? role.driverId || '' : '',
      name: key ? q('[data-scene-role]').selectedOptions[0].textContent : '',
      moves,
    };
    if (!line && !b?.direct) throw Error('请先输入角色台词。');
    if (b) {
      const text = q('[data-player]').value.trim();
      if (!text) throw Error('玩家看到的选项不能为空。');
      const previous = b.example;
      if (text !== previous) {
        if (n.branches.some((o) => o !== b && o.example === text)) throw Error('请使用不同的选项文字。');
        if (b.name === b.example) b.name = text;
        if (b.keywords === openingStory.words(b.example)) b.keywords = openingStory.words(text);
        b.example = text;
      }
      n.line = q('[data-intro]').value.trim();
      const mode = q('[data-freedom]').value;
      if (mode !== modeOf(n)) {
        n.mode = mode;
        if (mode !== 'free') delete n.pulse;
      }
      b.line = line === '好，那就按你说的，' + previous + '。' ? '好，那就按你说的，' + text + '。' : line;
      if (b.line) delete b.direct;
      b.actionId = q('[data-ucaction]').value;
      const compatible = new Set(sceneClips(n, key).map((c) => c.id));
      const lost = n.branches.filter((t) => t.actionId && !compatible.has(t.actionId));
      if (lost.length) {
        if (!confirm('新角色无法使用其他 ' + lost.length + ' 个选项的动作，是否保留台词并移除这些动作？'))
          throw Error('已取消保存');
        for (const t of lost) t.actionId = '';
      }
      ctx.ensureActions(p, key, [b.actionId, ...moves], n.pose);
      const to = q('[data-target]').value;
      const finish = q('[data-finish]')?.value.trim();
      if (to === '__finish__') {
        if (!finish) throw Error('请填写新结局的字幕。');
        b.to = 'end_' + Date.now().toString(36);
        p.nodes.push({
          id: b.to,
          name: text.slice(0, 70) + '之后',
          pose: n.pose,
          ...(n.chapterId ? { chapterId: n.chapterId } : {}),
          line: finish,
          ending: true,
          branches: [],
        });
      } else {
        const original = b.to;
        b.to = to;
        if (finish !== undefined) {
          const end = p.nodes.find((o) => o.id === to);
          const auto =
            original === to &&
            text !== previous &&
            p.nodes.flatMap((o) => o.branches).filter((o) => o.to === to).length === 1;
          if (auto && end.name === previous + '之后') end.name = text.slice(0, 70) + '之后';
          end.line =
            auto && finish === '你选择了「' + previous + '」。' ? '你选择了「' + text + '」。' : finish;
        }
      }
      const count = p.nodes.length;
      prune(p);
      if (
        count !== p.nodes.length &&
        !confirm('改动会移除失去入口的 ' + (count - p.nodes.length) + ' 个场景。确认保存吗？')
      )
        throw Error('已取消保存，修改仍保留在编辑框中。');
      const deps = brokenVisits(p);
      if (deps) throw Error(deps);
    } else n.line = line;
    if (q('[data-node-shot]')) saveShot(n.id, q('[data-node-shot]').value);
    const tEl = q('[data-node-timeout]');
    if (tEl) {
      const secs = Math.round(Number(tEl.value) || 0);
      if (secs && (secs < 2 || secs > 30)) throw Error('限时 QTE 须为 2 至 30 秒，或设为 0 关闭。');
      if (secs && !n.ending && (n.kind === 'choice' || !n.kind)) n.timeout = secs;
      else delete n.timeout;
    }
    ctx.commit(
      p,
      p.nodes.findIndex((o) => o.id === editing),
      direction,
    );
    dirty = false;
    drawBoard();
    save();
  }

  function openRule(n, idx) {
    StoryTools.openRule(n, idx, (p, source, k) => {
      ctx.commit(
        p,
        p.nodes.findIndex((o) => o.id === source.id),
      );
      if (editing === source.id) branch = k;
      drawBoard();
      save();
      message('已保存选项规则');
    });
  }
  function connected(p, n, source, fork, link, chapter) {
    const sBefore = state();
    const prevCam = editing && origin ? { ...origin } : { ...ctx.camera(), fit: !!sBefore.fit };
    if (!chapter && !prevCam.fit) capture();
    ctx.commit(p, p.nodes.indexOf(n));
    wiresVisible = true;
    const s = state();
    s.open = [
      ...new Set([
        ...s.open.filter((id) => !p.chapters || p.chapters.some((ch) => ch.id === id)),
        source?.chapterId || '',
        n.chapterId || '',
      ]),
    ];
    s.selectedChapter = n.chapterId || '';
    s.selectedNode = n.id;
    s.edit = editing = '';
    s.choice = branch = 0;
    origin = null;
    dirty = false;
    drawBoard();
    const targetRect = positions.get(n.id) || (source && positions.get(source.id));
    // Reflow may push the new branch into a fresh row or column. If the
    // entire chapter no longer fits at a usable scale, frame the new pair.
    let focusPair = prevCam.z < 0.4;
    if (prevCam.fit && !chapter && localView() && !desk.reading() && targetRect) {
      const { L, R, T, B } = viewBounds();
      const rect = frameRect(desk.current());
      focusPair = Math.min((R - L) / rect.w, (B - T) / rect.h) < 0.64;
    }
    if (chapter || (!targetRect && prevCam.fit)) {
      fit();
    } else if (!prevCam.fit) {
      panIntoView(targetRect, prevCam);
    } else if (groups.length >= 2 && targetRect && focusPair) {
      const srcRect =
        source && (source.chapterId || '') === (n.chapterId || '') ? positions.get(source.id) : null;
      const focusRect = srcRect
        ? box(
            Math.min(srcRect.x, targetRect.x) - 24,
            Math.min(srcRect.y, targetRect.y) - 24,
            Math.max(srcRect.x + srcRect.w, targetRect.x + targetRect.w) -
              Math.min(srcRect.x, targetRect.x) +
              48,
            Math.max(srcRect.y + srcRect.h, targetRect.y + targetRect.h) -
              Math.min(srcRect.y, targetRect.y) +
              48,
          )
        : box(targetRect.x - 40, targetRect.y - 40, targetRect.w + 80, targetRect.h + 80);
      camera(focusRect, 0.85, 0.45);
      capture();
    } else {
      fit();
    }
    save();
    if (desk.reading()) desk.locate(n.id);
    else if (shell.classList.contains('listStory') && area.clientWidth <= 600)
      [...host.querySelectorAll('[data-us]')]
        .find((el) => el.dataset.us === n.id)
        ?.scrollIntoView({ block: 'nearest' });
    message(
      fork
        ? '已保留原路线并插入选择节点'
        : link
          ? '已连接到「' + n.name + '」'
          : chapter
            ? '章节已连接'
            : n.kind === 'choice'
              ? '从选择节点拖出一条线，添加玩家选项'
              : '节点已添加',
    );
  }
  function openAdd(chapter, id, sourceId, targetId, after) {
    if (targetId && project.nodes.length === 1) return message('请先添加第二个节点。');
    StoryTools.openAdd(
      chapter,
      id,
      (p, n, from, fork) => connected(p, n, from, fork, !!targetId, chapter),
      sourceId,
      targetId,
      after,
      ctx,
    );
  }

  function handle(ev) {
    if (!f.story) return false;
    const t = ev.target.closest('button');
    if (!t) return false;
    if (t.matches('[data-before],[data-after]')) {
      chaptersUI.links(t.dataset.before || t.dataset.after, !!t.dataset.before);
      return true;
    }
    if (t.matches('[data-ch-port],[data-unify=chapterRoutes]')) {
      chaptersUI.list(t.dataset.chapter);
      return true;
    }
    if (t.dataset.unify === 'renameChapter') {
      chaptersUI.rename(t.dataset.chapter);
      return true;
    }
    if (t.hasAttribute('data-rule')) {
      const n = scene(t.dataset.rule);
      openRule(
        n,
        t.hasAttribute('data-edge')
          ? Number(t.dataset.edge)
          : Math.max(0, n.branches.findIndex(StoryTools.changed)),
      );
      return true;
    }
    if (t.hasAttribute('data-connect')) {
      const source = scene(t.dataset.connect);
      openAdd(false, source.chapterId, source.id);
      return true;
    }
    if (t.hasAttribute('data-trace-node')) {
      const id = t.dataset.traceNode;
      tracedId = tracedId === id ? '' : id;
      drawBoard();
      return true;
    }
    if (t.hasAttribute('data-clear-trace')) {
      tracedId = '';
      drawBoard();
      return true;
    }
    if (t.hasAttribute('data-pip-node')) {
      openPip(t.dataset.pipNode);
      return true;
    }
    if (t.hasAttribute('data-pip-close')) {
      const s = state();
      const prior = pipSession?.originView,
        last = pipSession?.lastFrame,
        current = ctx.camera();
      const restoreView =
        !!prior &&
        !!last &&
        s.selectedChapter === prior.chapter &&
        !!s.wideView === prior.wide &&
        ['x', 'y', 'z'].every((k) => Math.abs(last[k] - current[k]) < 0.0001);
      pipSession = null;
      drawBoard();
      if (desk.show() && !desk.reading()) {
        if (restoreView && !prior.fit) {
          ctx.move(prior.camera.z, prior.camera.x, prior.camera.y);
          capture();
        } else if (restoreView || s.fit) fit();
      }
      return true;
    }
    if (t.hasAttribute('data-pip-choice')) {
      advancePip(Number(t.dataset.pipChoice));
      return true;
    }
    if (t.hasAttribute('data-pip-page')) {
      if (pipSession) {
        const cur = pipSession.script?.nodes[pipSession.index];
        const max = Math.max(0, (cur?.pages?.length || 1) - 1);
        pipSession.pageIdx = Math.min(
          Math.max(0, (pipSession.pageIdx || 0) + Number(t.dataset.pipPage)),
          max,
        );
        renderPip();
      }
      return true;
    }
    if (t.hasAttribute('data-pip-skip')) {
      if (pipSession) {
        const cur = pipSession.script?.nodes[pipSession.index];
        pipSession.pageIdx = Math.max(0, (cur?.pages?.length || 1) - 1);
        renderPip();
      }
      return true;
    }
    if (t.hasAttribute('data-pip-back')) {
      if (pipSession?.stack.length) {
        const prev = pipSession.stack.pop();
        Object.assign(pipSession, prev);
        pipSession.clock = null;
        drawBoard();
      }
      return true;
    }
    if (t.hasAttribute('data-pip-reset')) {
      if (pipSession) openPip(pipSession.startId, true);
      return true;
    }
    if (t.hasAttribute('data-pip-say')) {
      const input = pipPanel.querySelector('[data-pip-input]');
      const val = input?.value.trim();
      if (!val || !pipSession) return true;
      const node = pipSession.script.nodes[pipSession.index];
      const idx = node.branches.findIndex(
        (b) =>
          StoryRuntime.allowed(b, pipSession.world, pipSession.visits) &&
          (b.example === val ||
            (b.keywords || '').split(/[,，]/).some((w) => w.trim() && val.includes(w.trim()))),
      );
      if (idx >= 0) {
        advancePip(idx, val);
      } else {
        pipSession.lastReply = '（本地试演预览）未匹配正式出口关键词，真实演出将由模型接话或澄清。';
        renderPip();
      }
      return true;
    }
    if (t.matches('.workspaceTabs button[aria-pressed=true]')) return true;
    const { unify: cmd, us, fold, focus } = t.dataset;
    if (!cmd && us === undefined && fold === undefined && focus === undefined) {
      if (dirty && t.matches('[data-wf=audience],[data-wf=play],[data-wf=roleSpace]')) {
        apply();
        return false;
      }
      if (
        dirty &&
        t.matches('[data-cmd],[data-wf]') &&
        !t.closest('.wmodal') &&
        !t.matches('[data-wf=motions]') &&
        !['chat', 'more', 'less', 'fit', 'one', 'hand', 'pointer'].includes(t.dataset.wf)
      ) {
        if (!discard()) {
          ev.stopPropagation();
          return true;
        }
        drawBoard();
      }
      return false;
    }
    const s = state();
    if (cmd === 'insert') {
      const i = Number(t.dataset.ordinal ?? branch);
      if (dirty) apply();
      const from = scene(editing);
      openAdd(false, from.chapterId, from.id, '', from.branches[i].id);
      return true;
    }
    if (cmd === 'rules') {
      if (dirty) apply();
      openRule(scene(editing), Number(t.dataset.ordinal ?? branch));
      return true;
    }
    if (cmd === 'addChapter') {
      chaptersUI.add();
      return true;
    }
    if (cmd === 'addScene') {
      const ch =
        t.dataset.chapter ?? (s.open.includes(s.selectedChapter) ? s.selectedChapter : s.open.at(-1));
      openAdd(false, ch);
      return true;
    }
    if (cmd === 'dagLayout') {
      s.dagLayout = !s.dagLayout;
      if (s.dagLayout) {
        s.open = project.chapters ? project.chapters.map((c) => c.id) : [''];
        wiresVisible = true;
        s.minimap = true;
      }
      drawBoard();
      fit();
      save();
      return true;
    }
    if (cmd === 'minimap') {
      s.minimap = !s.minimap;
      drawBoard();
      save();
      return true;
    }
    if (cmd === 'compactGraph') {
      s.compact = !s.compact;
      wiresVisible = true;
      drawBoard();
      fit();
      save();
      return true;
    }
    if (cmd === 'expandChapters') {
      s.open =
        s.open.length === project.chapters.length
          ? []
          : project.chapters.map((c) => c.id);
      if (desk.show()) {
        s.wideView = true;
        s.nodeList = false;
        if (area.clientWidth <= 600) s.graphMobile = true;
      }
      wiresVisible = true;
      drawBoard();
      fit();
      save();
      return true;
    }
    if (cmd === 'wires') {
      wiresVisible = !wiresVisible;
      drawBoard();
      return true;
    }
    if (cmd === 'arrange') {
      delete s.places;
      delete s.frames;
      drawBoard();
      fit();
      save();
      return true;
    }
    if (cmd === 'cancel') {
      if (!discard()) return true;
      collapse();
      return true;
    }
    if (cmd === 'graphMode') {
      s.graphMobile = !s.graphMobile;
      if (desk.show()) s.wideView = false;
      drawBoard();
      fit();
      save();
      return true;
    }
    if (cmd === 'save') {
      apply();
      message('已保存到当前场景');
      return true;
    }
    if (cmd === 'try') {
      if (dirty) apply();
      ctx.play(active);
      return true;
    }
    if (dirty && ['child', 'link'].includes(cmd)) apply();
    if (!discard()) return true;
    if (us !== undefined) {
      if (!editing) origin = { ...ctx.camera(), fit: s.fit };
      if (desk.show() && scene(us)) s.selectedChapter = scene(us).chapterId;
      if (editing !== us) branch = 0;
      editing = us;
      active = project.nodes.findIndex((n) => n.id === us);
      drawBoard();
      centerScene();
      host.scrollTop = 0;
      ctx.talk();
    } else if (fold !== undefined) {
      const id = groups[+fold].ch.id;
      s.selectedChapter = id;
      s.open = s.open.includes(id) ? s.open.filter((k) => k !== id) : [...s.open, id];
      drawBoard();
      fit();
    } else if (focus !== undefined) {
      s.focus = focus;
      s.refsOff = false;
      drawBoard();
    } else if (cmd === 'all') fit();
    else if (['prod', 'refs', 'story'].includes(cmd)) {
      s[cmd + 'Off'] = !s[cmd + 'Off'];
      drawBoard();
    } else if (cmd === 'intro') {
      const n = scene(editing);
      form(
        '编辑场景',
        field('name', '场景名称', n.name) +
          field('line', n.ending && project.nodes.length > 1 ? '结局字幕' : '出场台词', n.line, true, 1500),
        (v) => {
          const p = copy(project),
            node = p.nodes.find((a) => a.id === n.id);
          node.name = v.name;
          node.line = v.line;
          commit(p, p.nodes.indexOf(node));
        },
      );
    } else if (cmd === 'branch' || cmd === 'child' || cmd === 'link') {
      const dest =
        cmd === 'link'
          ? project.nodes[active + 1]?.id || project.nodes.find((n) => n.id !== editing)?.id || editing
          : '';
      if (cmd === 'branch') editBranch(branch);
      else openAdd(false, scene(editing).chapterId, editing, dest);
    }
    save();
    return true;
  }
  jump.addEventListener('change', (ev) => {
    const t = ev.target,
      id = t.value;
    t.value = '';
    if (!id || !discard()) return;
    const s = state();
    if (t.matches('[data-ujump]')) {
      s.open = [...new Set([...s.open, scene(id).chapterId || ''])];
      if (desk.show() && !s.wideView) {
        s.selectedChapter = scene(id).chapterId;
        s.fit = true;
      }
      if (!editing) origin = { ...ctx.camera(), fit: s.fit };
      editing = id;
      branch = 0;
      drawBoard();
      centerScene();
      ctx.talk();
    } else {
      refIndex = -1;
      s.focus = id;
      s.refsOff = false;
      drawBoard();
      fit();
    }
    save();
  });
  host.addEventListener('input', (ev) => {
    if (ev.target.closest('.ueditor') && !ev.target.matches('[data-ucbranch]')) {
      dirty = true;
      q('[data-unify=save]').textContent = '保存修改 •';
    }
  });
  host.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.matches('[data-scene-role]')) {
      if (q('.dramastill')) q('.dramastill').innerHTML = portrait(scene(editing), t.value);
      refreshMotion();
    }
    if (t.matches('[data-freedom]')) {
      if (q('.modehint')) q('.modehint').textContent = modeHint(t.value);
      if (q('.loopmap')) q('.loopmap').hidden = t.value !== 'free';
    }
    if (t.matches('[data-target]')) {
      const dest = scene(t.value);
      q('.finishline').innerHTML =
        t.value === '__finish__' || dest?.ending
          ? `<label>${dest ? '结局字幕（修改会影响所有入口）' : '新结局字幕'}<textarea rows="2" data-finish maxlength="1500">${e(dest?.line)}</textarea></label>`
          : '';
    }
    if (t.matches('[data-ucbranch]')) {
      if (dirty) {
        try {
          apply();
          message('已保存上一个选项');
        } catch (err) {
          t.value = String(branch);
          message(err.message);
          return;
        }
      }
      branch = +t.value;
      drawBoard();
      save();
    }
    if (t.matches('[data-utrace]')) {
      if (!discard()) {
        t.value = state().focus;
        return;
      }
      state().focus = t.value;
      state().refsOff = false;
      drawBoard();
      save();
    }
  });
  function focusStory(i) {
    if (!f.story) return;
    const s = state(),
      n = project.nodes[i];
    s.detail = false;
    ctx.stop();
    editing = '';
    dirty = false;
    origin = null;
    if (n) {
      s.selectedChapter = n.chapterId || '';
      s.selectedNode = n.id;
      s.wideView = false;
      s.open = s.dagLayout ? [...new Set([...s.open, s.selectedChapter])] : [s.selectedChapter];
      active = i;
    }
    drawBoard();
    fit();
    ctx.talk();
    save();
  }
  function protect(ev) {
    if (dirty) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  }
  window.addEventListener('beforeunload', protect);
  return {
    draw: () => {
      if (!dirty) drawBoard();
    },
    restore,
    fit,
    syncMap,
    pinNote,
    showNote,
    cancelDrag: () => {
      cancelDrag?.();
      hideRouteTip();
    },
    zoomAnchor: () => (desk.show() ? desk.frame() : null),
    handle,
    capture,
    refreshMotion,
    discard,
    focusStory,
    saveEdit: () => {
      if (!editing) return false;
      apply();
      return true;
    },
    close: () => {
      hideRouteTip();
      cancelDrag?.();
      desk.destroy();
      clearTimeout(cameraTimer);
      window.removeEventListener('beforeunload', protect);
    },
    update: () => {
      if (f.story && !dirty) drawBoard();
    },
    reset: () => {
      wiresVisible = true;
      tracedId = '';
      pipSession = null;
      delete f.board;
      editing = '';
      origin = null;
      dirty = false;
      extent = null;
    },
  };
}
