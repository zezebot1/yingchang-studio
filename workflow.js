'use strict';
const Workflow = (() => {
  const steps = ['人物照片', '静态角色', '动作库', '互动剧本', '试演', '视频动作'],
    ids = ['idea', 'actor', 'motion', 'story', 'play', 'video'];
  const ico = ['image', 'cube', 'run', 'script', 'stage', 'film'];
  const A = () => AvatarStudio;
  const directSettings = new WeakMap(),
    modes = new WeakMap();
  function blank() {
    return {
      version: 1,
      title: '未命名画布',
      actor: '主角',
      actorId: 'lead',
      setup: '等待剧本',
      actions: [],
      nodes: [{ id: 'start', name: '开场', pose: '桌前', line: '等你开口。', branches: [], ending: true }],
    };
  }
  const init = () => ({
    step: 0,
    story: false,
    space: 'roles',
    direction: [],
    custom: [],
    selected: [],
    history: [],
    layout: {},
    notes: [],
    name: '',
    source: '',
    photo: '',
    asset: '',
  });
  const exampleBooks = new WeakSet();
  function create(space = 'roles', example = '') {
    if (space === 'story' && ['mist', 'guardian', 'galgame'].includes(example)) {
      const draft =
          example === 'guardian'
            ? guardianChronicle(typeof GuardianFrames !== 'undefined' ? GuardianFrames : MistFrames)
            : example === 'galgame'
              ? sakuraGal(MistFrames)
              : mistHarbor(MistFrames),
        doc = safeDoc(draft);
      doc.flow = { ...init(), ...draft.flow };
      openBook(doc);
      return;
    }
    const doc = makeBook(blank());
    if (space === 'story' && example === 'platform') exampleBooks.add(doc);
    doc.flow = init();
    if (space === 'story') doc.flow.space = space;
    openBook(doc);
  }
  function enter(key) {
    if (!book.flow) {
      book.flow = {
        ...init(),
        story: true,
        step: 3,
        name: project.actor,
        asset: /^(yc_lan_tripo|av_)/.test(project.actorId) ? project.actorId : '',
        selected: project.actions.map((a) => a.id),
      };
    }
    if (key && !book.flow.task) {
      Object.assign(book.flow, { asset: key, space: 'roles', photo: '', name: '', step: 1, selected: [] });
    } else book.flow.space = 'story';
    switchPage('flow');
    persist();
  }
  const e = (s) => esc(String(s ?? ''));
  const orbit = `<svg viewBox="0 0 96 80" fill="none" class="worbit"><defs><linearGradient id="wag" x2="1" y2=".6"><stop stop-color="#8dfce0"/><stop offset=".43" stop-color="#50cfff"/><stop offset="1" stop-color="#b296ff"/></linearGradient></defs>${Array.from({ length: 9 }, (_, i) => `<ellipse cx="48" cy="40" rx="34" ry="16" transform="rotate(${-52 + i * 12} 48 40)" stroke="url(#wag)" stroke-width="1.6" opacity="${0.45 + i * 0.065}"/>`).join('')}<path fill="white" d="m76 3 2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5Z"/></svg>`;
  function page() {
    Object.assign(paths, {
      cube: 'm12 2 9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5M12 12v10M8 4.5l9 5',
      run: 'M16 5a1.75 1.75 0 1 1 0-3.5A1.75 1.75 0 0 1 16 5ZM5 10l3-3 5 .5 3 4 5-1M13 8l-3 6 5 2 1 6M10 14l-3 5H2',
      note: 'M4 3h16v13l-5 5H4ZM14 21v-6h6M8 8h7m-7 4h4',
      swap: 'M3 8h17l-5-5M21 16H4l5 5',
      clip: 'm8 12 5-5a3 3 0 1 1 4 4l-7 7a5 5 0 0 1-7-7l8-8a7 7 0 0 1 10 10l-7 7',
    });
    const a = A(),
      doc = book,
      f = doc.flow,
      root = $('#app'),
      http = /^https?:/.test(location.protocol);
    f.space ??= f.story ? 'story' : 'roles';
    f.direction ??= [];
    if (f.board) f.board.detail = false;
    const q = (s) => root.querySelector(s),
      all = (s) => [...root.querySelectorAll(s)];
    const btn = (cmd, label = '', ic = '', cls = '', value = '', attr = '') =>
      `<button type="button" class="${cls}" data-wf="${cmd}" data-value="${e(value)}" ${attr}>${ic ? icon(ic, 17) : ''}${label}</button>`;
    const tool = (cmd, ic, title, cls = '', value = '') =>
      btn(cmd, '', ic, 'wi ' + cls, value, `title="${e(title)}" aria-label="${e(title)}"`);
    const pic = (id, cl = '') =>
      `<img draggable="false" alt="" class="${cl}" src="${WorkflowArt[id] || WorkflowArt.idle}">`;
    const mini = (cmd, ic, label, sub) =>
      btn(
        cmd,
        `<i>${icon(ic, 20)}</i><span><b>${label}</b><small>${sub}</small></span>${icon('next', 14)}`,
        '',
        'wmini',
      );
    let closed = false,
      photo = '',
      asset = null,
      actorInfo = null,
      providers = [],
      library = [],
      catalog = [],
      sharedMotions = [],
      desk = 'canvas',
      samplesOnDisk = [],
      timer,
      asking = false,
      creating = false,
      fail = '',
      warn = '',
      viewer,
      loaded = false,
      mounted = 0,
      playing = '',
      mobile = innerWidth < 820,
      chat = !mobile && f.chat !== false,
      desktopChat = f.chat !== false,
      hand = false,
      zoom = 1,
      dx = 0,
      dy = 0,
      undo = null,
      controller,
      refreshing = false,
      agentMode = 'local',
      attachment = '',
      slide = 0;
    const alive = () => !closed && book === doc && tab === 'flow';
    const log = (err) => {
      if (alive()) message(err.message || err);
    };
    const save = () => {
      if (alive()) persist();
    };
    const snapshotFlow = () => ({
      story: f.story,
      board: f.board ? copy(f.board) : null,
      project: copy(project),
      step: f.step,
      direction: copy(f.direction),
      selected: [...f.selected],
      order: f.order?.slice(),
      managed: f.managed?.slice(),
      positions: copy(book.positions),
      art: book.art,
      stills: book.stills,
      source: book.source,
      sources: book.sources,
    });
    const ready = () => desk === 'canvas' && !rolesOpen() && !!f.story;
    const baseURL = '/api/avatars';
    const desc = (p) =>
      `${p.chapters?.length || 1} 章 · ${p.nodes.length} 场 · ${p.nodes.filter(ChapterFlow.explicitEnd).length} 个结局`;
    const keyName = () => f.name || (f.story ? project.actor : '') || '主角';
    const actions = () =>
      [...(asset?.clips || []), ...f.custom.map((c) => ({ ...c, name: c.id }))].filter(
        (c, i, r) => r.findIndex((j) => j.id === c.id) === i && c.name !== 'idle',
      );
    const selected = () => actions().filter((c) => f.selected.includes(c.id));
    const access = () =>
      providers.includes('company') ? 'company' : providers.includes('meshy') ? 'meshy' : providers[0] || '';
    const fmt = (a) => (a?.format === 'glb' ? 'GLB' : '3DGS');
    const canPlay = () => f.story && project.nodes.length > 0;
    const completed = (p) => {
      const err = checkProject(p);
      if (err.length) throw Error(err[0]);
      return p;
    };
    const panel = `<div class="wchat">
 <div class="wchhead"><span class="wa-star">${icon('magic', 19)}</span><b>创作助手</b><span class="wsp"></span>${tool('clear', 'plus', '新对话')}${tool('chat', 'prop', '收起对话')}</div>
 <div class="wtalk" aria-live="polite"></div>
 <div class="wcompose"><div id="wfile"></div><textarea maxlength="4000" rows="3" placeholder="输入故事构想，或描述想修改的情节…" aria-label="与创作助手对话"></textarea>
 <div class="wchfoot">${tool('text', 'clip', '添加剧本原稿')}${tool('shortcuts', 'magic', '常用指令')}<span class="wsp"></span>${btn('mode', '本地编排' + icon('down', 13), '', 'wmodes')}${tool('send', 'send', '发送', 'wsend')}</div></div><div class="wdisclose">提案经你确认后才会写入画布</div></div>`;
    root.innerHTML = `<div class="wf" data-view="canvas">${CanvasHome.rail()}<div class="wwork">
 <div class="wtop"><div class="docTools">${btn('project', '<b></b>' + icon('down', 14), '', 'wtitle')}<div class="docActionGroup" role="group" aria-label="文档与编辑">${btn('new', '', 'plus', 'wnew', '', 'title="新建画布" aria-label="新建画布"')}${tool('undo', 'undo', '撤销上次修改 (Ctrl+Z)', 'wundo')}</div><span id="autosave"></span></div><div role="group" class="workspaceTabs" aria-label="创作区">${btn('roleSpace', '角色', 'user', 'roleTab')}${btn('scriptSpace', '剧本搭建', 'tree', 'storyTab')}</div><div class="boardTools">
    <div class="fileActions" role="group" aria-label="工程与助手">
      <button data-cmd="output" title="导出工程与独立试玩页" aria-label="导出" class="wi wexport">${icon('download', 17)}</button>
      ${tool('chat', 'boardChat', '创作助手面板', 'wexpand')}
    </div>
    ${btn('play', '试演', 'play', 'waudience', '', 'title="进入沉浸式试演剧院（支持切换玩家视角与导演监看）"')}
  </div></div>
 <div class="ideaDesk" hidden></div><div class="motionDesk" hidden></div><div class="castDesk" hidden></div><div class="warea"><div class="wworld"><svg class="wwires"></svg><div class="wnodes"></div></div><div class="wempty"></div></div>
 <div class="wzoom">${tool('pointer', 'mouse', '选择与移动节点 (V)', 'won')}${tool('hand', 'hand', '平移画布 (H)')}<em></em>${tool('fit', 'fit', '适应画布 (F)')}${tool('less', 'minus', '缩小')}${btn('one', '100%', '', 'wpct')}${tool('more', 'plus', '放大')}<em></em>${tool('note', 'note', '添加便签')}</div>
 <div class="wdrop">${icon('upload', 32)}松开以添加素材</div></div>
 ${panel}<dialog class="wmodal"></dialog>
 <input hidden type="file" id="wphoto" accept="image/png,image/jpeg"><input hidden type="file" id="wmodel" accept=".glb,.splat,.ply"><input hidden type="file" id="wvideo" accept="video/mp4,video/webm,video/quicktime"><input hidden type="file" id="wtext" accept=".txt,.md,text/plain">
 </div>`;
    const shell = q('.wf'),
      area = q('.warea'),
      world = q('.wworld'),
      modal = q('.wmodal'),
      textBox = q('.wcompose textarea');
    const stop = () => {
      mounted++;
      viewer?.dispose();
      viewer = null;
      playing = '';
      loaded = false;
    };
    const unified = createUnified({
      f,
      shell,
      world,
      area,
      q,
      e,
      save,
      selected: () => project.actions,
      castOptions,
      roleBy: sceneRole,
      allowedClips,
      ensureActions,
      stop,
      talk,
      refreshContext,
      photo: () => (f.photo === 'sample' ? 'sample' : photo),
      name: keyName,
      hasAsset: () => !!(asset || f.asset),
      sample: () => !!(asset?.sample || asset?.builtin || f.photo === 'sample'),
      camera: () => ({ x: dx, y: dy, z: zoom }),
      move: (z, x, y) => {
        zoom = z;
        dx = x;
        dy = y;
        paint(true);
      },
      play: (i) => leave('stage', i, true),
      commit: (p, i, direction) => {
        completed(ChapterFlow.markDraft(p));
        undo = snapshotFlow();
        if (direction) SceneDirection.put(f, p, direction);
        saveTracks(p);
        project = book.project = p;
        active = i;
        reset();
        head();
        refresh(3);
        talk();
        save();
      },
    });
    const onKey = (ev) => {
      if (
        alive() &&
        !dialog.open &&
        !modal.open &&
        (ev.ctrlKey || ev.metaKey) &&
        ev.key.toLowerCase() === 's'
      ) {
        ev.preventDefault();
        try {
          if (desk !== 'canvas' || rolesOpen() || !unified.saveEdit()) save();
          message('已保存到当前工程');
        } catch (err) {
          log(err);
        }
        return;
      }
      if (!alive() || dialog.open || modal.open || ev.target.closest('input,textarea,[contenteditable]'))
        return;
      if (ev.key === 'Escape') {
        if (desk !== 'canvas') {
          visit('canvas');
          return;
        }
        if (rolesOpen()) return;
        if (mobile && chat) toggle(false);
        else if (shell.classList.contains('ufocused')) q('[data-unify=cancel]').click();
        else setHand(false);
      }
      if (desk !== 'canvas' || rolesOpen() || shell.classList.contains('sdIndex')) return;
      if (
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        !ev.isComposing &&
        !ev.target.closest('select') &&
        canNavigate()
      ) {
        const key = ev.key.toLowerCase();
        if (key === 'f') fit();
        if (key === 'h' || key === 'v') setHand(key === 'h');
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        reverse();
      }
    };
    function onResize() {
      const m = innerWidth < 820;
      if (m !== mobile) {
        mobile = m;
        toggle(!mobile && desktopChat);
      } else if (ready()) unified.restore();
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    detach = () => {
      closed = true;
      motionShelf.close();
      unified.close();
      stop();
      controller?.abort();
      clearTimeout(timer);
      window.removeEventListener('focus', syncRoles);
      closeMotion();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      if (photo.startsWith('blob:')) URL.revokeObjectURL(photo);
    };
    function toggle(s) {
      chat = s;
      shell.classList.toggle('wclosed', !s);
      q('.wexpand')?.setAttribute('aria-pressed', String(!!s));
      if (!mobile) desktopChat = chat;
      if (f.story) f.chat = desktopChat;
      if (ready()) unified.restore();
    }
    function head() {
      q('.wtitle b').textContent = project.title;
      document.title = project.title + ' · 映场画布';
      q('.wundo').disabled = !undo;
      q('.wexport').disabled = !canPlay();
      q('.waudience').disabled = !canPlay();
      shell.classList.toggle('inRoles', rolesOpen());
      q('.roleTab').setAttribute('aria-pressed', String(rolesOpen()));
      q('.storyTab').setAttribute('aria-pressed', String(!rolesOpen()));
      q('.wmodes').innerHTML =
        (agentMode === 'direct' ? '自定义模型' : agentMode === 'model' ? '对话模型' : '本地编排') +
        icon('down', 14);
      const pill = q('.castStatusPill');
      if (pill) pill.hidden = true;
    }

    const rolesOpen = () => f.space === 'roles';
    const pool = () => {
      const demo = a.demo();
      demo.clips = a.sampleClips();
      const list = [demo, ...library];
      if (asset) list.unshift(asset);
      return [
        ...new Map(
          list
            .slice()
            .reverse()
            .map((x) => [x.key, x]),
        ).values(),
      ].reverse();
    };
    const roleBy = (key) => pool().find((x) => x.key === key || a.activeKey(x) === key);
    const roleTitle = (x) => (x.key === f.asset && f.name ? f.name : x.name);
    function sceneRole(key) {
      return roleBy(key || project.actorId);
    }
    function allowedClips(key) {
      const item = sceneRole(key);
      if (!item) return key ? [] : project.actions;
      const original = item.sample ? a.sampleClips() : item.clips || [];
      const all = [...original, ...(item.format === 'glb' && item.compatible !== false ? catalog : [])];
      return [...new Map(all.filter((c) => c.name !== 'idle').map((c) => [c.id, c])).values()];
    }
    function ensureActions(p, roleKey, ids, pose) {
      const list = allowedClips(roleKey);
      for (const id of new Set(ids.filter(Boolean))) {
        const c = list.find((c) => c.id === id);
        if (p.actions.some((a) => a.id === id)) continue;
        if (!c) throw Error('当前角色没有这段动作，请重新选择。');
        p.actions.push({
          id,
          label: c.label.slice(0, 120),
          ms: Math.max(300, Math.min(12000, c.ms || 1500)),
          use: 'gesture',
          from: pose,
          to: pose,
          shot: 'face',
        });
      }
    }
    function syncCatalog(items) {
      sharedMotions = items;
      const shadow = new Map(f.custom.map((item) => [item.id, item]));
      for (const item of items) shadow.set(item.id, item);
      catalog = [...shadow.values()];
    }
    async function updateCatalog(next) {
      await a.storage('files', 'put', 'wf-catalog', next);
      if (alive()) syncCatalog(next);
    }
    const motionShelf = createMotionShelf({
      root: q('.motionDesk'),
      a,
      e,
      icon,
      toast: message,
      library: () => pool().map((x) => ({ ...x, name: roleTitle(x) })),
      actor: () => (rolesOpen() ? f.asset : sceneRole(q('[data-scene-role]')?.value)?.key || f.asset),
      catalog: () => sharedMotions,
      hasScene: () => !!(f.story && !rolesOpen() && q('[data-ucaction]')),
      upload: () => {
        const input = q('#wvideo');
        input.value = '';
        input.click();
      },
      updateCatalog,
      apply: (clip) => {
        const bind = f.story && !rolesOpen() && q('[data-ucaction]');
        visit('canvas');
        if (rolesOpen()) space('story');
        const field = q('[data-ucaction]');
        if (!bind || !field) return message('在有玩家选项的情节中，可从动作库选用这个动作。');
        unified.refreshMotion();
        if (!Array.from(field.options).some((o) => o.value === clip.id))
          return message('本场角色或姿态不支持该动作，请换用兼容角色。');
        field.value = clip.id;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.scrollIntoView({ block: 'nearest' });
        message('已选用「' + clip.label + '」，保存修改后生效。');
      },
    });
    function visit(next, restore = true) {
      if (desk === next) return;
      if (desk === 'motions') motionShelf.close();
      if (rolesOpen()) stop();
      desk = next;
      shell.dataset.view = next;
      for (const button of all('[data-desk]'))
        button.setAttribute('aria-pressed', String(button.dataset.desk === desk));
      const ideas = q('.ideaDesk'),
        shelf = q('.motionDesk');
      ideas.hidden = next !== 'ideas';
      shelf.hidden = next !== 'motions';
      if (next === 'ideas') {
        ideas.innerHTML = CanvasHome.ideas(f.idea || '', f.story, e, q('.wmodes').textContent.trim());
      } else if (next === 'motions') {
        motionShelf.open();
      } else if (restore) {
        if (rolesOpen()) draw();
        else {
          refreshRoles();
          unified.refreshMotion();
          if (f.story) unified.restore();
        }
      }
    }
    function saveTracks(p) {
      const ids = new Set(p.actions.map((c) => c.id));
      f.custom = catalog.filter((c) => ids.has(c.id) || f.selected.includes(c.id));
    }
    function castOptions(key = '', withDefault = true) {
      const option = (k, label) =>
        `<option value="${e(k)}" ${k === key ? 'selected' : ''}>${e(label)}</option>`;
      const items = pool();
      return (
        (withDefault ? option('', '跟随主演 · ' + project.actor) : '') +
        (key && !items.some((x) => x.key === key) ? option(key, '角色未加载') : '') +
        items
          .map((x) =>
            option(
              x.key,
              roleTitle(x) + (x.builtin === 'rig' ? ' · 绑骨版' : x.builtin === 'static' ? ' · 静态版' : ''),
            ),
          )
          .join('')
      );
    }
    function castList() {
      return pool()
        .map((x) => {
          const sample = x.sample || x.builtin;
          const title = roleTitle(x);
          const subtitle = x.sample
            ? '内置角色'
            : x.builtin === 'rig'
              ? 'Meshy · 绑骨版'
              : x.builtin === 'static'
                ? 'Meshy · 静态版'
                : (a.labels[x.provider] || '本机') + ' · ' + fmt(x);
          const thumb = sample
            ? pic('portrait')
            : x.thumb && /^data:image\//.test(x.thumb)
              ? `<img alt="" src="${e(x.thumb)}">`
              : icon('user', 24);
          const selected = asset?.key === x.key;
          return btn(
            x.sample ? 'demo' : 'asset',
            `<i>${thumb}</i><span><b>${e(title)}</b><small>${e(subtitle)}</small></span>${selected ? icon('check', 16) : ''}`,
            '',
            'castItem' + (selected ? ' selected' : ''),
            x.key,
          );
        })
        .join('');
    }
    function castScreen() {
      const draft = !!f.photo && !asset;
      const current = asset ? keyName() : draft ? f.name : '新角色';
      const action = f.story && f.board?.edit ? '用于当前情节' : f.story ? '设为剧本主演' : '使用角色写剧本';
      const hasCompany3dgs = providers.includes('company');
      const assetMotions = asset ? allowedClips(asset.key).length : 0;
      const coCreateCount = catalog.filter((c) => c.origin === 'player').length;
      const isSplat = asset && ['ply', 'splat', '3dgs'].includes(asset.format);
      return `<div class="rolePage">
        <div class="roleHeading"><div><h1>角色</h1><p>上传人物照片生成 3DGS 或网格角色，并用动作视频驱动演出。</p></div>
        <div>${btn('model', '导入模型', 'folder', 'importRole')}${btn('newRole', '新建角色', 'plus', 'wprimary')}</div></div>
        <div class="roleColumns">
          <section class="roleShelf"><h3>角色库 <span>${pool().length}</span></h3>
            <div class="roleList">${castList()}</div>
            <div class="roleExtras">${samplesOnDisk
              .filter((k) => !library.some((x) => x.builtin === k))
              .map((k) =>
                btn('disk', '载入' + (k === 'rig' ? '绑骨' : '静态') + '样本', 'cube', 'sampleLink', k),
              )
              .join('')}</div>
          </section>
          <section class="roleStage"><div class="roleCaption"><div><span>${asset ? '角色预览' : '角色制作'}</span><h2>${e(current)}</h2></div>
           ${asset ? `<div>${tool('view', 'expand', '切换全身与近景')}${tool('download', 'download', '下载角色模型')}</div>` : ''}</div>
           <div class="roleView" data-node="1"><div class="wnbody">${modelBody()}</div></div>
           ${asset ? `<div class="rotateTip">${icon('hand', 16)}拖动旋转　·　滚轮缩放</div>` : ''}
          </section>
          <section class="roleInspector"><h3>角色资料</h3>
            <label>角色名称<div class="roleNameRow"><input data-name maxlength="80" value="${e(current)}" placeholder="输入角色名称" ${blocker() ? 'disabled' : ''}><button type="button" class="roleColorBtn" data-wf-role-color style="--rc:${e(DialoguePages.colorOf(current))}" title="选择「${e(current)}」的对话颜色" aria-label="选择角色颜色"></button></div></label>
            <div class="sourceTitle">人物照片</div>
            <button class="sourcePic" data-wf="photo" ${blocker() ? 'disabled' : ''}>${photo ? `<img src="${e(photo)}" alt="人物照片">` : asset?.sample || asset?.builtin ? pic('body') : icon('image', 32)}<span>${icon('upload', 14)}${photo ? '更换照片' : '上传照片'}</span></button>
            <small>单人正面全身照 · JPG / PNG · 5 MB 以内</small>
            ${
              asset
                ? `<dl><dt>资产格式</dt><dd>${fmt(asset)}</dd><dt>来源</dt><dd>${e(asset.sample ? '内置角色' : a.labels[asset.provider] || '本机导入')}</dd><dt>3DGS 服务</dt><dd>${hasCompany3dgs ? '自研已连接' : '待连接 · 可先导入'}</dd></dl>
                   <div class="roleMotionBox"><strong><span>动作与视频训练</span><span>${assetMotions} 个可用${coCreateCount ? ` · 含 ${coCreateCount} 个共创` : ''}</span></strong><small>${isSplat ? '步骤1：静态 3DGS 资产可在本机预览 · 步骤2：上传团队或玩家视频训练该 3DGS 动作后即可驱动。' : '步骤1：静态/骨骼资产就绪 · 步骤2：上传创作者与玩家视频训练或提取新动作。'}</small><button type="button" data-desk="motions">打开动作库 · 上传视频训动作 ${icon('arrow', 14)}</button></div>`
                : '<p>照片生成任务可以在后台继续，完成后会出现在角色库里。</p>'
            }
            <div class="roleCTA">${asset ? btn('useCast', action + icon('arrow', 16), '', 'wprimary') : ' '}
            ${asset && asset.provider === 'meshy' && (asset.jobId || asset.task) && asset.kind === 'model' ? btn('rig', '自动绑骨', 'run', 'importRole') : ''}
            ${asset?.builtin === 'static' ? btn('disk', '载入已绑骨版本', 'cube', 'importRole', 'rig') : ''}
            ${!asset ? btn('scriptSpace', '先搭建剧本', 'script', 'importRole') : ''}</div>
          </section>
        </div>
      </div>`;
    }
    function space(next) {
      if (desk !== 'canvas') visit('canvas', false);
      if (next === 'roles' && !asset && !f.asset && !f.photo && !blocker()) useDefaultActor();
      f.space = next;
      f.step = next === 'roles' ? 1 : 3;
      close();
      draw();
      talk();
      save();
    }
    function useCast() {
      if (!asset) throw Error('请先选择一个已完成的角色。');
      if (!loaded && !asset.driverId && !asset.sample) throw Error('请等待角色预览加载完成。');
      if (f.story && f.board?.edit) {
        const key = asset.key;
        space('story');
        const sel = q('[data-scene-role]');
        if (sel) {
          sel.value = key;
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          message('已调入本场，检查动作后保存修改。');
        }
        return;
      }
      if (f.story) {
        const p = copy(project);
        const clips = allowedClips(asset.key);
        const supports = (id) => !id || clips.some((c) => c.id === id);
        const bound = p.nodes.filter((n) => !SceneDirection.read(n)?.key);
        if (
          bound.some(
            (n) =>
              n.branches.some((b) => !supports(b.actionId)) || (n.gestures || []).some((id) => !supports(id)),
          )
        )
          throw Error('该角色缺少部分情节已绑定的动作。请改在单个情节中选角并调整动作。');
        p.actor = keyName();
        p.actorId = a.activeKey(asset);
        ensureActions(
          p,
          asset.key,
          clips.filter((c) => !c.id.startsWith('capture_')).map((c) => c.id),
          p.nodes[0]?.pose || '桌前',
        );
        completed(p);
        undo = snapshotFlow();
        project = book.project = p;
        for (const d of f.direction || []) if (!d.key) d.moves = d.moves.filter(supports);
        saveTracks(p);
        reset();
      }
      space('story');
    }
    function refreshRoles() {
      if (!alive()) return;
      if (rolesOpen()) {
        const list = q('.roleList');
        if (list) list.innerHTML = castList();
      } else if (!f.story) {
        const sel = q('[data-lead-role]');
        if (sel) sel.innerHTML = castOptions(f.asset || 'yc_lan_tripo', false);
      } else {
        const sel = q('[data-scene-role]');
        if (sel) sel.innerHTML = castOptions(sel.value);
      }
    }
    async function syncRoles() {
      const [values, records] = await Promise.all([
        a.storage('assets', 'getAll').catch(() => null),
        a.storage('files', 'get', 'wf-catalog').catch(() => null),
      ]);
      if (!alive() || !values) return;
      const changed = records && JSON.stringify(records) !== JSON.stringify(sharedMotions);
      if (changed) syncCatalog(records);
      library = values.filter((x) => x.status === 'ready').sort((x, y) => y.time - x.time);
      refreshRoles();
      if (changed && desk === 'motions') motionShelf.refresh();
    }

    let sampleDraft;
    function firstNode(sample) {
      sampleDraft = sample;
      const seed = { title: project.title === '未命名画布' ? '' : project.title, ...(sampleDraft || f.seed) };
      const pages = seed.pages?.length ? seed.pages : [{ line: seed.opening || '' }];
      box('添加起点', CanvasHome.manual(seed, e, DialoguePages.html({ castOptions }, { pages })));
      DialoguePages.bind(modal, { castOptions, roleBy: sceneRole });
      updateOpening();
      q('[data-seed=opening]').focus();
    }
    function updateOpening() {
      const book = modal.querySelector('.pageBook');
      if (!book) return;
      const pages = DialoguePages.read(modal, { roleBy: sceneRole }, false);
      const previous = pages.length > 1 || !!pages[0].name;
      const split = modal.querySelector('[data-seed=split]').checked;
      book.classList.toggle('plainLine', split && !previous);
      modal.querySelector('[data-choice-label]').textContent = previous
        ? '对白结束后，接一个选择节点'
        : '以选择节点开场，添加两个选项';
      modal.querySelector('[data-after-talk]').hidden = !previous;
      return pages;
    }
    function importBoard(file) {
      if (f.story) throw Error('可新建画布导入剧本，或把文档添加给创作助手。');
      if (rolesOpen() || desk !== 'canvas') space('story');
      dialog.className = '';
      Importer.open({
        actions: cast(blank()).actions,
        server: apiStatus,
        initialFile: file,
        inCanvas: true,
        leadName: asset ? keyName() : '林岚',
        apply: (raw, src, parts, actorName) => {
          if (!alive() || f.story) return false;
          const imported = copy(raw);
          if (!asset && !blocker()) useDefaultActor();
          cast(imported);
          if (actorName) imported.actor = actorName;
          completed(imported);
          undo = snapshotFlow();
          install(imported, true);
          f.source = src;
          book.source = src;
          book.sources = parts || {};
          f.pending = null;
          f.step = 3;
          if (mobile) toggle(false);
          draw();
          talk();
          save();
          message('剧本已导入画布，点击场景即可编辑。');
          return true;
        },
      });
    }
    function startStory() {
      const seed = { ...(sampleDraft || f.seed) };
      for (const el of all('[data-seed]'))
        seed[el.dataset.seed] = el.type === 'checkbox' ? el.checked : el.value;
      const pages = DialoguePages.read(modal, { roleBy: sceneRole });
      const intro = pages.length > 1 || !!pages[0]?.name;
      if (seed.split && intro) seed.opening = seed.question?.trim() || '接下来，你打算怎么办？';
      const script =
        seed.split === false
          ? CanvasHome.single(seed, asset ? keyName() : '林岚')
          : openingStory.build(seed, asset ? keyName() : '林岚', asset ? selected() : a.sampleClips());
      if (intro) {
        if (seed.split) {
          const open = script.nodes[0];
          open.name = '第一次选择';
          script.nodes.unshift({
            id: 'intro',
            kind: 'dialogue',
            name: '开场',
            chapterId: open.chapterId,
            pose: open.pose,
            ending: false,
            branches: [
              {
                id: 'continue',
                name: '自动衔接',
                example: '继续',
                keywords: '继续',
                emotion: '自然',
                actionId: '',
                to: open.id,
              },
            ],
          });
        }
        DialoguePages.assign(script.nodes[0], pages);
      }
      if (seed.chapter?.trim()) script.chapters[0].title = seed.chapter.trim();
      if (seed.name?.trim()) script.nodes[0].name = seed.name.trim();
      if (!asset && blocker()) {
        a.cast(script, { ...a.demo(), clips: a.sampleClips() });
      } else {
        if (!asset) useDefaultActor();
        cast(script);
      }
      undo = snapshotFlow();
      install(script, true);
      f.pending = null;
      f.step = 3;
      close();
      if (mobile) toggle(false);
      draw();
      talk();
      save();
    }
    const blocker = () => !!f.task || creating;
    function modelBody() {
      if (f.task || creating || fail) {
        const t = f.task,
          progress = t?.progress || 0;
        return `<div class="wblank">${fail ? icon('help', 30) : '<i class="wspinner"></i>'}<b>${fail ? '任务需要处理' : creating ? '正在提交' : t?.kind === 'rig' ? '正在绑定骨骼' : '正在生成模型'}</b><small>${fail ? e(fail) : '已提交的任务会保存在当前画布'}</small>
 ${!fail && t ? `<progress value="${progress}" max="100"></progress>${progress}%` : ''}</div>
 ${fail ? btn(t ? 'retry' : 'clearError', t ? '继续查询' : '返回', 'reset', 'wsub') : ''}`;
      }
      if (asset)
        return `<div class="wvwrap"><div class="wview"></div><span class="wtag">${fmt(asset)}</span><span class="wvstatus">正在加载…</span></div>`;
      const provider = f.provider || access();
      return `<div class="wblank">${icon('cube', 38)}<b>${provider === 'meshy' ? '生成静态模型' : provider === 'tripo' ? '生成静态网格' : '生成静态 3DGS'}</b><small>${provider === 'company' ? '通过映场的自研接口重建角色' : provider ? '当前生成带贴图的 GLB 网格' : '请从本机服务启动并接入生成接口'}</small></div>
 ${providers.length ? `<select data-provider aria-label="角色生成接口">${providers.map((k) => `<option ${provider === k ? 'selected' : ''} value="${e(k)}">${e(a.labels[k])} · ${k === 'company' ? '自研重建' : 'GLB 网格'}</option>`).join('')}</select>` : ''}
 ${photo && provider ? btn('generate', '生成静态角色', 'magic', 'wprimary') : photo ? btn('setup', '查看接入方式', 'sliders', 'wsub') : btn('photo', '上传人物照片', 'upload', 'wprimary')}
 ${btn('model', '导入已有模型', 'folder', 'wplain')}`;
    }
    const pos = (i) => f.layout[i] || { x: (i - 6) * 310, y: 400 };
    function note(i, text) {
      const pt = pos(i);
      return `<div data-node="${i}" style="left:${pt.x}px;top:${pt.y}px" class="wnode wnote"><div class="wgrip">${icon('note', 17)}便签<span class="wsp"></span>${tool('deleteNote', 'close', '移除便签', '', i)}</div><div class="wnbody"><textarea maxlength="2000" aria-label="便签内容" placeholder="记录人物设定、表演提示…">${e(text)}</textarea></div></div>`;
    }
    function paint(auto = false) {
      unified.capture(auto);
      world.style.transform = `translate(${dx}px,${dy}px) scale(${zoom})`;
      q('.wpct').textContent = Math.round(zoom * 100) + '%';
      area.style.setProperty('--gap', Math.max(12, 22 * zoom) + 'px');
      area.style.setProperty('--dots', dx + 'px ' + dy + 'px');
      unified.syncMap?.();
    }
    function changeZoom(z, x, y) {
      if (x == null || y == null) {
        const bounds = unified.zoomAnchor();
        x = bounds ? (bounds.L + bounds.R) / 2 : area.clientWidth / 2;
        y = bounds ? (bounds.T + bounds.B) / 2 : area.clientHeight / 2;
      }
      z = Math.min(1.7, Math.max(0.04, z));
      dx = x - ((x - dx) * z) / zoom;
      dy = y - ((y - dy) * z) / zoom;
      zoom = z;
      paint();
    }
    function fit() {
      if (ready()) unified.fit();
    }
    function refresh(i) {
      if (i !== 1 || !rolesOpen()) return;
      const slot = q('.roleView .wnbody');
      if (!slot) return;
      stop();
      slot.innerHTML = modelBody();
      loadView();
    }
    function draw() {
      document.body.classList.remove('plain');
      stop();
      head();
      const room = q('.castDesk');
      room.hidden = !rolesOpen();
      room.innerHTML = rolesOpen() ? castScreen() : '';
      area.hidden = rolesOpen();
      shell.classList.toggle('wblankspace', !f.story && !rolesOpen());
      if (desk !== 'canvas') return;
      if (rolesOpen()) {
        loadView();
        return;
      }
      q('.wempty').innerHTML = f.story
        ? ''
        : CanvasHome.empty(f.seed, castOptions(f.asset || 'yc_lan_tripo', false));
      world.hidden = !f.story;
      q('.wnodes').innerHTML = f.story ? f.notes.map((t, j) => note(j + 6, t)).join('') : '';
      unified.draw();
      if (f.story) unified.restore();
    }
    function go(i) {
      if (i === 4 && canPlay()) return leave('stage');
      if (i === 0 || i === 1) return space('roles');
      space('story');
      if (i === 2) visit('motions');
      if (i === 5) {
        visit('motions');
        videoGuide();
      }
    }
    function setHand(b) {
      hand = b;
      shell.classList.toggle('whand', b);
      q('[data-wf=pointer]').classList.toggle('won', !b);
      q('[data-wf=hand]').classList.toggle('won', b);
    }
    function canNavigate() {
      return (
        ready() &&
        !shell.matches('.ufocused, .sdReading, .sdIndex') &&
        !(area.clientWidth <= 600 && shell.matches('.listStory.uhas:not(.udetail)'))
      );
    }
    // Keep the world point between the fingers fixed while the pinch both pans and zooms.
    // A second touch takes ownership before an in-progress card drag can commit.
    const touches = new Map();
    let pinch = null,
      cancelPan;
    function fingers() {
      const [a, b = a] = touches.values();
      const r = area.getBoundingClientRect();
      return {
        x: (a.x + b.x) / 2 - r.left,
        y: (a.y + b.y) / 2 - r.top,
        span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      };
    }
    function resetPinch() {
      pinch = touches.size ? { ...fingers(), dx, dy, zoom } : null;
    }
    area.addEventListener(
      'pointerdown',
      (ev) => {
        if (
          ev.pointerType !== 'touch' ||
          !canNavigate() ||
          ev.target.closest('textarea,select,input,.wview,.wchapter,.wireMenu')
        )
          return;
        if (ev.isPrimary) {
          touches.clear();
          pinch = null;
        }
        touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (touches.size === 1) return;
        ev.preventDefault();
        ev.stopPropagation();
        unified.cancelDrag();
        cancelPan?.();
        for (const id of touches.keys()) area.setPointerCapture(id);
        resetPinch();
      },
      true,
    );
    area.addEventListener(
      'pointermove',
      (ev) => {
        if (!touches.has(ev.pointerId)) return;
        touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (!pinch || !canNavigate()) return;
        ev.stopPropagation();
        const mid = fingers();
        zoom = Math.min(1.7, Math.max(0.04, (pinch.zoom * mid.span) / pinch.span));
        dx = mid.x - ((pinch.x - pinch.dx) * zoom) / pinch.zoom;
        dy = mid.y - ((pinch.y - pinch.dy) * zoom) / pinch.zoom;
        paint();
      },
      true,
    );
    const lift = (ev) => {
      if (!touches.delete(ev.pointerId) || !pinch) return;
      ev.stopPropagation();
      resetPinch();
    };
    area.addEventListener('pointerup', lift, true);
    area.addEventListener('pointercancel', lift, true);
    area.addEventListener(
      'wheel',
      (ev) => {
        if (!canNavigate() || ev.target.closest('textarea,select,.wview,.wchapter')) return;
        ev.preventDefault();
        const r = area.getBoundingClientRect();
        changeZoom(zoom * Math.exp(-ev.deltaY * 0.0012), ev.clientX - r.left, ev.clientY - r.top);
      },
      { passive: false },
    );
    area.onpointerdown = (ev) => {
      const panBoard =
        (hand || ev.button === 1) && ev.target.closest('.uboard') && !ev.target.closest('.wireMenu');
      if (
        !canNavigate() ||
        !ev.isPrimary ||
        ev.button === 2 ||
        (!panBoard &&
          ev.target.closest('button,input,select,textarea,.wview,.wchapter,.chapterBar,.graphEdge,.wireMenu'))
      )
        return;
      const target = ev.target.closest('[data-node]'),
        i = target && !hand && ev.button !== 1 ? Number(target.dataset.node) : -1;
      const origin = i === -1 ? { x: dx, y: dy } : { x: target.offsetLeft, y: target.offsetTop };
      const before = f.layout[i];
      if (panBoard) ev.preventDefault();
      area.setPointerCapture(ev.pointerId);
      area.onpointermove = (e) => {
        if (e.pointerId !== ev.pointerId) return;
        const x = e.clientX - ev.clientX,
          y = e.clientY - ev.clientY;
        if (i !== -1) {
          const p = (f.layout[i] = unified.pinNote(i, { x: origin.x + x / zoom, y: origin.y + y / zoom }));
          target.style.left = p.x + 'px';
          target.style.top = p.y + 'px';
        } else {
          dx = origin.x + x;
          dy = origin.y + y;
          paint();
        }
      };
      function stopPan() {
        area.onpointermove = area.onlostpointercapture = cancelPan = null;
      }
      cancelPan = () => {
        stopPan();
        if (i !== -1) {
          f.layout[i] = before;
          target.style.left = origin.x + 'px';
          target.style.top = origin.y + 'px';
        }
      };
      area.onlostpointercapture = (event) => {
        if (event.pointerId !== ev.pointerId || event.target !== area) return;
        stopPan();
        if (i !== -1) save();
      };
    };
    area.ondblclick = (ev) => {
      if (hand || pinch) return;
      if (
        ev.target.closest(
          'button,input,select,textarea,.wnode,.ueditor,.blankChoices,.canvasLead,.chapterBar',
        ) ||
        desk !== 'canvas' ||
        rolesOpen()
      )
        return;
      if (!f.story) return firstNode();
      if (!shell.classList.contains('ufocused'))
        (
          ev.target.closest('[data-cframe]')?.querySelector('[data-unify=addScene]') ||
          q('[data-unify=addScene]')
        )?.click();
    };
    function freeNotePosition(noteIndex) {
      const local = shell.matches('.storyDesk.sdLocal') && q('.sdCurrent .ugroup');
      const noteW = local ? 284 : 248;
      const noteH = local ? 196 : 164;
      const pad = 22;
      const occupied = [
        ...all(local ? '.sdCurrent .uscene, .uboard .graphLabel' : '.uboard .uscene, .uboard .ugroup').map(
          (el) => ({
            x: el.offsetLeft - (el.matches('.graphLabel') ? el.offsetWidth / 2 : 0),
            y: el.offsetTop - (el.matches('.graphLabel') ? el.offsetHeight / 2 : 0),
            w: el.offsetWidth,
            h: el.offsetHeight,
          }),
        ),
        ...all('.wnodes .wnote')
          .filter((el) => !el.hidden && Number(el.dataset.node) !== noteIndex)
          .map((el) => ({
            x: el.offsetLeft,
            y: el.offsetTop,
            w: el.offsetWidth || noteW,
            h: el.offsetHeight || noteH,
          })),
      ];
      const overlaps = (x, y) =>
        occupied.some(
          (r) => x < r.x + r.w + pad && x + noteW + pad > r.x && y < r.y + r.h + pad && y + noteH + pad > r.y,
        );
      if (local) {
        const { L, T, R, B } = unified.zoomAnchor();
        const left = Math.ceil((L - dx) / zoom),
          right = Math.floor((R - dx) / zoom - noteW);
        const top = Math.ceil((T - dy) / zoom),
          bottom = Math.floor((B - dy) / zoom - noteH);
        // Use an empty area in view before extending the chapter.
        if ([left, top, right, bottom].every(Number.isFinite)) {
          for (let y = top; y <= bottom; y += 32) {
            for (let x = left; x <= right; x += 32) if (!overlaps(x, y)) return { x, y };
          }
        }
        const group = q('.sdCurrent .ugroup');
        const x = group.offsetLeft + group.offsetWidth + 28;
        let y = group.offsetTop;
        while (overlaps(x, y)) y += noteH + pad;
        return { x, y };
      }

      const center = {
        x: Math.round((area.clientWidth / 2 - dx) / zoom - noteW / 2),
        y: Math.round((area.clientHeight / 2 - dy) / zoom - noteH / 2),
      };
      const groups = all('.uboard .ugroup');
      const maxX = groups.length ? Math.max(...groups.map((g) => g.offsetLeft + g.offsetWidth)) : center.x;
      const minY = groups.length ? Math.min(...groups.map((g) => g.offsetTop)) : center.y;
      const minX = groups.length ? Math.min(...groups.map((g) => g.offsetLeft)) : center.x;
      const candidates = [
        center,
        { x: maxX + 36, y: minY },
        { x: minX, y: minY - noteH - 36 },
        { x: maxX + 36, y: minY + noteH + 28 },
        { x: minX - noteW - 36, y: minY },
      ];
      for (let ring = 1; ring <= 4; ring++) {
        candidates.push(
          { x: maxX + 36, y: minY + ring * (noteH + 28) },
          { x: minX + ring * (noteW + 28), y: minY - noteH - 36 },
        );
      }
      return candidates.find((pt) => !overlaps(pt.x, pt.y)) || { x: maxX + 36, y: minY };
    }
    function addNote(ev) {
      if (!unified.discard()) return;
      if (f.notes.length >= 100) return message('每份剧本最多保存 100 张便签。');
      const i = f.notes.push('') + 5;
      if (ev && i > 5) {
        const r = area.getBoundingClientRect();
        f.layout[i] = { x: (ev.clientX - r.left - dx) / zoom, y: (ev.clientY - r.top - dy) / zoom };
      } else {
        f.layout[i] = freeNotePosition(i);
      }
      f.layout[i] = unified.pinNote(i, f.layout[i]);
      draw();
      const el = q('.wnote[data-node="' + i + '"]');
      const listNote = q('.sdReader:not([hidden]) [data-sd-note="' + i + '"]');
      if (listNote) {
        listNote.closest('details').open = true;
        listNote.scrollIntoView({ block: 'center' });
        listNote.focus({ preventScroll: true });
      } else {
        unified.showNote(el);
        el?.querySelector('textarea')?.focus({ preventScroll: true });
      }
      save();
    }

    function box(title, html) {
      modal.innerHTML = `<div class="wboxhead"><b>${e(title)}</b><span class="wsp"></span>${tool('close', 'close', '关闭')}</div><div class="wboxbody">${html}</div>`;
      if (!modal.open) modal.showModal();
    }
    const close = () => {
      closeMotion();
      if (modal.open) modal.close();
    };
    modal.onclose = () => {
      if (!modal.open) {
        closeMotion();
        sampleDraft = null;
        const manual = q('[data-wf=manual] strong');
        if (manual) manual.textContent = f.seed?.opening ? '继续写节点' : '手动添加节点';
      }
      if (q('[data-secret]')) q('[data-secret]').value = '';
      controller?.abort();
      controller = null;
    };
    function putPhoto(blob) {
      if (photo.startsWith('blob:')) URL.revokeObjectURL(photo);
      photo = blob ? URL.createObjectURL(blob) : f.photo === 'sample' ? WorkflowArt.body : '';
    }
    async function uploadPicture(file) {
      if (blocker()) throw Error('已有建模任务，请等待完成或新建画布。');
      if (!['image/jpeg', 'image/png'].includes(file.type) || !file.size || file.size > 5 * 1024 ** 2)
        throw Error('请上传 5 MB 以内的 JPG 或 PNG 照片。');
      const img = await createImageBitmap(file).catch(() => null);
      if (!img || Math.min(img.width, img.height) < 32) {
        img?.close();
        throw Error('图片无法读取，或宽高不足 32 像素。');
      }
      img.close();
      const id = 'wf-photo-' + uid();
      await a.storage('files', 'put', id, file);
      if (!alive()) return;
      close();
      putPhoto(file);
      f.photo = id;
      f.name = file.name.replace(/\.[^.]+$/, '').slice(0, 24) || '主角';
      fail = '';
      asset = actorInfo = null;
      f.asset = '';
      undo = null;
      f.step = 1;
      f.space = 'roles';
      draw();
      save();
      talk();
    }
    async function blobForTask(path) {
      const r = await fetch(path, {
        mode: 'same-origin',
        redirect: 'error',
        headers: { 'X-Ying-Client': 'studio' },
        signal: AbortSignal.timeout(120000),
      });
      if (!r.ok) throw Error('模型未能下载，请稍后再试。');
      return r.blob();
    }
    async function localModel(blob, meta) {
      if (!blob.size || blob.size > 64 * 1024 ** 2) throw Error('请选择 64 MB 以内的模型。');
      const format = meta.format || blob.name.split('.').pop().toLowerCase();
      if (!['glb', 'ply', 'splat', '3dgs'].includes(format)) throw Error('请选择 GLB、PLY 或 SPLAT 文件。');
      YingViewer.inspect(await blob.arrayBuffer(), format);
      const item = {
        key: a.makeKey(),
        time: Date.now(),
        name: blob.name?.replace(/\.[^.]+$/, '').slice(0, 70) || '林岚',
        provider: 'local',
        ...meta,
        format,
        status: 'ready',
        clips: [],
      };
      await a.save(item, blob);
      library.unshift(item);
      return item;
    }
    function adopt(item, i = 1, keep = false, stay = false) {
      if (!alive()) return;
      if (blocker()) throw Error('当前角色仍在生成，请稍后更换。');
      close();
      undo = null;
      asset = item;
      f.asset = item.key;
      actorInfo = null;
      fail = '';
      if (!keep) {
        f.name = item.name;
        f.photo = item.photo || (item.sample || item.builtin ? 'sample' : '');
        putPhoto(null);
        if (f.photo && f.photo !== 'sample')
          a.storage('files', 'get', f.photo)
            .then((blob) => {
              if (alive() && item === asset) {
                putPhoto(blob);
                refresh(0);
              }
            })
            .catch(log);
      }
      if (!stay) f.space = 'roles';
      f.step = rolesOpen() ? 1 : 3;
      if (item.sample) item.clips = a.sampleClips();
      f.selected = [
        ...new Set(
          f.selected.filter(
            (id) =>
              a.sampleClips().some((c) => c.id === id) ||
              id.startsWith('capture_') ||
              asset.clips?.some((c) => c.id === id),
          ),
        ),
      ];
      if (!f.selected.length && (item.sample || item.kind === 'rig'))
        f.selected = a.sampleClips().map((c) => c.id);
      draw();
      save();
      talk();
    }
    async function diskSample(which) {
      const prev = library.find((a) => a.builtin === which);
      if (prev) return adopt(prev, which === 'rig' ? 2 : 1);
      const file = await blobForTask('/samples/lan-' + which + '.glb');
      const item = await localModel(file, {
        format: 'glb',
        provider: 'meshy',
        builtin: which,
        kind: which === 'rig' ? 'rig' : 'model',
        name: '林岚',
      });
      adopt(item, which === 'rig' ? 2 : 1);
    }
    async function loadView() {
      const host = q('.wview'),
        item = asset;
      if (!host || !item || !rolesOpen() || desk !== 'canvas') return;
      const n = ++mounted,
        run = (viewer = YingViewer.mount(host, { stage: false }));
      const valid = () => alive() && n === mounted && item === asset;
      try {
        const bytes = await a.bytesFor(item);
        if (!valid()) return;
        const data = await run.load(bytes, item.format, catalog);
        if (!valid()) return;
        loaded = true;
        actorInfo = data;
        item.compatible = data.compatible;
        item.clips = a.asClips(item, data, catalog).filter((c) => !c.id.startsWith('capture_'));
        run.fit('body');
        q('.wvstatus').textContent = data.bones
          ? data.bones + ' 根骨骼'
          : fmt(item) === '3DGS'
            ? '静态 3DGS'
            : '静态网格';
        if (!item.sample) a.save(item);
        if (!f.selected.length && item.clips.length && f.autoPicked !== item.key) {
          f.autoPicked = item.key;
          f.selected = item.clips
            .filter((c) => c.name !== 'idle')
            .map((c) => c.id)
            .slice(0, 5);
          save();
        }
        if (!data.compatible && f.selected.length && item.format === 'glb') {
          const supported = new Set(item.clips.map((c) => c.id));
          f.selected = f.selected.filter((id) => supported.has(id));
          if (!f.story) f.custom = [];
          save();
        }
        talk();
        refresh(2);
        head();
        refreshRoles();
      } catch (err) {
        if (valid()) {
          q('.wvstatus').textContent = '加载失败';
          log(err);
        }
      }
    }

    function clipBy(id) {
      return (
        project.actions.find((c) => c.id === id) ||
        catalog.find((c) => c.id === id) ||
        a.sampleClips().find((c) => c.id === id)
      );
    }
    let motionViewer = null,
      motionTracks = [],
      motionSeq = 0;
    function closeMotion() {
      motionSeq++;
      motionViewer?.dispose();
      motionViewer = null;
      motionTracks = [];
      playing = '';
    }
    async function openMotion() {
      const field = q('[data-ucaction]');
      if (!field) {
        message('点开有玩家选项的情节，再为角色安排动作。');
        return;
      }
      const key = q('[data-scene-role]').value;
      const item = sceneRole(key);
      const clips = allowedClips(key).filter((c) => Array.from(field.options).some((o) => o.value === c.id));
      const rows = clips
        .map(
          (c) => `<div class="motionRow">
        ${btn('preview', `<span class="wtriangle">${icon('play', 14)}</span><span>${e(c.label)}<small>${(c.ms / 1000).toFixed(1)} 秒</small></span>`, '', 'motionPreview', c.id, 'disabled')}
        ${btn('setMove', field.value === c.id ? '已选用' : '选用', '', field.value === c.id ? 'using' : '', c.id)}</div>`,
        )
        .join('');
      closeMotion();
      const seq = motionSeq;
      box(
        '本场动作 · ' + (key ? roleTitle(item || { name: '未找到角色' }) : project.actor),
        `<div class="motionRoom"><div class="motionScreen"><div class="motionViewport"></div><span class="wvstatus">${item ? '正在加载角色…' : '请先调入本机角色'}</span></div>
        <section><p>预览表演，选用后会绑定到当前选项。</p><div class="motionRows">${rows || '<p>暂无兼容动作。请调入已绑骨的角色。</p>'}</div>
        ${btn('video', '从视频提取动作', 'film', 'importRole')}</section></div>`,
      );
      if (!item) return;
      try {
        const bytes = await a.bytesFor(item);
        if (!alive() || seq !== motionSeq || !modal.open) return;
        motionViewer = YingViewer.mount(q('.motionViewport'), { stage: false });
        const data = await motionViewer.load(bytes, item.format, catalog);
        if (!alive() || seq !== motionSeq || !modal.open) return;
        motionTracks = a.asClips(item, data, catalog);
        q('.motionScreen .wvstatus').textContent = data.bones ? data.bones + ' 根骨骼' : fmt(item);
        for (const b of all('.motionRow [data-wf=preview]'))
          b.disabled = !motionTracks.some((c) => c.id === b.dataset.value);
      } catch (err) {
        if (seq === motionSeq && q('.motionScreen .wvstatus'))
          q('.motionScreen .wvstatus').textContent = err.message;
      }
    }
    async function preview(id) {
      const track = motionTracks.find((c) => c.id === id),
        v = motionViewer;
      if (!v || !track || playing) return;
      const btn = all('.motionRow [data-wf=preview]').find((b) => b.dataset.value === id);
      playing = id;
      btn.querySelector('.wtriangle').innerHTML = icon('dots', 14);
      btn.classList.add('playing');
      try {
        v.fit(track.name.includes('wave') ? 'body' : 'portrait');
        await v.play(track.name);
      } finally {
        if (v === motionViewer) {
          playing = '';
          btn.querySelector('.wtriangle').innerHTML = icon('play', 14);
          btn.classList.remove('playing');
        }
      }
    }

    let capture;
    async function video(file) {
      controller?.abort();
      const ctrl = (controller = new AbortController());
      box(
        '提取视频动作',
        '<p>正在本机识别头部姿态，原视频不会上传。</p><progress max="1" value="0"></progress>' +
          btn('close', '取消', '', 'wsub'),
      );
      const progress = q('progress[max="1"]');
      try {
        const track = await MotionAssets.fromVideo(file, {
          signal: ctrl.signal,
          onProgress: (v) => (progress.value = v),
        });
        if (!alive() || ctrl.signal.aborted) return;
        capture = track;
        box(
          '保存到动作库',
          `<p>头部轨迹 · ${(track.ms / 1000).toFixed(1)} 秒 · 脸部检出率 ${Math.round(100 * track.coverage)}%</p>
 <label>动作名称<input data-caption aria-label="动作名称" maxlength="60" value="${e(file.name.replace(/\.[^.]+$/, '').slice(0, 60))}"></label>
 <label>视频来源<select data-origin aria-label="视频来源"><option value="creator">创作者录制动作</option><option value="player">玩家共创动作视频</option></select></label>
 <p>本机已提取轻量头部轨迹供即时预览；配置 3DGS 动作训练服务后，创作者与玩家视频可进一步训练为 3DGS 资产全身动作。</p>${btn('keep', '保存动作', 'check', 'wprimary')}`,
        );
      } catch (err) {
        if (ctrl.signal.aborted || !alive()) return;
        box('无法提取动作', '<p>' + e(err.message) + '</p>' + btn('video', '重新选择视频', 'film', 'wsub'));
      }
    }
    async function keep() {
      const label = q('[data-caption]').value.trim() || '自定义动作';
      const origin = q('[data-origin]')?.value === 'player' ? 'player' : 'creator';
      const t = { ...capture, label, origin };
      const latest = (await a.storage('files', 'get', 'wf-catalog')) || [];
      await updateCatalog([t, ...latest.filter((c) => c.id !== t.id)]);
      if (!alive()) return;
      if (desk === 'motions') {
        close();
        motionShelf.refresh(t.id);
        message('已保存到动作库，可在其他作品中复用。');
        return;
      }
      if (!f.selected.includes(t.id)) f.selected.push(t.id);
      saveTracks(project);
      unified.refreshMotion();
      save();
      if (q('[data-ucaction]')) await openMotion();
      else close();
      message('已存入动作库，可在兼容角色的情节中选用。');
    }
    function authorize(rig) {
      const k = rig ? 'meshy' : f.provider || access();
      box(
        rig ? '确认自动绑骨' : '确认生成静态角色',
        `<div class="witem">${photo ? `<img src="${photo}" alt="">` : icon('cube', 25)}<span><b>${e(keyName())}</b><small>${e(a.labels[k])} · ${rig ? '生成带骨骼的 GLB' : '照片重建'}</small></span></div>
 <p>${rig ? '单独提交一次绑骨任务，会消耗 Meshy 积分。原始静态模型会保留在本机资产库。' : k === 'company' ? '确认你有权使用此照片。将通过映场的自研服务重建角色。' : '请确认你有权使用此照片。照片将发送至 ' + e(a.labels[k]) + '，按服务商规则扣费，返回 GLB 网格模型。'}</p>
 ${btn(rig ? 'confirmRig' : 'confirmGenerate', rig ? '确认绑骨' : '确认生成', 'check', 'wprimary')}`,
      );
    }
    async function submit(rig) {
      if (blocker()) return;
      close();
      creating = true;
      fail = '';
      f.step = 1;
      draw();
      try {
        const file =
          !rig &&
          (f.photo === 'sample'
            ? await (await fetch(WorkflowArt.body)).blob()
            : await a.storage('files', 'get', f.photo));
        const t = await request(
          rig ? baseURL + '/' + encodeURIComponent(asset.jobId || asset.task) + '/rig' : baseURL,
          rig ? {} : { image: await a.toData(file), name: keyName(), provider: f.provider || access() },
        );
        f.task = t;
        creating = false;
        if (!alive()) {
          const saved = await Vault.load(doc.key);
          if (saved?.flow) {
            saved.flow.task = t;
            await Vault.save(saved);
          }
          return;
        }
        save();
        refresh(1);
        await poll();
      } catch (err) {
        creating = false;
        if (alive()) {
          fail = err.message;
          refresh(1);
        }
      }
    }
    async function poll() {
      if (!alive() || !f.task || refreshing) return;
      refreshing = true;
      clearTimeout(timer);
      try {
        const t = await Vault.api(baseURL + '/' + f.task.id);
        if (!alive()) return;
        f.task = t;
        if (t.status === 'failed') {
          f.task = null;
          fail = t.error || '任务失败，请稍后重试。';
          refresh(1);
          save();
          return;
        }
        if (t.status === 'succeeded') {
          const blob = await blobForTask(baseURL + '/' + t.id + '/file');
          const item = await localModel(blob, {
            provider: t.provider,
            format: t.format,
            jobId: t.id,
            name: t.name,
            kind: t.kind || 'model',
            driverId: t.driverId,
            photo: f.photo,
          });
          if (!alive()) return;
          f.task = null;
          adopt(item, 1, true, true);
          return;
        }
        refresh(1);
        save();
        timer = setTimeout(poll, Math.max(2, t.retryAfter || 3) * 1000);
      } catch (err) {
        if (alive()) {
          fail = err.message;
          refresh(1);
        }
      } finally {
        refreshing = false;
      }
    }
    async function request(path, body) {
      const r = await fetch(path, {
        method: 'POST',
        redirect: 'error',
        mode: 'same-origin',
        headers: { 'X-Ying-Client': 'studio', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(130000),
      });
      const json = await r.json();
      if (!r.ok) throw Error(json.error || '请求失败，请稍后再试。');
      return json;
    }

    const shortcuts = () =>
      f.story
        ? ['加一条寻找证人的支线', '给第一个选项绑定点头', '把第一个结局改成两人重逢', '下一步做什么？']
        : ['写一个三章悬疑故事', '写火星失联的两条支线', '写《雨夜来电》，玩家可以选接听或挂断'];
    const suggest = () =>
      shortcuts()
        .map((s, i) => btn('hint', e(s), ['script', 'tree', 'film', 'magic'][i], 'whint', s))
        .join('');
    function previewOutcomes(p) {
      const nodes = new Map(p.nodes.map((n) => [n.id, n]));
      return p.nodes[0].branches
        .slice(0, 6)
        .map((b) => {
          const next = nodes.get(b.to);
          const clip =
            p.actions.find((c) => c.id === b.actionId) || a.sampleClips().find((c) => c.id === b.actionId);
          return `<div class="pitch"><b>${e(b.example)} → ${e(next?.name)}</b>${clip ? `<small>说完后 · ${e(clip.label)}</small>` : ''}${next?.ending ? `<div>${e(next.line)}</div>` : ''}</div>`;
        })
        .join('');
    }
    function authoringNode() {
      if (f.board?.deskMode && shell.classList.contains('storyDesk')) {
        return project.nodes.find((n) => n.id === f.board.selectedNode);
      }
      return project.nodes[active];
    }
    function contextText() {
      const current = authoringNode();
      const chapter =
        f.board?.deskMode &&
        shell.classList.contains('storyDesk') &&
        project.chapters?.find((c) => c.id === (current?.chapterId || f.board.selectedChapter));
      return (chapter ? chapter.title : project.title) + ' · ' + (current?.name || '空章节');
    }
    function refreshContext() {
      const label = q('#wfile .wcontext span');
      if (label && f.story) {
        const text = contextText();
        if (label.textContent !== text) label.textContent = text;
        label.title = text;
      }
    }
    function talk() {
      if (f.story && shell.classList.contains('composingStory')) {
        shell.classList.remove('composingStory');
        textBox.placeholder = '输入故事构想，或描述想修改的情节…';
      }
      const pane = q('.wtalk');
      const proposal = f.pending,
        p = proposal?.project;
      const isPlan = proposal?.intents.filter((i) => i.type === 'step').length > 1;
      const aid = (i) =>
        i.type === 'step'
          ? (isPlan ? '' : '前往') + (steps[ids.indexOf(i.step)] || '视频提取')
          : i.type === 'selectAction'
            ? '选用' + (clipBy(i.id)?.label || i.id)
            : '定位到' + ((p || project).nodes.find((n) => n.id === i.id)?.name || '剧情节点');
      const prompt =
        f.story && !rolesOpen()
          ? '一起编排故事'
          : f.step === 3
            ? '创作从一句话开始'
            : f.step === 2
              ? '给角色设计动作'
              : '一起构思故事';
      const context = f.story
        ? `<div class="wcontext">${icon('script', 14)}<span title="${e(contextText())}">${e(contextText())}</span></div>`
        : asset
          ? `<div class="wcontext">${icon('user', 14)} ${e(keyName())} · ${selected().length} 个动作</div>`
          : '';
      pane.innerHTML =
        (f.history.length
          ? f.history
              .map(
                (m) =>
                  `<div class="wmsg ${m.role === 'user' ? 'wmine' : ''}">${m.role === 'assistant' ? '<b>' + icon('magic', 15) + '创作助手</b>' : ''}<div>${e(m.content)}</div></div>`,
              )
              .join('')
          : `<div class="whello">${orbit}<h2>${prompt}</h2><p>${f.story ? '我可以根据当前剧本补充分支、修改结局，也能给选项绑定角色动作。' : '描述主角和困境，我会把想法整理成可编辑的剧情图。'}</p><div>${suggest()}</div></div>`) +
        (asking ? '<div class="wmsg">正在编排…</div>' : '') +
        (proposal
          ? `<div class="wproposal"><b>${p ? '《' + e(p.title) + '》' : '工作流提案'}</b>${p ? `<small>${desc(p)}</small><p>${e(p.nodes[0].line.slice(0, 110))}</p>${previewOutcomes(p)}${btn('review', '查看提案详情', 'script', 'wplain')}` : ''}
 ${proposal.intents.map((i) => `<small>${icon('arrow', 14)} ${e(aid(i))}</small>`).join('')}
 ${proposal.warnings.map((w) => `<small>${e(w)}</small>`).join('')}<div class="wrow">${btn('dismiss', '忽略', '', 'wsub')}${btn('apply', p || isPlan ? '应用到画布' : '执行步骤', 'check', 'wprimary')}</div></div>`
          : '') +
        (warn ? `<p class="werror">${e(warn)}</p>` : '');
      q('#wfile').innerHTML =
        context +
        (attachment
          ? `<div class="wrow wattach">${icon('clip')}<b>原稿 · ${attachment.length} 字</b>${tool('remove', 'close', '移除原稿')}</div>`
          : '');
      q('.wsend').disabled = asking || !textBox.value.trim();
      if (f.history.length) pane.scrollTop = pane.scrollHeight;
    }
    function cast(p) {
      if (f.story || !asset) return p;
      const picked = selected();
      if (
        asset.compatible === false &&
        asset.format === 'glb' &&
        p.nodes.some((n) =>
          n.branches.some((b) =>
            a.sampleClips().some((c) => c.id === b.actionId && !picked.some((t) => t.id === c.id)),
          ),
        )
      )
        throw Error('剧本已绑定骨骼动作，请先绑骨或选用兼容角色。');
      const managed = new Set([...(f.managed || []), ...actions().map((c) => c.id)]);
      const required = new Set(
        p.nodes.flatMap((n) => [...n.branches.map((b) => b.actionId), ...(n.gestures || [])]),
      );
      p.actions = p.actions.filter(
        (x) => !managed.has(x.id) || required.has(x.id) || picked.some((c) => c.id === x.id),
      );
      a.cast(p, { ...asset, name: keyName(), clips: picked });
      return p;
    }
    function install(p, write = false) {
      completed(p);
      if (write) {
        unified.reset();
        // Default the new opening to ordinary gestures. Saved scenes keep the author's permissions.
        const first = p.nodes[0];
        const moves = p.actions
          .filter((a) => first && a.use === 'gesture' && a.from === first.pose && a.to === first.pose)
          .map((a) => a.id);
        f.direction =
          !first || first.ending || first.kind === 'dialogue' || !moves.length
            ? []
            : [{ id: first.id, key: '', driver: '', name: '', moves }];
        book.positions = {};
        book.stills = {};
        book.source = attachment || f.source || '';
        book.sources = {};
        book.art = p.nodes.some((n) => n.id === 'call') && p.title.includes('第七秒');
      }
      project = book.project = p;
      f.story = true;
      f.space = 'story';
      delete f.seed;
      active = 0;
      draft = null;
      view = null;
      undoList = [];
      redoList = [];
      chapterScope = p.nodes[0]?.chapterId || '';
      foldedChapters.clear();
      reset();
      f.managed = selected().map((c) => c.id);
      saveTracks(project);
    }
    function useDefaultActor() {
      asset = a.demo();
      asset.clips = a.sampleClips();
      f.photo = 'sample';
      putPhoto(null);
      f.asset = asset.key;
      f.name = asset.name;
      f.selected = asset.clips.map((c) => c.id);
    }
    function template(withActor) {
      if (blocker()) throw Error('请等待角色生成完成。');
      if (withActor) useDefaultActor();
      const p = cast(copy(samples[3]));
      if (asset) a.applyCues(p, { ...asset, clips: selected() });
      if (p.actor !== '林岚')
        for (const n of p.nodes)
          for (const k of ['line', 'goal', 'facts']) if (n[k]) n[k] = n[k].replaceAll('林岚', p.actor);
      install(p, true);
      book.art = true;
      f.pending = null;
      f.step = 3;
      undo = null;
      close();
      draw();
      talk();
      save();
    }
    async function send() {
      const input = textBox.value.trim();
      if (!input || asking) return;
      shell.classList.remove('composingStory');
      textBox.placeholder = '输入故事构想，或描述想修改的情节…';
      const baseVersion = JSON.stringify(project);
      const base = canPlay() ? cast(copy(project)) : null;
      const ctx = {
        message: input,
        history: f.history.slice(-12),
        source: attachment || f.source || '',
        actor: base?.actor || (asset ? keyName() : f.name),
        actorId: base?.actorId || (asset ? a.activeKey(asset) : ''),
        actions: (base || cast(blank())).actions,
        project: base,
        nodeId: base ? authoringNode()?.id || '' : '',
      };
      textBox.value = '';
      f.history = [...f.history.slice(-36), { role: 'user', content: input }];
      asking = true;
      warn = '';
      f.pending = null;
      talk();
      save();
      try {
        const result =
          (agentMode === 'local' &&
            !attachment &&
            openingStory.local(ctx, asset ? selected() : a.sampleClips())) ||
          (agentMode === 'direct'
            ? await directChat(ctx)
            : agentMode === 'model'
              ? await request('/api/workflow/chat', ctx)
              : WorkflowAgent.local(ctx));
        if (!alive()) return;
        f.history.push({ role: 'assistant', content: result.reply.slice(0, 4000) });
        if (result.project || result.intents.length) f.pending = { ...result, base: baseVersion };
        if (attachment) f.source = attachment;
        attachment = '';
      } catch (err) {
        if (alive()) {
          warn = err.message;
          textBox.value = input;
        }
      } finally {
        if (alive()) {
          asking = false;
          save();
          talk();
        }
      }
    }
    function review() {
      const p = f.pending.project;
      box(
        '剧本提案 · ' + p.title,
        `<p>${e(p.setup)}</p>${p.nodes.map((n, i) => `<div class="wscene"><b>${i + 1}　${e(n.name)}</b><p>${e(n.line)}</p>${n.branches.map((b) => `<small>${e(b.name)} → ${e(p.nodes.find((n) => n.id === b.to)?.name)} ${e(p.actions.find((c) => c.id === b.actionId)?.label)}</small>`).join('')}</div>`).join('')}${btn('apply', '应用到画布', 'check', 'wprimary')}`,
      );
    }

    function apply() {
      const prop = f.pending;
      if (!prop) return;
      if (prop.base !== JSON.stringify(project)) throw Error('剧本已经改变，请重新发送要求以更新提案。');
      const before = snapshotFlow();
      const tasks = [
        ...new Set(
          prop.intents
            .filter((i) => i.type === 'step')
            .map((i) => ids.indexOf(i.step))
            .filter((i) => i >= 0),
        ),
      ];
      const plan = tasks.length > 1;
      const next = ids[tasks[0]];
      const target = prop.intents.find((i) => i.type === 'focusNode')?.id;
      if (prop.project) {
        if (prop.quick && !asset && !blocker()) useDefaultActor();
        install(cast(copy(prop.project)), !f.story || project.nodes[0]?.id !== prop.project.nodes[0]?.id);
        active = Math.max(
          0,
          project.nodes.findIndex((n) => n.id === target),
        );
      } else if (target)
        active = Math.max(
          0,
          project.nodes.findIndex((n) => n.id === target),
        );
      undo = before;
      f.pending = null;
      close();

      if (mobile) toggle(false);
      if (prop.project) {
        f.space = 'story';
        f.step = 3;
        draw();
        if (target) unified.focusStory(active);
      } else if (plan) {
        f.order = tasks;
        space(tasks[0] === 0 || tasks[0] === 1 ? 'roles' : 'story');
        message('已保存制作顺序，可以在角色和剧本之间自由切换。');
      } else if (next === 'motion' && f.story && f.board?.edit) {
        space('story');
        openMotion();
      } else if (next) go(ids.indexOf(next));
      else if (target) unified.focusStory(active);
      talk();
      save();
    }
    function reverse() {
      if (!undo || !unified.discard()) return;
      const prev = undo;
      undo = null;
      if (prev.removedNote) {
        const { index, text, pt } = prev.removedNote;
        f.notes.splice(index - 6, 0, text);
        for (let i = f.notes.length + 5; i > index; i--) {
          if (f.layout[i - 1]) f.layout[i] = f.layout[i - 1];
          else delete f.layout[i];
        }
        if (pt) f.layout[index] = pt;
        else delete f.layout[index];
        draw();
        save();
        message('已恢复便签');
        return;
      }
      project = book.project = prev.project;
      Object.assign(book, {
        positions: prev.positions,
        art: prev.art,
        stills: prev.stills,
        source: prev.source,
        sources: prev.sources,
      });
      f.story = prev.story;
      if (prev.board) f.board = prev.board;
      else delete f.board;
      f.step = prev.step;
      f.direction = prev.direction || [];
      f.order = prev.order;
      f.managed = prev.managed;
      f.selected = prev.selected;
      saveTracks(project);
      active = 0;
      reset();
      draw();
      save();
      talk();
      message('已撤销上次修改');
    }
    function leave(dest, i = 0, inspect = false) {
      if (!f.story) return go(3);

      const p = completed(cast(copy(project)));
      project = book.project = p;
      f.managed = selected().map((c) => c.id);
      save();
      switchPage(dest, Math.max(0, i), inspect);
    }
    function videoGuide() {
      closeMotion();
      box(
        '从视频提取动作',
        '<p>选择一段 0.5 到 12 秒的单人正面视频，最大 64 MB。保持面部清晰，镜头稳定。</p><p>此版本会在当前设备提取点头、摇头与转头轨迹。全身表演可从动作库选择。</p>' +
          btn('pickVideo', '选择视频', 'upload', 'wprimary'),
      );
    }

    async function directChat(input) {
      const cfg = directSettings.get(doc);
      if (!cfg) throw Error('请先设置本次会话的对话接口。');
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.key) headers.Authorization = 'Bearer ' + cfg.key;
      const body = WorkflowAgent.requestBody(input, cfg.model);
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: AbortSignal.timeout(120000),
      }).catch(() => {
        throw Error('无法连接模型。请检查地址、跨域权限与服务状态。');
      });
      if (!res.ok) throw Error('模型请求失败（' + res.status + '），请检查授权和模型名称。');
      const output = await res.text();
      if (output.length > 8000000 || (cfg.key && output.includes(cfg.key)))
        throw Error('回复过长或包含敏感内容，已丢弃。');
      try {
        return WorkflowAgent.decode(JSON.parse(output), input);
      } catch {
        throw Error('模型提案未通过校验，当前剧本没有更改。请重试。');
      }
    }
    function directForm() {
      const cfg = directSettings.get(doc);
      box(
        '自定义对话模型',
        `<p>使用兼容 chat/completions 的接口。对话、原稿、当前剧本与动作清单会发送到下方地址。仅在本页当前项目有效，刷新后清除。</p>
       <label>完整接口地址<input data-url type="url" autocomplete="off" maxlength="2048" value="${e(cfg?.url)}" placeholder="https://…/v1/chat/completions"></label>
       <label>模型名称<input data-model maxlength="300" autocomplete="off" value="${e(cfg?.model)}"></label>
       <label>对话密钥（可选）<input data-secret type="password" autocomplete="new-password" maxlength="4096" placeholder="仅用于本次连接"></label>
       ${btn('setDirect', '启用此接口', 'check', 'wprimary')}`,
      );
    }
    function mode() {
      box(
        '创作助手设置',
        `<p>选择剧本编排方式。照片与原始视频不会随对话发送。</p>${btn('localMode', '本地编排 · 情景模板与编辑指令', 'script', 'wsub')}
 ${modelAvailable ? btn('modelMode', '对话模型 · ' + e(apiStatus.model), 'magic', 'wsub') : '<p>对话模型未接入。请在映场服务配置 YING_LLM_URL、YING_LLM_MODEL 和可选的 YING_LLM_KEY，再重启服务。</p>'}
 <p>开启对话模型后，当前剧本、原稿、动作列表和最近对话将发送至配置的模型服务。</p>${btn('direct', '自定义对话接口', 'sliders', 'wsub')}`,
      );
    }
    async function click(cmd, v) {
      const pickFile = (type) => {
        const el = q('#w' + type);
        el.value = '';
        el.click();
      };
      const write = () => {
        toggle(true);
        talk();
        textBox.focus();
      };
      switch (cmd) {
        case 'galgameSwitch':
          close();
          create('story', 'galgame');
          return;
        case 'galgameExample':
          if (!f.story) create('story', 'galgame');
          return;
        case 'guardianSwitch':
          close();
          create('story', 'guardian');
          return;
        case 'guardianExample':
          if (!f.story) create('story', 'guardian');
          return;
        case 'mistExample':
          if (!f.story) create('story', 'mist');
          return;
        case 'routeExample': {
          if (f.story) return;
          if (!asset && !blocker()) useDefaultActor();
          const script = cast(CanvasHome.routeExample());
          undo = snapshotFlow();
          install(script, true);
          f.board = {
            open: script.chapters.map((c) => c.id),
            refsOff: true,
            storyboard: 1,
            fit: true,
            compact: true,
          };
          f.pending = null;
          f.step = 3;
          close();
          draw();
          toggle(false);
          talk();
          save();
          return;
        }
        case 'rain':
          return firstNode({ ...copy(openingStory.rain), split: true });
        case 'manual':
        case 'outline':
          return firstNode();
        case 'importBoard':
          return importBoard();
        case 'ideaSample': {
          const idea = q('[data-idea]');
          idea.value = f.idea = CanvasHome.prompt(+v, f.story);
          idea.focus();
          save();
          return;
        }
        case 'useIdea': {
          const input = q('[data-idea]');
          if (!input.value.trim()) {
            input.focus();
            return message('先写一句故事想法，或选择下方的灵感片段。');
          }
          const idea = input.value.trim();
          if (f.story && !rolesOpen() && q('[data-ucaction]')) unified.saveEdit();
          visit('canvas');
          if (rolesOpen()) space('story');
          textBox.value = idea;
          write();
          return send();
        }
        case 'generateScript':
          write();
          shell.classList.add('composingStory');
          textBox.placeholder = '想写怎样的故事？例如，写一部火星失联的三章互动剧本…';
          return;
        case 'emptyChapter': {
          if (f.story) return;
          const p = cast(blank());
          p.nodes = [];
          p.flowDraft = true;
          p.chapters = [{ id: uid(), title: '第 1 章', goal: '' }];
          p.variables = [{ id: 'trust', name: '信任', initial: 3 }];
          undo = snapshotFlow();
          install(p, true);
          f.step = 3;
          draw();
          talk();
          save();
          break;
        }
        case 'startStory':
          return startStory();
        case 'audience': {
          if (!canPlay()) return;
          const ai = liveModel?.bookKey === doc.key ? liveModel.type : '';
          sessionStorage.setItem('play:' + doc.key, ai);
          project = book.project = completed(cast(copy(project)));
          const url = new URL(location.href);
          url.search = new URLSearchParams({ view: 'play', project: doc.key });
          if (ai) url.searchParams.set('ai', ai);
          const showFallback = () =>
            box(
              '打开玩家视角',
              `<p>当前窗口拦截了弹出新标签页，请点击下方按钮进入玩家视角：</p>
               <div class="wrow"><a class="wprimary" href="${e(url.href)}" target="_blank" rel="noopener noreferrer" data-wf="close">在新标签页打开玩家视角 ↗</a>${btn('audienceHere', '在当前页预览', 'play', 'wsub')}</div>`,
            );
          const win = window.open('about:blank', '_blank');
          if (!win || win.closed) {
            await Vault.save(book);
            showFallback();
            return;
          }
          if (ai !== 'direct') win.opener = null;
          try {
            await Vault.save(book);
            if (win.closed) {
              showFallback();
              return;
            }
            if (ai === 'direct') connectPlayer(win, liveModel);
            win.location.replace(url.href);
            message('已在新标签页打开玩家试玩');
          } catch (err) {
            try {
              win.close();
            } catch {}
            showFallback();
            return;
          }
          return;
        }
        case 'audienceHere': {
          if (!canPlay()) return;
          const ai = liveModel?.bookKey === doc.key ? liveModel.type : '';
          if (ai === 'direct')
            message('当前页直接跳转不支持自定义演出模型密钥，将使用本地规则或已配置服务。');
          const url = new URL(location.href);
          url.search = new URLSearchParams({ view: 'play', project: doc.key });
          if (ai && ai !== 'direct') url.searchParams.set('ai', ai);
          location.assign(url.href);
          return;
        }
        case 'new':
        case 'templateNew':
          if (creating) throw Error('正在提交任务，请稍等。');
          close();
          create();
          return;
        case 'project':
          return box(
            '画布与项目',
            `<div class="wrow"><input aria-label="画布名称" data-rename maxlength="100" value="${e(project.title)}">${btn('rename', '重命名', '', 'wsub')}</div>${btn('new', '新建画布', 'plus', 'wsub')}<button data-cmd="library" class="wsub">${icon('folder')}我的项目</button><button data-cmd="versions" class="wsub">${icon('clock')}版本记录</button>${btn('galgameSwitch', '载入《樱雨时节 · Galgame》教学示例', 'branch', 'wsub')}${btn('guardianSwitch', '载入《隐形守护者 · 12章》复刻工作流', 'branch', 'wsub')}`,
          );
        case 'rename': {
          const name = q('[data-rename]').value.trim();
          if (!name) throw Error('请输入画布名称。');
          project.title = name;
          if (!f.story && q('[data-seed=title]')) {
            (f.seed ??= {}).title = name;
            q('[data-seed=title]').value = name;
          }
          head();
          refresh(3);
          refresh(4);
          save();
          talk();
          close();
          break;
        }
        case 'template':
          if (f.story || (f.photo && f.photo !== 'sample') || (f.asset && f.asset !== 'yc_lan_tripo'))
            return box('体验完整工作流', btn('templateCopy', '在新画布打开《第七秒》', 'plus', 'wprimary'));
          template(true);
          break;
        case 'templateCopy':
          close();
          create();
          $('#app [data-wf=scriptSpace]').click();
          $('#app [data-wf=template]').click();
          break;
        case 'useStory':
          template(false);
          break;
        case 'step':
          go(+v);
          break;
        case 'assets':
          space('roles');
          break;
        case 'asset':
          adopt(await a.getAsset(v), 1);
          break;
        case 'demo':
          adopt(a.demo());
          break;
        case 'disk':
          await diskSample(v);
          break;
        case 'newRole':
          box(
            '创建或导入角色资产',
            `<p>支持通过单人照片重建 3DGS / 三维角色，或直接导入已训练好的 .ply / .splat / .glb 资产。</p>
             <div class="roleCTA">${btn('photo', '上传照片生成角色（3DGS / 网格）', 'upload', 'wprimary')}${btn('model', '导入已有 3DGS / GLB 文件', 'folder', 'wsub')}${!providers.includes('company') ? btn('setup', '查看自研 3DGS 服务接入说明', 'sliders', 'wsub') : ''}</div>`,
          );
          break;
        case 'model':
        case 'photo':
        case 'text':
          pickFile(cmd);
          break;
        case 'setup':
          box(
            '接入角色生成',
            '<p>请从启动映场打开本机工作台。自研服务使用 YING_AVATAR_URL，Meshy 使用 MESHY_API_KEY。在服务端配置后重启，凭据不会进入画布。</p>' +
              btn('assets', '先体验内置角色', 'user', 'wsub'),
          );
          break;
        case 'generate':
        case 'rig':
          authorize(cmd === 'rig');
          break;
        case 'confirmGenerate':
        case 'confirmRig':
          await submit(cmd === 'confirmRig');
          break;
        case 'retry':
          fail = '';
          refresh(1);
          await poll();
          break;
        case 'clearError':
          fail = '';
          refresh(1);
          break;
        case 'download':
          a.downloadFile(new Blob([await a.bytesFor(asset)]), asset.name + '.' + asset.format);
          break;
        case 'view':
          viewer?.fit((slide = 1 - slide) ? 'portrait' : 'body');
          break;
        case 'castBadge':
        case 'roleSpace':
          if (!rolesOpen()) space('roles');
          return;
        case 'scriptSpace':
          if (rolesOpen()) space('story');
          return;
        case 'useCast':
          return useCast();
        case 'motions':
          return openMotion();
        case 'setMove': {
          const field = q('[data-ucaction]');
          if (!field || !Array.from(field.options).some((o) => o.value === v)) return;
          field.value = v;
          field.dispatchEvent(new Event('input', { bubbles: true }));
          close();
          return;
        }
        case 'preview':
          await preview(v);
          break;
        case 'video':
          videoGuide();
          break;
        case 'pickVideo':
          pickFile('video');
          break;
        case 'keep':
          await keep();
          break;
        case 'write':
        case 'story':
          go(3);
          write();
          break;
        case 'hint':
          close();
          textBox.value = v;
          write();
          break;
        case 'remove':
          attachment = '';
          talk();
          break;
        case 'chat':
          toggle(!chat);
          break;
        case 'send':
          await send();
          break;
        case 'shortcuts':
          box('常用指令', suggest());
          break;
        case 'mode':
          mode();
          break;
        case 'direct':
          return directForm();
        case 'setDirect': {
          let url;
          try {
            url = new URL(q('[data-url]').value.trim());
          } catch {
            throw Error('请填写完整接口地址。');
          }
          if (
            url.username ||
            url.password ||
            url.hash ||
            url.search ||
            !(
              url.protocol === 'https:' ||
              (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
            )
          )
            throw Error('仅支持 HTTPS 或本机 HTTP 地址，请勿在地址中放入凭据或参数。');
          const model = q('[data-model]').value.trim();
          if (!model) throw Error('请填写模型名称。');
          directSettings.set(doc, { url: url.href, model, key: q('[data-secret]').value.trim() });
          q('[data-secret]').value = '';
          modes.set(doc, (agentMode = 'direct'));
          close();
          head();
          break;
        }
        case 'localMode':
        case 'modelMode':
          agentMode = cmd === 'localMode' ? 'local' : 'model';
          directSettings.delete(doc);
          modes.set(doc, agentMode);
          head();
          close();
          break;
        case 'apply':
          apply();
          break;
        case 'review':
          review();
          break;
        case 'dismiss':
          f.pending = null;
          talk();
          save();
          break;
        case 'clear':
          if (f.history.length)
            return box(
              '新对话',
              '<p>将清除当前对话和待确认提案，已应用的内容会保留。</p>' +
                btn('clearConfirmed', '清除对话', 'check', 'wprimary'),
            );
          write();
          break;
        case 'clearConfirmed':
          f.history = [];
          f.source = '';
          attachment = '';
          textBox.value = '';
          f.pending = null;
          warn = '';
          close();
          save();
          write();
          break;
        case 'undo':
          reverse();
          break;
        case 'play':
          leave('stage');
          break;
        case 'jumpChapter':
          unified.focusStory(+v);
          break;
        case 'edit':
          leave('script', +v);
          break;
        case 'fit':
          fit();
          break;
        case 'less':
          changeZoom(zoom / 1.17);
          break;
        case 'more':
          changeZoom(zoom * 1.17);
          break;
        case 'one':
          changeZoom(1);
          break;
        case 'pointer':
        case 'hand':
          setHand(cmd === 'hand');
          break;

        case 'note':
          addNote();
          break;
        case 'deleteNote':
          undo = { removedNote: { index: +v, text: f.notes[+v - 6], pt: f.layout[+v] } };
          f.notes.splice(+v - 6, 1);
          for (let i = +v; i < f.notes.length + 6; i++) {
            if (f.layout[i + 1]) f.layout[i] = f.layout[i + 1];
            else delete f.layout[i];
          }
          delete f.layout[f.notes.length + 6];
          draw();
          save();
          break;
        case 'close':
          close();
          break;
      }
    }
    shell.onclick = (ev) => {
      try {
        const rail = ev.target.closest('[data-desk]');
        if (rail) {
          visit(rail.dataset.desk);
          return;
        }
        if (ev.target.closest('.motionDesk')) return;
        const roleColorBtn = ev.target.closest('[data-wf-role-color]');
        if (roleColorBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          const roleName = (q('.roleInspector [data-name]')?.value || f.name || asset?.name || '主角').trim();
          DialoguePages.openColorWheel(roleColorBtn, {
            name: roleName,
            color: DialoguePages.colorOf(roleName),
            onChange: (hex) => {
              DialoguePages.setColor(roleName, hex);
              roleColorBtn.style.setProperty('--rc', hex);
              save();
            },
            onReset: () => {
              DialoguePages.setColor(roleName, '');
              roleColorBtn.style.setProperty('--rc', DialoguePages.colorOf(roleName));
              save();
            },
          });
          return;
        }
        if (desk === 'canvas' && unified.handle(ev)) return;
      } catch (err) {
        log(err);
        return;
      }
      const b = ev.target.closest('[data-wf]');
      if (b && !b.disabled)
        click(b.dataset.wf, b.dataset.value).catch((err) => {
          if (modal.open) {
            q('.wmodal .werror')?.remove();
            const p = document.createElement('p');
            p.className = 'werror';
            p.textContent = err.message;
            modal.append(p);
          } else log(err);
        });
      else if (ev.target.closest('[data-cmd]')) {
        close();
        if (ev.target.closest('[data-cmd=output],[data-cmd=versions]') && f.story && asset) {
          try {
            project = book.project = completed(cast(copy(project)));
            save();
          } catch (err) {
            ev.stopPropagation();
            log(err);
          }
        }
      }
    };
    shell.oninput = (ev) => {
      const el = ev.target;
      if (el.hasAttribute('data-idea')) {
        f.idea = el.value;
        save();
        return;
      }
      if (el.hasAttribute('data-seed')) {
        const key = el.dataset.seed;
        const working = sampleDraft || (f.seed ??= {});
        working[key] = el.type === 'checkbox' ? el.checked : el.value;
        if (key === 'split') q('.splitFields').hidden = !el.checked;
        if (['opening', 'left', 'right'].includes(key))
          for (const k of ['replies', 'ends', 'captions', 'actions']) delete working[k];
        save();
      } else if (el === textBox) q('.wsend').disabled = asking || !textBox.value.trim();
      else if (el.hasAttribute('data-name')) {
        f.name = el.value;
        const liveTitle = el.value.trim() || asset?.name || '新角色';
        if (q('.roleCaption h2')) q('.roleCaption h2').textContent = liveTitle;
        const activeCardName = q('.roleList .castItem.selected b');
        if (activeCardName) activeCardName.textContent = liveTitle;
        const colorDot = q('[data-wf-role-color]');
        if (colorDot) colorDot.style.setProperty('--rc', DialoguePages.colorOf(liveTitle));
        save();
      } else if (el.closest('.wnote') || el.hasAttribute('data-sd-note')) {
        const index = Number(el.dataset.sdNote || el.closest('.wnote')?.dataset.node);
        f.notes[index - 6] = el.value;
        const mirror = q(
          el.hasAttribute('data-sd-note')
            ? '.wnote[data-node="' + index + '"] textarea'
            : '[data-sd-note="' + index + '"]',
        );
        if (mirror) mirror.value = el.value;
        save();
      }
      if (el.closest('.nodeForm .pageBook') || el.matches('[data-seed=split]')) {
        const working = sampleDraft || (f.seed ??= {});
        const pages = updateOpening();
        working.pages = pages;
        working.opening = pages[0].line;
        if (!el.hasAttribute('data-seed')) {
          save();
          return;
        }
      }
    };
    textBox.onkeydown = (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
        ev.preventDefault();
        send().catch(log);
      }
    };
    async function fileInput(file, kind) {
      if (!file || (kind !== 'wvideo' && !unified.discard())) return;
      if (kind === 'wphoto') return uploadPicture(file);
      if (kind === 'wmodel') {
        if (blocker()) throw Error('请等待建模任务完成。');
        return adopt(await localModel(file, {}), 1);
      }
      if (kind === 'wvideo') {
        if (desk !== 'motions' && (rolesOpen() || !q('[data-ucaction]'))) visit('motions');
        return video(file);
      }
      if (file.size > 180000) throw Error('原稿过长，请按章节导入。');
      const content = await file.text();
      if (!content.trim() || content.length > 40000)
        throw Error('请使用 4 万字以内的非空 TXT 或 Markdown 原稿。');
      attachment = content;
      textBox.value = '根据原稿编排三章互动剧本';
      close();
      go(3);
      toggle(true);
      talk();
      textBox.focus();
    }
    shell.onchange = (ev) => {
      const el = ev.target;
      if (el.hasAttribute('data-lead-role')) {
        const role = roleBy(el.value);
        if (role && role.key !== f.asset) {
          try {
            adopt(role, 1, false, true);
          } catch (err) {
            refreshRoles();
            log(err);
          }
        }
        return;
      }
      if (el.hasAttribute('data-name')) {
        f.name = el.value.trim() || asset?.name || '主角';
        el.value = f.name;
        if (q('.roleCaption h2')) q('.roleCaption h2').textContent = f.name;
        if (asset && !asset.sample) {
          asset.name = f.name;
          const entry = library.find((x) => x.key === asset.key);
          if (entry) entry.name = f.name;
          a.save(asset).catch(log);
        }
        refreshRoles();
        save();
        talk();
      }
      if (el.type === 'file')
        fileInput(el.files[0], el.id).catch((err) => {
          close();
          log(err);
        });
      else if (el.hasAttribute('data-provider')) {
        f.provider = el.value;
        refresh(1);
        save();
      }
    };
    shell.ondragover = (ev) => {
      ev.preventDefault();
      shell.classList.add('wdropping');
    };
    shell.ondragleave = (ev) => {
      if (!shell.contains(ev.relatedTarget)) shell.classList.remove('wdropping');
    };
    shell.ondrop = (ev) => {
      ev.preventDefault();
      shell.classList.remove('wdropping');
      const file = ev.dataTransfer.files[0];
      if (file && /\.(md|markdown|txt|docx|fdx|fountain)$/i.test(file.name) && !f.story) {
        importBoard(file);
        return;
      }
      if (file && file.type.startsWith('video/') && desk !== 'motions') visit('motions');
      if (file && !file.type.startsWith('video/') && desk !== 'canvas') visit('canvas');
      if (file)
        fileInput(
          file,
          file.type.startsWith('image/')
            ? 'wphoto'
            : file.type.startsWith('video/')
              ? 'wvideo'
              : /\.(md|txt)$/i.test(file.name)
                ? 'wtext'
                : 'wmodel',
        ).catch(log);
    };
    let modelAvailable = false;
    if (!f.photo && !f.asset && !f.task && !f.story) useDefaultActor();
    window.addEventListener('focus', syncRoles);
    agentMode = modes.get(doc) || 'local';
    toggle(chat);
    draw();
    talk();
    if (exampleBooks.delete(doc)) click('routeExample').catch(log);
    Promise.all([
      a.storage('assets', 'getAll').catch(() => []),
      a.storage('files', 'get', 'wf-catalog').catch(() => []),
      http ? Vault.api(baseURL).catch(() => null) : null,
      http ? Vault.api('/api/workflow/assets').catch(() => null) : null,
      http ? Vault.api('/api/status').catch(() => null) : null,
      f.photo && f.photo !== 'sample' ? a.storage('files', 'get', f.photo).catch(() => null) : null,
      f.asset ? a.getAsset(f.asset) : null,
    ])
      .then(([items, saved, list, built, status, blob, item]) => {
        if (!alive()) return;
        library = items.filter((x) => x.status === 'ready').sort((x, y) => y.time - x.time);
        syncCatalog(saved || []);
        providers = list?.providers || [];
        samplesOnDisk = built?.samples || [];
        if (!providers.includes(f.provider)) f.provider = '';
        if (status) {
          apiStatus = status;
          modelAvailable = status.ready;
          agentMode = modes.get(doc) || (modelAvailable ? 'model' : 'local');
        }
        if (!photo && blob && f.photo !== 'sample') putPhoto(blob);
        if (item && !asset && item.key === f.asset && !f.photo) {
          if (item.sample || item.builtin) {
            f.photo = 'sample';
            putPhoto(null);
          } else if (item.photo)
            a.storage('files', 'get', item.photo)
              .then((blob) => {
                if (blob && alive() && !photo && asset === item) {
                  f.photo = item.photo;
                  putPhoto(blob);
                  refresh(0);
                  head();
                }
              })
              .catch(log);
        }
        if (item && !asset && item.key === f.asset) {
          asset = item;
          if (!f.name) f.name = asset.name;
          if (item.sample) asset.clips = a.sampleClips();
        }
        if (!f.asset && f.story) {
          const driver = library.find((x) => x.driverId === project.actorId);
          if (driver) {
            asset = driver;
            f.asset = driver.key;
          }
        }
        if (rolesOpen()) {
          if (!viewer || !asset) draw();
          else {
            const next = document.createElement('div');
            next.innerHTML = castScreen();
            q('.roleShelf').innerHTML = next.querySelector('.roleShelf').innerHTML;
            head();
          }
        } else {
          head();
          refreshRoles();
          unified.update();
        }
        talk();
        if (desk === 'motions') motionShelf.refresh();
        if (f.task) poll();
      })
      .catch(log);
  }
  return { create, page, enter };
})();
