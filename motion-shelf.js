'use strict';

// A library selection previews a clip. Applying it to a scene is an explicit host action.
function createMotionShelf(ctx) {
  const { root, a, e, icon, toast } = ctx;
  const q = (selector) => root.querySelector(selector);
  const glyph = (path, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true"><path d="${path}"/></svg>`;
  const search = glyph('M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0Zm-2.2 5.3 5.2 5.2');
  const repeat = glyph('m15 2 4 4-4 4M19 6H7a4 4 0 0 0-4 4v1m6 11-4-4 4-4m-4 4h12a4 4 0 0 0 4-4v-1');
  const trash = glyph('M3 6h18m-12 0V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7');
  const motion = glyph('M2 12h3l2-5 3 12 4-15 3 12 2-4h3', 28);
  const upload = glyph('M3 15v3q0 3 3 3h12q3 0 3-3v-3M12 15V3m-5 5 5-5 5 5');
  const duration = (ms) => ((Number(ms) || 0) / 1000).toFixed(1) + ' 秒';
  const sample = a.sampleClips();
  const presets = new Set(sample.map((c) => c.id));
  const source = (c) => (presets.has(c.id) ? 'preset' : c.id.startsWith('capture_') ? 'own' : 'role');
  const types = { all: '全部', preset: '预置', own: '我的动作', role: '角色自带' };
  const roleName = (r) =>
    r.name + (r.builtin === 'rig' ? ' · 绑骨版' : r.builtin === 'static' ? ' · 静态版' : '');
  const current = () => items.find((c) => c.id === selected);
  const previewRole = () => roles.find((item) => item.key === roleKey);
  const loadedTrack = () => tracks.find((c) => c.id === selected);
  let roles = [],
    roleKey = '',
    items = [],
    tracks = [],
    selected = '',
    type = 'all',
    term = '',
    active = false;
  let viewer,
    version = 0,
    pending = '',
    controller,
    frame,
    error = '',
    ready = false,
    loop = false,
    portrait = true,
    writing = false;
  let stageSignature = '';

  function markup() {
    return `<div class="mvl">
      <div class="mvlHeading">
        <div><h1>动作库</h1><p>上传创作者或玩家表演视频：支持本机即时提取头部动作，并兼容 3DGS 视频动作训练管线。</p></div>
        <button type="button" class="wprimary" data-mv="upload">${upload}上传动作视频</button>
      </div>
      <div class="mvlLayout">
        <section class="mvlBrowse" aria-label="浏览动作">
          <div class="mvlToolbar">
            <div class="mvlFilters" role="group" aria-label="动作来源"></div>
            <label class="mvlSearch">${search}<input data-motion-search type="search" placeholder="搜索动作" aria-label="搜索动作" autocomplete="off" spellcheck="false"></label>
          </div>
          <div class="mvlGrid"></div>
        </section>
        <section class="mvlPlayer" aria-label="动作预览">
          <div class="mvlStage">
            <div class="mvlViewport"></div>
            <div class="mvlTools">
              <label>${icon('user', 16)}<select data-motion-actor aria-label="预览角色"></select>${glyph('m6 9 6 6 6-6', 14)}</label>
              <button type="button" data-mv="fit" title="切换全身与近景" aria-label="切换全身与近景">${icon('expand')}</button>
            </div>
            <div class="mvlHint" role="status"></div>
            <div class="mvlTransport">
              <button type="button" data-mv="play" aria-label="播放动作" title="播放动作" disabled>${icon('play', 17)}</button>
              <div class="mvlTrack"><i></i></div>
              <span class="mvlTime"></span>
              <button type="button" data-mv="loop" title="循环播放" aria-label="循环播放" aria-pressed="false">${repeat}</button>
            </div>
          </div>
          <div class="mvlCaption"></div>
        </section>
      </div>
    </div>`;
  }

  // Imported clips keep only relative rotations. Draw their actual curves without a photo or source video.
  function thumbnail(c) {
    if (presets.has(c.id) && typeof WorkflowArt !== 'undefined' && WorkflowArt[c.id]) {
      return `<img alt="" draggable="false" src="${WorkflowArt[c.id]}">`;
    }
    if (Array.isArray(c.frames) && c.frames.length > 1) {
      const frames = c.frames;
      const scale = Math.max(5, ...frames.map((f) => Math.max(Math.abs(f[1]), Math.abs(f[2]), Math.abs(f[3]))));
      const paths = ['#86ead1', '#aebdfa', '#f4b998'].map((color, i) => {
        const points = frames
          .map(
            (f, j) =>
              ((j / (frames.length - 1)) * 196 + 2).toFixed(1) +
              ',' +
              (40 - (f[i + 1] / scale) * 32).toFixed(1),
          )
          .join(' ');
        return `<polyline fill="none" stroke="${color}" stroke-width="1.65" stroke-linejoin="round" points="${points}"/>`;
      });
      return `<svg viewBox="0 0 200 80" class="mvlCurve" aria-hidden="true">${paths.join('')}</svg>`;
    }
    return motion;
  }
  function collect() {
    const captures = ctx.catalog().map((c) => ({ ...c, name: c.id }));
    const extras = [...tracks, ...(previewRole()?.clips || [])].filter(
      (c) => c.name !== 'idle' && source(c) === 'role',
    );
    const unique = new Map();
    for (const c of [...sample, ...captures, ...extras]) if (!unique.has(c.id)) unique.set(c.id, c);
    items = [...unique.values()];
    if (!current()) selected = items[0]?.id || '';
    if (type === 'role' && !extras.length) type = 'all';
  }
  function cards() {
    const counts = { all: items.length, preset: 0, own: 0, role: 0 };
    for (const item of items) counts[source(item)]++;
    q('.mvlFilters').innerHTML = Object.keys(types)
      .filter((k) => k !== 'role' || counts[k])
      .map(
        (k) =>
          `<button type="button" data-mv="filter" data-source="${k}" aria-pressed="${type === k}">${types[k]}<span>${counts[k]}</span></button>`,
      )
      .join('');
    const matches = items.filter(
      (c) =>
        (type === 'all' || type === source(c)) &&
        (c.label + ' ' + c.name + ' ' + types[source(c)]).toLowerCase().includes(term.toLowerCase()),
    );
    const empty = term && !matches.length;
    q('.mvlGrid').innerHTML =
      matches
        .map(
          (c) =>
            `<button type="button" class="mvlCard" data-motion-id="${e(c.id)}" data-mv="select" aria-pressed="${selected === c.id}" title="预览${e(c.label)}">
        <span class="mvlThumb">${thumbnail(c)}<i>${icon('play', 15)}</i><small>${duration(c.ms)}</small></span>
        <span class="mvlCardText"><strong>${e(c.label)}</strong>${source(c) === 'own' ? `<small class="${c.origin === 'player' ? 'mvlCoCreate' : ''}">${c.origin === 'player' ? '玩家共创' : '我的'}</small>` : ''}</span>
      </button>`,
        )
        .join('') +
      (empty
        ? `<div class="mvlNone">没有找到“${e(term)}”<button type="button" data-mv="clear">查看全部</button></div>`
        : '') +
      (!term && ['own', 'all'].includes(type)
        ? `<button type="button" class="mvlDrop" data-mv="upload"><i>${icon('plus', 22)}</i>点击或拖入动作视频<small>0.5–12 秒 · 最大 64 MB</small></button>`
        : '');
  }
  function description() {
    const c = current();
    const caption = q('.mvlCaption');
    if (!c) {
      caption.innerHTML = '';
      return;
    }
    const own = source(c) === 'own';
    const originTag = own
      ? c.origin === 'player'
        ? '玩家共创视频 · 头部动作'
        : '创作者视频 · 头部动作'
      : source(c) === 'role'
        ? '角色自带动作'
        : '预置动作';
    caption.innerHTML = `<div class="mvlInfo"><div><h2 title="${e(c.label)}">${e(c.label)}</h2>
      <small>${originTag}<i></i>${duration(c.ms)}</small></div>
      ${own ? `<button type="button" data-mv="rename" aria-label="重命名动作" title="重命名动作">${icon('pen')}</button><button type="button" data-mv="remove" aria-label="移出动作库" title="移出动作库">${trash}</button>` : ''}
      </div>
      <button type="button" class="mvlApply" data-mv="apply">${ctx.hasScene() ? '用于当前情节' : '前往剧本搭建'}${icon('arrow')}</button>`;
    updateControls();
  }
  function updateControls() {
    const b = q('[data-mv="play"]'),
      c = current(),
      track = loadedTrack();
    b.disabled = !track || !ready;
    q('[data-mv="fit"]').disabled = !ready;
    q('[data-mv="loop"]').disabled = b.disabled;
    b.title = controller ? '停止播放' : '播放动作';
    b.setAttribute('aria-label', b.title);
    b.innerHTML = icon(controller ? 'stop' : 'play', 17);
    q('.mvlTime').textContent = duration(track?.ms || c?.ms);
    const hint = q('.mvlHint');
    const role = previewRole();
    const isSplat = role && ['ply', 'splat', '3dgs'].includes(role.format);
    q('.mvlStage')?.classList.toggle('is3dgs', !!isSplat);
    hint.textContent =
      error ||
      (!ready
        ? role?.driverId
          ? `已绑定自研 3DGS 驱动（${role.driverId}）· 动作由公司播放器执行`
          : '正在加载角色…'
        : !track
          ? isSplat
            ? '静态 3DGS 资产预览中 · 绑定视频训练后的动作驱动即可播放'
            : '这个角色无法预览该动作，请切换角色。'
          : '');
    hint.hidden = !hint.textContent;
    const use = q('[data-mv="apply"]');
    if (use) use.disabled = ctx.hasScene() && !track;
    for (const card of root.querySelectorAll('[data-motion-id]')) {
      const selectedCard = card.dataset.motionId === selected;
      card.setAttribute('aria-pressed', String(selectedCard));
      card.classList.toggle('mvlPlaying', !!controller && selectedCard);
      const symbol = card.querySelector('.mvlThumb i');
      if (symbol) symbol.innerHTML = icon(controller && selectedCard ? 'stop' : 'play', 15);
    }
  }
  function stop() {
    pending = '';
    cancelAnimationFrame(frame);
    const running = controller;
    controller = undefined;
    running?.abort();
    const fill = q('.mvlTrack i');
    if (fill) fill.style.transform = 'scaleX(0)';
  }
  function unmount() {
    version++;
    stop();
    viewer?.dispose();
    viewer = undefined;
    ready = false;
    tracks = [];
    stageSignature = '';
  }
  function switchFrame() {
    portrait = !portrait;
    viewer?.fit(portrait ? 'portrait' : 'body');
  }
  async function play() {
    if (!ready) {
      if (!error) pending = selected;
      return;
    }
    const track = loadedTrack();
    if (!track) return;
    stop();
    const run = (controller = new AbortController());
    const fill = q('.mvlTrack i');
    updateControls();
    try {
      do {
        const start = performance.now();
        const tick = (now) => {
          if (run.signal.aborted || controller !== run) return;
          fill.style.transform =
            'scaleX(' + Math.max(0, Math.min(1, (now - start) / Math.max(track.ms, 1))) + ')';
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        const ok = await viewer.play(track.name, run.signal);
        if (!ok || controller !== run) return;
        cancelAnimationFrame(frame);
      } while (loop && !run.signal.aborted);
    } catch (err) {
      if (!run.signal.aborted) toast(err.message || '动作播放失败');
    } finally {
      if (controller === run) {
        stop();
        updateControls();
      }
    }
  }

  function populateRoles() {
    roles = ctx.library();
    if (!roles.length) roles = [a.demo()];
    const role = roles.find((r) => r.key === roleKey || (r.driverId && r.driverId === roleKey)) || roles[0];
    roleKey = role.key;
    q('[data-motion-actor]').innerHTML = roles
      .map(
        (r) => `<option value="${e(r.key)}" ${r.key === roleKey ? 'selected' : ''}>${e(roleName(r))}</option>`,
      )
      .join('');
  }
  function framing() {
    // Keep gestures with arm movement in the wider frame.
    portrait = selected.startsWith('capture_') || (presets.has(selected) && !selected.startsWith('wave'));
    viewer?.fit(portrait ? 'portrait' : 'body');
  }
  // A focus sync can arrive after the user starts an inline rename.
  function syncPreview() {
    const field = q('[data-motion-name]');
    if (!writing && field && field.dataset.motionName === selected) updateControls();
    else description();
  }
  async function loadRole(autoplay = false) {
    const role = previewRole(),
      custom = ctx.catalog();
    const signature = JSON.stringify([role.key, ...custom.map((c) => c.id)]);
    if (signature === stageSignature && !error) {
      collect();
      cards();
      syncPreview();
      if (autoplay) play();
      return;
    }
    unmount();
    stageSignature = signature;
    const token = version;
    error = '';
    collect();
    if (autoplay) pending = selected;
    cards();
    syncPreview();
    const valid = () => active && token === version;
    try {
      if (role.driverId && role.format === '3dgs') {
        stageSignature = signature;
        tracks = role.clips || [];
        ready = false;
        error = '';
        collect();
        cards();
        syncPreview();
        updateControls();
        return;
      }
      const bytes = await a.bytesFor(role);
      if (!valid()) return;
      viewer = YingViewer.mount(q('.mvlViewport'), { stage: false });
      const result = await viewer.load(bytes, role.format, custom);
      if (!valid()) return;
      tracks = a.asClips(role, result, custom);
      ready = true;
      collect();
      cards();
      framing();
      syncPreview();
      if (pending === selected) play();
    } catch (err) {
      if (!valid()) return;
      viewer?.dispose();
      viewer = undefined;
      pending = '';
      error = err.message || '角色加载失败，请切换角色。';
      updateControls();
    }
  }

  async function manage(remove = false) {
    if (writing) return;
    const clip = current();
    if (!clip || source(clip) !== 'own') return;
    const input = q('[data-motion-name]');
    const label = input?.value.trim();
    if (!remove && !label) {
      toast('请填写动作名称。');
      input?.focus();
      return;
    }
    if (remove && !confirm(`从动作库移除「${clip.label}」？已保存到作品的动作副本会保留。`)) return;
    const currentCatalog = ctx.catalog();
    const next = remove
      ? currentCatalog.filter((c) => c.id !== clip.id)
      : currentCatalog.map((c) => (c.id === clip.id ? { ...c, label } : c));
    writing = true;
    try {
      await ctx.updateCatalog(next);
      if (!active) return;
      if (remove) {
        term = '';
        q('[data-motion-search]').value = '';
        stop();
      }
      await loadRole();
      toast(remove ? '已移出动作库' : '动作已重命名');
    } finally {
      writing = false;
    }
  }
  async function click(event) {
    const b = event.target.closest('[data-mv]');
    if (!active || !b || b.disabled || writing) return;
    try {
      switch (b.dataset.mv) {
        case 'upload':
          stop();
          updateControls();
          ctx.upload();
          break;
        case 'filter':
        case 'clear':
          type = b.dataset.source || 'all';
          if (b.dataset.mv === 'clear') {
            q('[data-motion-search]').value = '';
            term = '';
          }
          cards();
          updateControls();
          break;
        case 'select': {
          const playing = selected === b.dataset.motionId && !!controller;
          stop();
          selected = b.dataset.motionId;
          if (!current()) return;
          framing();
          description();
          if (!playing) play();
          if (root.clientWidth < 760) root.scrollTo({ top: 0, behavior: 'instant' });
          break;
        }
        case 'fit':
          switchFrame();
          break;
        case 'play':
          if (controller) {
            stop();
            updateControls();
          } else play();
          break;
        case 'loop':
          loop = !loop;
          b.setAttribute('aria-pressed', String(loop));
          break;
        case 'apply':
          if (current()) await ctx.apply(current());
          break;
        case 'rename': {
          q('.mvlCaption').innerHTML =
            `<label>动作名称<input data-motion-name="${e(current().id)}" maxlength="60" value="${e(current().label)}"></label>
            <div class="mvlEdit"><button type="button" data-mv="cancel">取消</button><button type="button" class="wprimary" data-mv="save">保存名称</button></div>`;
          q('[data-motion-name]').select();
          break;
        }
        case 'cancel':
          description();
          break;
        case 'save':
          await manage();
          break;
        case 'remove':
          await manage(true);
          break;
      }
    } catch (err) {
      toast(err.message || '操作未完成，请重试。');
    }
  }
  function onChange(event) {
    if (!event.target.matches('[data-motion-actor]')) return;
    roleKey = event.target.value;
    loadRole();
  }
  function onInput(event) {
    if (!event.target.matches('[data-motion-search]')) return;
    term = event.target.value.trim();
    cards();
    updateControls();
  }
  function onKey(event) {
    if (event.isComposing || !event.target.matches('[data-motion-name]')) return;
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      q(event.key === 'Escape' ? '[data-mv="cancel"]' : '[data-mv="save"]').click();
    }
  }
  function open() {
    if (active) return refresh();
    active = true;
    roleKey = ctx.actor();
    loop = false;
    type = 'all';
    term = '';
    root.innerHTML = markup();
    root.addEventListener('click', click);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    root.addEventListener('keydown', onKey);
    root.scrollTop = 0;
    return refresh();
  }
  function close() {
    active = false;
    unmount();
    root.removeEventListener('click', click);
    root.removeEventListener('change', onChange);
    root.removeEventListener('input', onInput);
    root.removeEventListener('keydown', onKey);
    root.replaceChildren();
  }
  function refresh(id) {
    if (!active) return;
    populateRoles();
    if (id) {
      selected = id;
      type = 'own';
      term = '';
      q('[data-motion-search]').value = '';
      q('.mvlGrid').scrollTop = 0;
    }
    return loadRole(!!id);
  }
  return { open, close, refresh };
}
