'use strict';
Object.assign(paths, {
  chat: 'M4 4h16v12H9l-5 4V4Zm4 5h8m-8 3h5',
  flag: 'M5 21V4m0 1q4-3 8 0t7 0v9q-4 3-7 0t-8 0',
  image: 'M3 4h18v16H3ZM4 17l5-5 4 4 3-3 5 5M17 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  branchScene:
    'M7 7v10M17 7a6 6 0 0 1-6 6H7M9 5a2 2 0 1 0-4 0 2 2 0 1 0 4 0ZM19 5a2 2 0 1 0-4 0 2 2 0 1 0 4 0ZM9 19a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  tree: 'M3 4h6v5H3ZM15 3h6v5h-6ZM15 16h6v5h-6ZM9 6.5h3v12h3M12 5.5h3',
  down: 'm6 9 6 6 6-6',
  next: 'm9 6 6 6-6 6',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 6 5 5',
  redo: 'M21 10H10a5 5 0 0 0 0 10h5m1-15 5 5-5 5',
  film: 'M3 4h18v16H3ZM7 4v16m10 0V4M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10',
  minus: 'M5 12h14',
  fit: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 9h8v6H8Z',
  hand: 'M6 12V7a1.6 1.6 0 0 1 3.2 0v4-7a1.6 1.6 0 0 1 3.2 0v7-6a1.6 1.6 0 0 1 3.2 0v7-4a1.6 1.6 0 0 1 3.2 0v7a7 7 0 0 1-7 7c-4 0-5-2-9-8-1.4-2 1.2-3.3 3.2-1Z',
  magic: 'm10 4 2.4 6.6L19 13l-6.6 2.4L10 22l-2.4-6.6L1 13l6.6-2.4ZM18 2v6M15 5h6',
  save: 'M7 18H6a4.5 4.5 0 0 1-.5-9 7 7 0 0 1 13-1 5 5 0 0 1 1 9.6M8 14l3 3 6-6',
  align: 'M6 3v18M18 3v18M3 7h6v4H3Zm12 6h6v4h-6Z',
  panel: 'M3 5h18v14H3ZM10 5v14',
  prop: 'M3 5h18v14H3ZM14 5v14',
  box: 'M4 4h6v6H4Zm10 0h6v6h-6ZM4 14h6v6H4Zm10 0h6v6h-6Z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3v.1',
  sliders: 'M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm4 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  trash: 'M3 6h18M9 6V3h6v3M6 7l1 14h10l1-14M10 10v7m4-7v7',
  upload: 'M4 15v5h16v-5M12 16V3m-5 5 5-5 5 5',
  circle: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8 12l3 3 6-6',
  start: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM10 8l6 4-6 4Z',
  diamond: 'M12 3 21 12 12 21 3 12Z',
  branch:
    'M7 7v10M17 7a6 6 0 0 1-6 6H7M9 5a2 2 0 1 0-4 0 2 2 0 1 0 4 0ZM19 5a2 2 0 1 0-4 0 2 2 0 1 0 4 0ZM9 19a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  copy: 'M9 9h12v12H9ZM15 6V3H3v12h3',
  mouse: 'm5 3 15 9-7 1-3 7Z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
});
const glyph = (cmd, ic, title, cl = '', attrs = '') =>
  button(cmd, '', ic, 'square ' + cl, `title="${esc(title)}" aria-label="${esc(title)}" ${attrs}`);
const symbol = `<img width="36" height="36" src="${YingBrand.symbol}" alt="" draggable="false">`;

const vertical = () => innerWidth <= 700;
function validStill(val) {
  return (
    typeof val === 'string' &&
    val.length <= 2800000 &&
    /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(val)
  );
}
function stillMap() {
  return Object.fromEntries(
    project.nodes.filter((n) => Object.hasOwn(book.stills || {}, n.id)).map((n) => [n.id, book.stills[n.id]]),
  );
}
const needsImage = (n) => !isFilm() && !book.stills?.[n.id];
function scenePhoto(n) {
  if (needsImage(n))
    return '<span class="still blankStill"><span>' + icon('image', 19) + '<em>待添加分镜</em></span></span>';
  const asset = book.stills?.[n.id];
  return asset && typeof asset === 'string'
    ? `<span class="still personal"><img draggable="false" alt="" src="${asset}"></span>`
    : frame(artKey(n));
}
function assetDialog() {
  const n = cur(),
    has = typeof book.stills?.[n.id] === 'string';
  modal(
    '场景分镜',
    `<p>为「${esc(n.name)}」上传横向分镜。图片会保存在工程里，并用于试演和独立试玩页。</p><div class="artPreview">${scenePhoto(n)}</div><p>支持 JPG、PNG、WebP，单张不超过 2 MB。建议使用 16∶9 横图。</p><input id="imageFile" hidden type="file" accept="image/png,image/jpeg,image/webp"><div class="row split">${has ? button('removeImage', '恢复默认画面', 'reset', 'outlineBtn') : '<span></span>'}${button('chooseImage', '选择图片', 'upload', 'primary')}</div>`,
  );
  const file = $('#imageFile');
  file.onchange = async () => {
    try {
      const f = file.files[0];
      if (!f) return;
      if (f.size > 2097152 || !['image/png', 'image/jpeg', 'image/webp'].includes(f.type))
        throw Error('请选择 2 MB 内的 JPG、PNG 或 WebP 图片。');
      const asset = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(Error('文件无法读取。'));
        r.readAsDataURL(f);
      });
      if (!validStill(asset)) throw Error('图片格式不支持。');
      const img = new Image();
      img.src = asset;
      await img.decode();
      if (!file.isConnected || !dialog.open || n !== cur()) return;
      const stills = { ...stillMap(), [n.id]: asset };
      if (new Blob([JSON.stringify({ ...pack(), stills })]).size > 8150000)
        throw Error('工程接近 8 MB，请换一张小一点的分镜。');
      remember();
      book.stills = stills;
      persist();
      dialog.close();
      render();
    } catch (e) {
      showError('无法导入分镜。' + e.message);
    } finally {
      file.value = '';
    }
  };
}

const byId = (id) => project.nodes.find((n) => n.id === id),
  idx = (id) => project.nodes.findIndex((n) => n.id === id);
const cur = () => project.nodes[active],
  uid = () => crypto.randomUUID?.() || keyId('project') + Math.random().toString(36).slice(2);
const piece = (s, len = 12) => ([...s].length > len ? [...s].slice(0, len).join('') + '…' : s);
const LAST = 'yc-studio-last-2';
let book,
  active = 0,
  apiStatus = null,
  undoList = [],
  redoList = [],
  leftMode = 'scenes',
  query = '',
  saveSeq = 0,
  stored = false,
  saving = false;
let view = null,
  positions = [],
  foldLeft = false,
  foldRight = false,
  grab = false,
  mouseDown = null,
  blockClick = false,
  stageIndex = 0;
const tiny = () => window.innerWidth <= 940,
  compact = () => window.innerWidth <= 1190;
const isFilm = () => book?.art === true;
const artKey = (n) =>
  ({
    call: 'face',
    stay: 'care',
    truth: 'truth',
    listen: 'play',
    post: 'mail',
    drawer: 'keep',
    night_call: 'face',
    label: 'care',
    birthday: 'past',
    empty_seat: 'truth',
    confide: 'care',
    listen_rain: 'rain',
    rules: 'face',
    eighth: 'play',
    after_click: 'truth',
    tomorrow: 'face',
    countdown: 'past',
    envelope: 'mail',
    sunday: 'keep',
  })[n.id] || 'past';
function directorCut(legacy = false) {
  const p = copy(samples[0]);
  p.nodes.forEach((n, i) => {
    n.branches = n.branches.slice(i === 2 ? 1 : 0, i === 2 ? 3 : 2);
  });
  p.nodes[2].line = '她的手停在录音机上。要把磁带寄走，还是先收起来？';
  return legacy ? p : introduceSeason(p);
}
const makeBook = (p, source = '', sources = {}, art = false) => ({
  key: uid(),
  project: copy(p),
  source,
  sources,
  art,
  positions: {},
  stills: {},
});
function openBook(doc, relay) {
  const problems = checkProject(doc.project);
  if (problems.length) throw Error(problems[0]);
  chapterScope =
    doc.project.chapters?.length >= 4 || doc.project.nodes.some((n) => n.route)
      ? doc.project.nodes[0]?.chapterId || ''
      : '';
  liveModel = null;
  foldedChapters.clear();
  releaseClips();
  recentActionId = '';
  book = doc;
  project = book.project;
  active = 0;
  if (!project.nodes.length && audienceMode) {
    document.body.className = 'yc audience';
    $('#app').innerHTML = '<div class="missingplay">当前作品只有空章节，请先在画布添加剧情节点。</div>';
    return;
  }
  tab = audienceMode ? 'stage' : doc.flow ? 'flow' : 'script';
  focusMode = audienceMode;
  if (audienceMode) {
    const ai = new URLSearchParams(location.search).get('ai');
    if (['server', 'bridge'].includes(ai) && sessionStorage.getItem('play:' + doc.key) === ai)
      liveModel = { type: ai, bookKey: doc.key };
    if (ai === 'direct' && relay) liveModel = { type: 'relay', perform: relay, bookKey: doc.key };
    stageIndex = 0;
  }
  view = null;
  draft = null;
  reset();
  leftMode = 'scenes';
  query = '';
  undoList = [];
  redoList = [];
  foldLeft = compact();
  foldRight = tiny();
  render();
  if (!AvatarStudio.playerMode && !audienceMode) persist();
}
function updateSave(t) {
  let el = $('#autosave');
  if (el) el.innerHTML = icon('save', 17) + esc(t);
}
async function persist() {
  if (audienceMode) return;
  const seq = ++saveSeq;
  book.project = project;
  stored = false;
  updateSave('保存中');
  try {
    await Vault.save(book);
    if (seq !== saveSeq) return;
    stored = true;
    try {
      localStorage.setItem(LAST, book.key);
    } catch {}
    updateSave('已保存到本机');
  } catch {
    if (seq === saveSeq) updateSave('仅当前页 · 请导出');
  }
}
async function boot() {
  if (/^https?:/.test(location.protocol))
    Vault.api('/api/status')
      .then((s) => (apiStatus = s))
      .catch(() => {});
  if (AvatarStudio.playerMode) {
    openBook(makeBook(samples[3], '', {}, true));
    return switchPage('avatars');
  }
  let last, p;
  const params = new URLSearchParams(location.search);
  if (audienceMode) {
    try {
      const id = params.get('project');
      const example = !id && params.get('example');
      if (example === 'mist') return openBook(safeDoc(mistHarbor(MistFrames)));
      if (example === 'guardian') return openBook(safeDoc(guardianChronicle(typeof GuardianFrames !== 'undefined' ? GuardianFrames : MistFrames)));
      if (example === 'galgame') return openBook(safeDoc(sakuraGal(MistFrames)));
      const item = id && (await Vault.load(id));
      if (item?.flow && !item.project?.nodes?.length) {
        document.body.className = 'yc audience';
        $('#app').innerHTML = '<div class="missingplay">当前作品只有空章节，请先在画布添加剧情节点。</div>';
        return;
      }
      if (item?.flow?.story && !checkProject(item.project).length) {
        await AvatarStudio.resolveActor(item.project.actorId);
        const relay = params.get('ai') === 'direct' ? await joinPerformance() : null;
        openBook(item, relay);
        if (params.get('ai') && !liveModel) message('演出模型未连接，当前使用本地规则。请从创作页重新打开。');
        return;
      }
    } catch {}
    document.body.className = 'yc audience';
    $('#app').innerHTML =
      '<div class="missingplay">此浏览器里找不到这部作品，请从作品的「玩家视角」重新打开。</div>';
    return;
  }
  const example = params.get('example');
  if (
    params.get('view') === 'create' ||
    (['canvas', 'board'].includes(params.get('view') || 'canvas') && ['mist', 'guardian', 'galgame'].includes(example))
  ) {
    history.replaceState(null, '', '?view=canvas');
    const space = params.get('space') === 'story' || ['mist', 'guardian', 'galgame'].includes(example) ? 'story' : 'roles';
    return Workflow.create(space, example);
  }
  try {
    const id = localStorage.getItem(LAST);
    if (id) last = await Vault.load(id);
  } catch {}
  if (['board', 'canvas'].includes(params.get('view')) && !last?.flow) return Workflow.create();
  if (last && !checkProject(last.project).length) {
    if (
      !last.flow &&
      last.art &&
      JSON.stringify(last.project) === JSON.stringify(directorCut(true)) &&
      !last.source &&
      !Object.keys(last.positions || {}).length &&
      !Object.keys(last.stills || {}).length
    ) {
      return openBook(makeBook(directorCut(), '', {}, true));
    }
    await AvatarStudio.resolveActor(last.project.actorId);
    return openBook(last);
  }
  try {
    p = JSON.parse(localStorage.getItem(storageKey));
    if (checkProject(p).length || JSON.stringify(p) === JSON.stringify(samples[0])) p = null;
  } catch {}
  openBook(makeBook(p || directorCut(), '', {}, !p || p.actorId === 'lin_lan'));
}
const snapshot = () => ({
  p: copy(project),
  pos: copy(book.positions),
  stills: book.stills,
  a: active,
  clipMap: new Map(clips),
});
function remember(s = snapshot()) {
  undoList.push(s);
  if (undoList.length > 50) undoList.shift();
  redoList = [];
  tidyClips();
}
function backtrack(rev = false) {
  const from = rev ? redoList : undoList,
    to = rev ? undoList : redoList;
  if (!from.length) return;
  to.push(snapshot());
  const s = from.pop();
  project = s.p;
  active = s.a;
  book.positions = s.pos;
  book.stills = s.stills;
  clipSession.restore(s.clipMap || []);
  tidyClips();
  view = null;
  persist();
  render();
}
function commit(p, a = active, layout = false) {
  const err = checkProject(p);
  if (err.length) {
    showError(err[0]);
    return false;
  }
  if (tab === 'motion' && changedDraft()) {
    showError('请先保存动作，或放弃动作修改。');
    return false;
  }
  const previous = project;
  remember();
  project = p;
  if (tab === 'stage') world = reconcileValues(world, previous, historyList.length === 0);
  if (tab === 'motion') {
    draft = copy(project);
    clipSession.begin(draft);
    bindActions();
  }
  active = a;
  const changedGroups =
    previous.chapters?.length !== p.chapters?.length ||
    previous.chapters?.some((c, i) => c.id !== p.chapters[i].id) ||
    previous.nodes.some((n, i) => n.chapterId !== p.nodes[i]?.chapterId);
  if (tab === 'flow' && book.flow?.board && p.nodes[a]) {
    const s = book.flow.board;
    if (
      !previous.nodes.some((n) => n.id === p.nodes[a].id) ||
      (s.edit && !p.nodes.some((n) => n.id === s.edit))
    ) {
      s.edit = p.nodes[a].id;
      s.choice = 0;
      s.open = [...new Set([...s.open, p.nodes[a].chapterId || ''])];
      delete s.camera;
    }
    if (changedGroups) {
      s.open = [...new Set([...s.open, p.nodes[a].chapterId || ''])];
      delete s.camera;
    }
  }
  if (layout || changedGroups) {
    book.positions = {};
    book.stills = stillMap();
    view = null;
  }
  if (dialog.open) dialog.close();
  persist();
  render();
  return true;
}
function showError(t) {
  if (dialog.open) {
    let el = $('#formError');
    if (!el) {
      el = document.createElement('div');
      el.id = 'formError';
      dialog.append(el);
    }
    el.textContent = t;
    el.scrollIntoView({ block: 'nearest' });
  } else message(t);
}
let recentActionId = '';
function changedDraft() {
  return draft && (clipSession.changed() || JSON.stringify(draft) !== JSON.stringify(project));
}
function switchPage(dest, at, inspect = false) {
  if (job) return;
  if (!project.nodes.length && ['stage', 'script'].includes(dest))
    return message('请先在章节中添加一个剧情节点。');
  if (changedDraft() && !confirm('放弃尚未保存的动作修改？')) return;
  if (
    dest === 'stage' &&
    project.nodes.length === 1 &&
    project.nodes[0].ending &&
    !project.nodes[0].kind &&
    project.nodes[0].id === 'start' &&
    tab === 'script'
  ) {
    editBranch(NaN, true);
    return;
  }
  draft = dest === 'motion' ? copy(project) : null;
  clipSession.begin(draft);
  tidyClips();
  selected = draft
    ? Math.max(
        0,
        draft.actions.findIndex((a) => a.id === recentActionId),
      )
    : 0;
  focusMode = AvatarStudio.playerMode || (dest === 'stage' && !!book.flow?.story);
  theaterInspector = dest === 'stage' && !!book.flow?.story && inspect === true;
  if (dest === 'stage') {
    reset();
    index = stageIndex = project.nodes[at] ? at : 0;
  }
  if (dest === 'script' && at != null) {
    active = at;
    foldedChapters.delete(cur().chapterId || '');
    query = '';
    view = null;
  }
  tab = dest;
  bindActions();
  render();
}
function headerUI() {
  if (audienceMode || tab === 'flow' || (tab === 'stage' && book.flow?.story)) {
    $('#top').innerHTML = $('#rail').innerHTML = '';
    return;
  }
  const rail = (c, t, ic) =>
    `<button class="${tab === c ? 'on' : ''}" data-cmd="${c}" title="${t}">${icon(ic, 21)}<span>${t}</span></button>`;
  $('#rail').innerHTML =
    `<button class="ycmark" title="映场 · 我的项目" aria-label="映场" data-cmd="library">${symbol}</button>${rail('flow', '画布', 'box')}${rail('script', '剧情', 'tree')}${rail('chapters', '章节', 'script')}${rail('variables', '状态', 'sliders')}${rail('avatars', '数字人', 'user')}${rail('motion', '动作', 'motion')}${rail('stage', '试演', 'stage')}<span class="spacer"></span>${rail('library', '项目', 'folder')}${rail('versions', '版本', 'clock')}${rail('help', '帮助', 'help')}`;
  $('#top').innerHTML =
    `<button class="titleMenu" data-cmd="library" title="切换项目">${icon('folder', 18)}<b>${esc(project.title)}</b>${icon('down', 15)}</button>${glyph('info', 'sliders', '作品与角色设置', 'metaBtn')}<button id="autosave" data-cmd="versions" title="本机草稿与版本历史"></button>
 ${tab === 'script' ? `<div class="edits">${glyph('backward', 'undo', '撤销  Ctrl+Z', '', undoList.length ? '' : 'disabled')}${glyph('forward', 'redo', '重做  Ctrl+Shift+Z', '', redoList.length ? '' : 'disabled')}</div>` : ''}
 <span class="spacer"></span><div class="actions">${tab === 'script' ? button(book.flow ? 'flow' : 'newFlow', book.flow ? '返回画布' : '新建画布', book.flow ? 'box' : 'plus', 'flowEntry') + button('avatars', '照片建模', 'user', 'avEntry') : ''}${button('liveConfig', liveModel ? 'AI 已启用' : '接入 AI', 'magic', 'liveLink ' + (liveModel ? 'liveOn' : ''), 'aria-label="演出模型"')}${tab === 'script' ? button('import', '导入剧本', 'upload', 'aiBtn') : button('script', '回到剧情图', 'back', 'aiBtn')}${button('output', '导出', 'download', 'outlineBtn')}${tab === 'script' ? button('stage', '试演', 'play', 'primary solidPlay') : ''}</div>`;
  if (AvatarStudio.playerMode && $('.headtools [data-cmd=liveConfig]')) {
    $('.headtools [data-cmd=liveConfig]').innerHTML = icon('magic') + (liveModel ? 'AI 已启用' : '接入 AI');
  }
  updateSave(stored ? '已保存到本机' : '本机草稿');
}
function render() {
  clearNotice();
  const unsent = tab === 'stage' ? $('#say')?.value : '';
  stopPageVoice();
  if (typeof detach === 'function') detach();
  detach = null;
  document.body.className =
    'yc ' + (tab === 'stage' ? 'performing' : tab) + (focusMode ? ' focus' : '') + (isFilm() ? '' : ' plain');
  document.title = project.title + ' · 映场';
  headerUI();
  document.body.classList.toggle('castOnly', AvatarStudio.playerMode);
  document.body.classList.toggle('audience', audienceMode);
  document.body.classList.toggle('pagedStory', audienceMode && project.nodes.some(n=>n.pages));
  document.body.classList.toggle('rehearsal', !audienceMode && tab === 'stage' && !!book.flow?.story);
  document.body.classList.toggle('theaterMonitor', tab === 'stage' && focusMode && theaterInspector && !audienceMode);
  if (tab === 'script') {
    if (chapterScope && !matchScope(cur())) {
      chapterScope = cur().chapterId || '';
      view = null;
    }
    editorPage();
  } else if (tab === 'stage') stagePage();
  else if (tab === 'flow') Workflow.page();
  else if (tab === 'avatars') AvatarStudio.page();
  else editPage();
  if (unsent && $('#say')) $('#say').value = unsent;
  window.scrollTo(0, 0);
}
function getKind(i) {
  return !i ? 'start' : project.nodes[i].ending ? 'end' : 'branchScene';
}
const kindName = (i) => ['起点', '分支', '结局'][!i ? 0 : project.nodes[i].ending ? 2 : 1];
const count = () => project.nodes.reduce((a, n) => a + n.branches.length, 0);
function editorPage() {
  storyIndex = StoryGraph.build(project);
  routeMap = project.nodes.some((n) => n.route);
  $('#app').innerHTML = `<div id="shadePane" data-cmd="collapse"></div><aside id="outline"></aside>
 <div id="canvas">
 <div class="graphHead"><div>${glyph('left', 'panel', '场景列表', 'leftTog')}<strong>剧情图</strong><span class="graphStats">${project.nodes.length} 场景　${count()} 分支</span></div><div>${button('routes', '章内支线', 'branch', 'routesBtn')}${button('layout', '自动布局', 'align', 'layout')}${button('node', '添加场景', 'plus', 'addScene')}${glyph('right', 'prop', '场景属性', 'rightTog')}</div></div>
 <div id="chapters"></div><div id="scopeGoal" hidden></div><div id="space" tabindex="0" aria-label="剧情画布"><div id="scenePlane"></div></div>
 <div class="zoomBar">${glyph('pointer', 'mouse', '选择并拖动场景', grab ? '' : 'sel')}${glyph('grab', 'hand', '平移画布', grab ? 'sel' : '')}<em></em>${glyph('less', 'minus', '缩小')}<button id="scale" data-cmd="scale" title="实际大小"></button>${glyph('more', 'plus', '放大')}<em></em>${glyph('fit', 'fit', '适应画布  F')}</div>
 </div><aside id="props"></aside>`;
  paneState();
  chapterStrip();
  drawOutline();
  if (leftMode === 'scenes') $('.sceneItem.current')?.scrollIntoView({ block: 'nearest' });
  drawInspector();
  bindCanvas();
  paint();
}
function paneState() {
  const el = $('#app');
  el.classList.toggle('noLeft', foldLeft);
  el.classList.toggle('noRight', foldRight);
  el.classList.toggle('hasOverlay', (compact() && !foldLeft) || (tiny() && !foldRight));
}
function drawOutline() {
  const src = leftMode === 'src',
    li = $('#outline');
  li.innerHTML = `<div class="outlineTop"><button data-cmd="scenes" class="${src ? '' : 'current'}">场景<span>${project.nodes.length}</span></button><button data-cmd="src" class="${src ? 'current' : ''}">原稿</button>${glyph('left', 'panel', '收起列表')}</div>
 ${src ? '' : `<div class="search">${icon('search', 15)}<input id="search" type="search" value="${esc(query)}" placeholder="搜索章节、场景或台词" aria-label="搜索章节、场景或台词"></div>`}
 <div id="results"></div>
 <button class="validated" data-cmd="validate">${icon('circle', 17)}剧情检查${icon('next', 14)}</button>`;
  if (src) {
    const t =
      book.source ||
      project.nodes
        .map(
          (n, i) =>
            `${n.ending ? '结局' : '场次 ' + (i + 1)} ${n.name}\n${project.actor}：${n.line}\n` +
            n.branches
              .map((b) => `选择：${b.name} → ${byId(b.to).name}\n${project.actor}：${b.line}`)
              .join('\n'),
        )
        .join('\n\n');
    const part = Object.hasOwn(book.sources, cur().id) ? book.sources[cur().id] : null;
    const at = typeof part === 'string' && part.length ? t.indexOf(part) : -1;
    $('#results').innerHTML =
      `<div class="origTitle">${book.source ? '导入原稿' : '当前剧本整理稿'}${glyph('textOut', 'download', '导出文本')}</div><div id="rawText">${at < 0 ? esc(t) : esc(t.slice(0, at)) + '<mark>' + esc(part) + '</mark>' + esc(t.slice(at + part.length))}</div>`;
    const mark = $('#rawText mark');
    if (mark) $('#results').scrollTop = mark.offsetTop - 50;
  } else {
    $('#search').oninput = (e) => {
      query = e.target.value;
      rows(true);
    };
    rows();
  }
}
function drawInspector() {
  const n = cur(),
    props = $('#props');
  props.innerHTML = `<div class="propHead"><strong>场景属性</strong>${glyph('right', 'prop', '收起属性')}</div>
 <div class="propBody">
 <div class="propThumb">${scenePhoto(n)}${needsImage(n) ? button('picture', '添加分镜', 'image', 'emptyPicture') : ''}<span class="num">SC&nbsp; ${pad(active + 1)}</span><button class="photoUpload" title="修改分镜" aria-label="修改分镜" data-cmd="picture">${icon('image', 16)}</button><button class="tinyPlay" data-cmd="playhere" aria-label="从这里试演" title="从这里试演">${icon('play', 16)}</button></div>
 <div class="nameRow"><input aria-label="场景名称" data-field="name" maxlength="300" value="${esc(n.name)}"><span class="type ${getKind(active)}">${kindName(active)}</span></div>
 <div class="actorRow">${icon('user', 15)}<button data-cmd="info" title="编辑角色">${esc(project.actor)}</button><span>·</span><button data-cmd="pose" title="身体姿态">${esc(n.pose)}</button></div>
 ${n.route ? `<button class="sceneRoute" data-cmd="routes">${icon('branch', 14)} ${esc(n.route)} ${icon('next', 14)}</button>` : ''}
 ${modeButton(n)}<label class="lineLabel">${!active ? '开场台词' : n.ending ? '结局字幕' : '场景台词'}<textarea data-field="line" maxlength="1500" rows="3">${esc(n.line)}</textarea></label>
 <div class="pathHead"><b>剧情分支 <small>${n.branches.length}</small></b>${glyph('branch', 'plus', '新增分支')}</div>
 <div class="pathList">${n.branches.map((b, k) => `<button data-cmd="branch" data-index="${k}" class="pathItem" title="${esc(b.name + ' → ' + byId(b.to).name)}"><span class="pathIcon p${k % 4}">${n.branches.length > 2 ? pad(k + 1) : icon('branch', 16)}</span><span><b>${esc(b.name)}</b><small>${icon('arrow', 13)} ${esc(byId(b.to).name)}<span class="impact">${esc(StoryRuntime.outcome(b, n.branches, n.id))}</span></small>${flagDesc(b) ? `<small class="ruleNote">${esc(flagDesc(b))}</small>` : ''}</span>${icon('next', 16)}</button>`).join('') || (active ? '<p>这是一个结局。添加分支可继续发展剧情。</p>' : '<p>先写开场台词，再添加第一个分支，安排玩家的回应和下一场戏。</p>')}</div>
 ${button('branch', '添加分支', 'plus', 'dashed')}
 ${relatedScenes()}
 <div class="dangerRow">${button('playhere', '从这里试演', 'play', 'minor') + (active ? glyph('deleteNode', 'trash', '删除场景', 'trash') : '')}</div></div>`;
  props.querySelectorAll('[data-field]').forEach((el) => {
    let first = true;
    el.oninput = () => {
      const val = el.value.trim();
      if (!val) {
        el.setCustomValidity('内容不能为空');
        return;
      }
      el.setCustomValidity('');
      const prop = el.dataset.field;
      if (n[prop] === val) return;
      if (first) {
        remember();
        first = false;
        headerUI();
      }
      n[prop] = val;
      if (prop === "line" && n.pages) {n.pages[0].line = val; StoryTools.setBranchLine(n,val);}
      persist();
      let at = $('#node' + active + ' ' + (prop === 'line' ? '.summary' : 'b'));
      if (at) at.textContent = val;
      if (leftMode === 'scenes') rows();
      else drawOutline();
    };
    el.onblur = () => {
      first = true;
      el.value = n[el.dataset.field];
      el.setCustomValidity('');
    };
    el.onkeydown = (e) => {
      if (e.key === 'Enter' && el.tagName === 'INPUT') el.blur();
    };
  });
}

const CW = 206,
  CH = 164,
  DX = 322,
  DY = 226;
function fit(force = false) {
  const panel = $('#space'),
    w = panel.clientWidth,
    h = panel.clientHeight;
  const focused = positions.filter((p, i) => matchScope(project.nodes[i])),
    xs = focused.map((p) => p.x),
    ys = focused.map((p) => p.y);
  const a = Math.min(...xs),
    b = Math.max(...xs) + CW,
    c = Math.min(...ys),
    d = Math.max(...ys) + CH;
  const heading = chapterRow() || Object.keys(book.positions).length ? 0 : 50;
  const cross = chapterScope ? 59 : 0;
  const z = Math.min(
    chapterScope ? 1.15 : 1.17,
    (w - (vertical() ? 22 : 58)) / (b - a),
    (h - 88) / (d - c + heading + cross),
  );
  const scale = force
    ? Math.max(0.001, z)
    : Math.max(
        vertical()
          ? routeMap && chapterScope
            ? 0.2
            : 0.36
          : routeMap && chapterScope
            ? 0.4
            : chapterScope
              ? 0.64
              : 0.42,
        z,
      );
  const focus = positions[active];
  view = {
    z: scale,
    x: w / 2 - (scale > z ? focus.x + CW / 2 : (a + b) / 2) * scale,
    y: (h - 52) / 2 - (scale > z ? focus.y + CH / 2 : (c + d - heading + cross) / 2) * scale,
  };
  if (scale > z && focus.x === a && b - a > w / scale) view.x = 28 - a * scale;
  applyView();
}
function applyView() {
  $('#scenePlane').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  $('#space').classList.toggle('farView', view.z < 0.63);
  $('#scale').textContent = Math.round(view.z * 100) + '%';
  $('#space').style.backgroundPosition = `${view.x}px ${view.y}px`;
}
function zoomBy(z, x, y) {
  const pane = $('#space');
  x ??= pane.clientWidth / 2;
  y ??= pane.clientHeight / 2;
  z = Math.max(0.18, Math.min(2.4, z));
  view.x = x - ((x - view.x) * z) / view.z;
  view.y = y - ((y - view.y) * z) / view.z;
  view.z = z;
  applyView();
}
function ensureShown() {
  if (tab !== 'script' || !view || !$('#space')) return;
  const p = positions[active],
    el = $('#space'),
    { z, x, y } = view;
  if (
    p.x * z + x < 8 ||
    p.y * z + y < 8 ||
    (p.x + CW) * z + x > el.clientWidth - 8 ||
    (p.y + CH) * z + y > el.clientHeight - 62
  ) {
    view.x = el.clientWidth / 2 - (p.x + CW / 2) * z;
    view.y = (el.clientHeight - 56) / 2 - (p.y + CH / 2) * z;
    applyView();
  }
}
function paint() {
  sceneContext();
  positions = arrangeMap();
  $('#scenePlane').innerHTML =
    `<svg id="wires" width="1" height="1" overflow="visible" aria-hidden="true"></svg><div id="edgeLabels"></div><div id="decoration"></div>` +
    project.nodes
      .map((n, i) => {
        const p = positions[i];
        return `<button id="node${i}" data-cmd="select" data-index="${i}" class="sceneCard ${getKind(i)} ${active === i ? 'chosenCard' : ''}" style="left:${p.x}px;top:${p.y}px" aria-label="${pad(i + 1)} ${esc(n.name)}"><span class="photo">${scenePhoto(n)}<span class="num">${pad(i + 1)}</span>${n.route ? `<span class="routeStamp" style="--line-accent:${routeColor(i)}">${esc(piece(n.route, 8))}</span>` : ''}${freeNode(n) ? `<span class="role aiRole" title="${freedom[modeOf(n)]}">${icon('magic', 13)}${modeOf(n) === 'free' ? '即兴' : '对话'}</span>` : !i || n.ending ? `<span class="role">${icon(getKind(i), 13)}${kindName(i)}</span>` : ''}</span><span class="cardTxt"><b>${esc(n.name)}</b><span class="summary">${esc(n.line)}</span></span>${i ? '<i class="port in"></i>' : ''}${n.branches.length ? '<i class="port out" title="拖到另一场景，创建分支"></i>' : ''}</button>`;
      })
      .join('');
  drawEdges();
  scopeClasses();
  if (!view) {
    fit();
    if (!vertical() && project.nodes.length > 8) ensureShown();
  } else applyView();
}
function selectScene(i, fromList) {
  active = i;
  const switchScope = chapterScope && !matchScope(cur());
  if (switchScope) {
    chapterScope = cur().chapterId || '';
    chapterStrip();
    view = null;
  }
  if (compact()) foldLeft = true;
  if (!tiny() || !fromList) foldRight = false;
  paneState();
  foldedChapters.delete(cur().chapterId || '');
  if (
    !fromList &&
    query.trim() &&
    !StoryGraph.filter(project, storyIndex, query).some((g) => g.indices.includes(i))
  )
    query = '';
  const scroll = $('#results').scrollTop;
  drawInspector();
  drawOutline();
  if (switchScope) paint();
  else {
    $('.chosenCard')?.classList.remove('chosenCard');
    $('#node' + i).classList.add('chosenCard');
    drawEdges();
  }
  if (fromList) ensureShown();
  if (leftMode === 'scenes') {
    $('#results').scrollTop = scroll;
    $('.sceneItem.current')?.scrollIntoView({ block: 'nearest' });
  }
}
function bindCanvas() {
  const el = $('#space');
  el.classList.toggle('grabbing', grab);
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.shiftKey || Math.abs(e.deltaX) > 1) {
        view.x -= e.deltaX || e.deltaY;
        view.y -= e.deltaX ? e.deltaY : 0;
        applyView();
        return;
      }
      zoomBy(
        view.z * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0016),
        e.clientX - r.x,
        e.clientY - r.y,
      );
    },
    { passive: false },
  );
  el.onpointerdown = (e) => {
    if (mouseDown || e.button > 1 || e.target.closest('.edgeTag,#decoration button')) return;
    blockClick = false;
    const node = !grab && !e.button ? e.target.closest('.sceneCard') : null;
    const link = !!node && !!e.target.closest('.port.out');
    const id = node && (!chapterScope || link) ? Number(node.dataset.index) : -1;
    mouseDown = {
      link,
      x: e.clientX,
      y: e.clientY,
      id,
      pt: e.pointerId,
      init: id >= 0 ? { ...positions[id] } : { ...view },
      node: id >= 0 ? node : null,
    };
  };
  el.onpointermove = (e) => {
    const m = mouseDown;
    if (!m || m.pt !== e.pointerId) return;
    const dx = e.clientX - m.x,
      dy = e.clientY - m.y;
    if (!m.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      el.setPointerCapture(e.pointerId);
      m.moved = true;
      el.classList.add('moving');
      if (m.node) m.prev = snapshot();
    }
    if (m.link) {
      const r = el.getBoundingClientRect(),
        pos = positions[m.id],
        tx = (e.clientX - r.left - view.x) / view.z,
        ty = (e.clientY - r.top - view.y) / view.z;
      let wire = $('#temporaryEdge');
      if (!wire) {
        wire = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        wire.id = 'temporaryEdge';
        $('#wires').append(wire);
      }
      const x = pos.x + (stackedMap() ? CW / 2 : CW),
        y = pos.y + (stackedMap() ? CH : CH / 2);
      wire.setAttribute('d', `M${x} ${y} L${tx} ${ty}`);
      $('.linkTarget')?.classList.remove('linkTarget');
      document.elementFromPoint(e.clientX, e.clientY)?.closest('.sceneCard')?.classList.add('linkTarget');
    } else if (m.node) {
      const p = positions[m.id];
      p.x = m.init.x + dx / view.z;
      p.y = m.init.y + dy / view.z;
      m.node.style.left = p.x + 'px';
      m.node.style.top = p.y + 'px';
      drawEdges();
    } else {
      view.x = m.init.x + dx;
      view.y = m.init.y + dy;
      applyView();
    }
  };
  const finish = (e) => {
    const m = mouseDown;
    if (!m) return;
    mouseDown = null;
    el.classList.remove('moving');
    if (!m.moved) return;
    blockClick = true;
    setTimeout(() => (blockClick = false), 100);
    if (m.link) {
      $('#temporaryEdge')?.remove();
      const t = $('.linkTarget');
      t?.classList.remove('linkTarget');
      if (t && e.type === 'pointerup') {
        selectScene(m.id, false);
        editBranch(NaN, false, project.nodes[Number(t.dataset.index)].id);
      }
    } else if (m.node) {
      remember(m.prev);
      book.positions = Object.fromEntries(project.nodes.map((n, i) => [n.id, positions[i]]));
      headerUI();
      drawEdges();
      persist();
    }
  };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = finish;
  el.onpointerleave = (e) => {
    if (mouseDown && !mouseDown.moved) mouseDown = null;
  };
}
function field(name, title, val = '', multi = false, max = 300) {
  return `<label>${esc(title)}${multi ? `<textarea name="${name}" rows="3" required maxlength="${max}">${esc(val)}</textarea>` : `<input name="${name}" value="${esc(val)}" required maxlength="${max}">`}</label>`;
}
function form(title, html, callback, ok = '保存', ext = '') {
  modal(
    title,
    `<form id="editForm">${html}<div id="formError" role="alert"></div><div class="row split">${ext || '<span></span>'}<div class="row">${button('close', '取消', '', 'outlineBtn')}<button type="submit" class="primary">${ok}</button></div></div></form>`,
  );
  $('#editForm').onsubmit = (e) => {
    e.preventDefault();
    const vals = Object.fromEntries(new FormData(e.target));
    Object.keys(vals).forEach((k) => (vals[k] = vals[k].trim()));
    callback(vals);
  };
}
function editBranch(k, createNode = false, link = '', record = null) {
  const n = cur(),
    prior = n.branches[k],
    newId = uid();
  let b = prior || {
    id: uid(),
    name: '',
    example: '',
    line: '',
    emotion: '自然',
    keywords: '',
    actionId: '',
    to: link,
  };
  if (record) {
    b = {
      ...b,
      name: piece(record.reason.replace(/^即兴 · /, ''), 18) || '临场提议',
      example: record.input,
      keywords: record.input.replace(/[,，]+/g, ' ').trim() || '提议',
      line: record.line,
      emotion: record.emotion,
      actionId: record.gestureId || '',
      ...(record.change ? { effect: record.change } : {}),
    };
  }
  const virtual = record?.action?.use === 'preview' && !findAction(record.action.id) ? record.action : null;
  const available = virtual ? [...project.actions, virtual] : project.actions;
  const target = `<label>转到场景<select name="to">${opts([['', '＋ 新建下一个场景'], ...project.nodes.map((a, j) => [a.id, pad(j + 1) + ' ' + a.name])], b.to)}</select></label>`;
  form(
    record
      ? '将即兴对话写入剧情图'
      : prior
        ? '编辑分支'
        : !active && n.ending && n.id === 'start'
          ? '创建第一条分支'
          : createNode
            ? '添加场景'
            : '添加分支',
    `<small>${!active && n.ending ? '开场至少需要一条分支才能互动。填好角色回应和下一场台词，就能开始试演。 ' : ''}从「${esc(n.name)}」出发${record ? '，默认回到本场。保存前可改成新场景，并检查玩家原话是否适合保留。' : ''}</small><div class="two">${field('name', '分支名称', b.name)}${target}</div>
 <div id="nextFields"><div class="two routeFields">${chapterSelect(n.chapterId)}${routeField(n.route)}</div>${field('nextName', '新场景名称') + field('nextLine', '新场景台词或结局字幕', '', true, 1500)}<small>新场景暂作结局，后续可继续添加分支。</small></div>
 ${field('example', '玩家示例', b.example)}
 ${field('keywords', '匹配词，用逗号分隔', b.keywords, false, 1500)}
 ${field('line', '角色回应', b.line, true, 1500)}
 <div class="two">${field('emotion', '表情提示', b.emotion)}<label>说完后执行<select name="actionId">${opts([['', (freeNode(n) || (n.ending && !n.mode)) && !Object.hasOwn(n, 'gestures') ? '跟随场景 · AI 自动选动作' : '仅对话'], ...available.map((a) => [a.id, a.label + (a.use === 'preview' ? '（仅预演）' : '')])], b.actionId)}</select></label></div>${effectFields(b)}`,
    (vals) => {
      const p = copy(project),
        z = p.nodes[active],
        { nextName, nextLine, chapterId, route, requires, gateKey, min, effectKey, delta, ...patch } = vals;
      if (virtual && patch.actionId === virtual.id) p.actions.push(copy(virtual));
      if (z.ending && !z.mode) z.mode = 'guided';
      if (!prior) {
        if (!patch.keywords) patch.keywords = patch.name;
        if (!patch.example) patch.example = patch.name;
      }
      if (!patch.to) {
        const act = findAction(patch.actionId, p);
        p.nodes.push({
          id: newId,
          ...(chapterId ? { chapterId } : {}),
          name: nextName,
          ...(route ? { route } : {}),
          line: nextLine,
          ending: true,
          pose: act?.to || z.pose,
          branches: [],
        });
        patch.to = newId;
      }
      z.ending = false;
      const branch = { ...b, ...patch };
      if (branch.line) delete branch.direct;
      if (z.kind === 'dialogue') { z.line = branch.line; if (z.pages) z.pages[0].line = branch.line; }
      delete branch.gate;
      if (requires) branch.requires = requires;
      else delete branch.requires;
      delete branch.effect;
      if (gateKey) branch.gate = { key: gateKey, min: Number(min) };
      if (effectKey) branch.effect = { key: effectKey, delta: Number(delta) };
      z.branches[prior ? k : z.branches.length] = branch;
      if (
        prior &&
        prior.to !== patch.to &&
        (() => {
          const test = copy(p);
          prune(test);
          return test.nodes.length < p.nodes.length;
        })()
      ) {
        if (!confirm('原目标场景将失去唯一入口。是否同时移除不再可达的场景？可使用撤销恢复。')) return;
        prune(p);
      }
      const deps = brokenVisits(p);
      if (deps) return showError(deps);
      if (!p.nodes.some((o) => o.id === n.id)) return showError('不能移除正在编辑的场景。');
      const enter = p.nodes.findIndex((node) => node.id === newId);
      if (commit(p, enter >= 0 ? enter : p.nodes.findIndex((node) => node.id === n.id), true)) {
        if (record && tab === 'stage') switchPage('script', active);
        ensureShown();
      }
    },
    prior ? '保存分支' : '添加',
    prior ? button('deleteBranch', '移除分支', 'trash', 'trash', `data-index="${k}"`) : '',
  );
  const dest = $('#editForm [name=to]'),
    toggle = () => {
      const hide = !!dest.value;
      $('#nextFields').hidden = hide;
      $('#nextFields')
        .querySelectorAll('input,textarea,select')
        .forEach((a) => (a.disabled = hide));
    };
  dest.onchange = toggle;
  toggle();
  if (!prior) {
    for (const key of ['keywords', 'example']) {
      const el = $('#editForm [name=' + key + ']');
      el.required = false;
      el.placeholder = '默认为分支名称';
    }
  }
}
function prune(p) {
  if (!p.nodes.length || p.flowDraft) return;
  const reachable = ChapterFlow.reachable(p);
  p.nodes = p.nodes.filter((n) => reachable.has(n.id));
}
function removePart(k) {
  const p = copy(project),
    id = cur().id;
  if (k == null) {
    if (!active) return;
    p.nodes = p.nodes.filter((n) => n.id !== id);
    for (const n of p.nodes) {
      n.branches = n.branches.filter((b) => b.to !== id);
      n.ending = !n.branches.length;
    }
  } else {
    const n = p.nodes[active];
    n.branches.splice(k, 1);
    n.ending = !n.branches.length;
  }
  for (const node of p.nodes) if (node.ending) delete node.gestures;
  prune(p);
  const deps = brokenVisits(p);
  if (deps) return showError(deps);
  const gone = project.nodes.length - p.nodes.length;
  if (
    !confirm(
      (k == null ? '删除「' + cur().name + '」和相关分支？' : '移除这条分支？') +
        (gone ? ' 共将移除 ' + gone + ' 个场景，含失去入口的后续场景。' : '') +
        ' 可撤销。',
    )
  )
    return;
  commit(
    p,
    Math.max(
      0,
      p.nodes.findIndex((n) => n.id === id),
    ),
    true,
  );
}

const fmt = (t) =>
  new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const finishOpen = (d) => {
  openBook(d);
  dialog.close();
};
const actionRow = (cmd, ic, t, desc, attrib = '') =>
  `<button class="actionRow" data-cmd="${cmd}" ${attrib}>${icon(ic, 19)}<span><b>${esc(t)}</b><small>${esc(desc)}</small></span>${icon('next', 16)}</button>`;
function safeDoc(raw) {
  const p = raw.project || raw,
    err = checkProject(p);
  if (err.length) throw Error(err[0]);
  const o = makeBook(
    p,
    typeof raw.source === 'string' ? raw.source : '',
    {},
    raw.art === true || (!raw.project && p.actorId === 'lin_lan'),
  );
  if (o.source.length > 200000) throw Error('原稿超过 20 万字符');
  o.sources = Object.fromEntries(
    p.nodes.filter((n) => typeof raw.sources?.[n.id] === 'string').map((n) => [n.id, raw.sources[n.id]]),
  );
  o.stills = Object.fromEntries(
    p.nodes.filter((n) => validStill(raw.stills?.[n.id])).map((n) => [n.id, raw.stills[n.id]]),
  );
  o.positions = Object.fromEntries(
    p.nodes
      .filter((n) =>
        ['x', 'y'].every(
          (k) => Number.isFinite(raw.positions?.[n.id]?.[k]) && Math.abs(raw.positions[n.id][k]) < 1000000,
        ),
      )
      .map((n) => [n.id, { x: raw.positions[n.id].x, y: raw.positions[n.id].y }]),
  );
  const flow = WorkflowPack.clean(raw.flow);
  if (flow) o.flow = flow;
  return o;
}
function pack() {
  return {
    project,
    source: book.source,
    sources: book.sources,
    positions: book.positions,
    ...(book.flow ? { flow: WorkflowPack.clean(book.flow) } : {}),
    art: book.art,
    stills: stillMap(),
  };
}
async function library() {
  modal(
    '我的项目',
    `<div class="row projTools">${button('newFlow', '新建画布', 'box', 'primary')}${button('new', '空白剧本', 'plus', 'outlineBtn')}${button('import', '导入剧本', 'magic', 'aiBtn')}${button('upload', '打开工程', 'folder', 'outlineBtn')}</div>
 <div class="seriesLaunch"><span class="avThumb avLan"></span><div><b>第七秒 · 数字人版</b><small>用已绑定的林岚试演新副本</small></div>${button('lanStory', '立即试演', 'play', 'outlineBtn')}</div>
 <div class="seriesLaunch"><span class="still rain"></span><div><b>第七秒 · 多线版</b><small>体验多支线与跨章隐藏场景</small></div>${button('routeSample', '新建副本', 'branch', 'outlineBtn')}</div>
 <div class="libBlock"><b>本机草稿</b><div id="localList">正在读取…</div></div>${apiStatus ? '<div class="libBlock"><b>服务端项目</b><div id="remoteList"></div></div>' : ''}
 <details class="libBlock"><summary>从内置剧本开始</summary>${[directorCut(), ...samples].map((p, i) => actionRow('starter', 'film', p.title + (i === 1 ? ' · 完整分支' : ''), p.setup, `data-index="${i}"`)).join('')}</details>`,
  );
  const local = $('#localList'),
    remote = $('#remoteList');
  const list = async () => {
    try {
      const all = await Vault.list();
      local.innerHTML =
        all
          .map(
            (a) =>
              `<div class="libLine">${actionRow('localOpen', 'script', a.title, (a.key === book.key ? '当前项目　' : '') + fmt(a.updatedAt), `data-key="${esc(a.key)}"`)}${a.key === book.key ? '' : glyph('forget', 'trash', '删除草稿与本机版本', 'trash', `data-key="${esc(a.key)}"`)}</div>`,
          )
          .join('') || '暂无草稿';
    } catch {
      local.textContent = '本机存储不可用，请导出备份。';
    }
  };
  const web = async () => {
    if (!remote) return;
    try {
      const all = (await Vault.api('/api/projects')).projects;
      remote.innerHTML =
        all
          .map((a) =>
            actionRow(
              'serverOpen',
              'folder',
              a.title,
              'V' + a.revision + '　' + fmt(a.updatedAt),
              `data-key="${esc(a.id)}"`,
            ),
          )
          .join('') || '<p>在版本面板中保存到本机服务。</p>';
    } catch (e) {
      remote.textContent = e.message;
    }
  };
  await Promise.all([list(), web()]);
}
async function versions() {
  modal(
    '版本历史',
    `<p>草稿自动保存在此浏览器。手动保存的本机版本最多保留 30 份，点选任一版本可以作为副本打开。</p><div class="row">${button('snapshot', '保存本机版本', 'plus', 'primary')}${apiStatus ? button('push', '保存到服务端', 'upload', 'outlineBtn') : ''}${button('duplicate', '创建副本', 'copy', 'outlineBtn')}</div>
 <div class="libBlock"><b>本机版本</b><div id="localHistory"></div></div>${apiStatus && book.serverId ? '<div class="libBlock"><b>服务端版本</b><div id="webHistory"></div></div>' : ''}`,
  );
  const lines = (all, cmd) =>
    all
      .map((a) =>
        actionRow(
          cmd,
          'clock',
          a.title,
          (cmd === 'webVersion' ? 'V' + a.revision + '　' : '') + fmt(a.updatedAt) + '　作为副本打开',
          `data-index="${a.revision}"`,
        ),
      )
      .join('') || '<p>还没有手动保存的版本。</p>';
  const here = $('#localHistory'),
    web = $('#webHistory');
  await Promise.all([
    Vault.versions(book.key)
      .then((a) => (here.innerHTML = lines(a, 'localVersion')))
      .catch(() => (here.textContent = '浏览器存储不可用。')),
    web
      ? Vault.api('/api/projects/' + book.serverId + '/versions')
          .then((a) => (web.innerHTML = lines(a.versions, 'webVersion')))
          .catch((e) => (web.textContent = e.message))
      : null,
  ]);
}
async function pushVersion() {
  if (saving) return;
  const doc = book,
    id = doc.serverId;
  try {
    saving = true;
    const a = await Vault.api('/api/projects' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', {
      ...pack(),
      revision: doc.revision,
    });
    doc.serverId = a.id;
    doc.revision = a.revision;
    if (doc === book) {
      persist();
      if ($('#localHistory') && dialog.open) await versions();
      else message('已保存服务端版本 V' + a.revision);
    } else await Vault.save(doc);
  } finally {
    saving = false;
  }
}
function emitFile(data, ext, type) {
  const url = URL.createObjectURL(new Blob([data], { type })),
    link = document.createElement('a');
  link.href = url;
  link.download = project.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function outputs() {
  const has = project.actions.some((a) => clips.has(actionKey(project, a)));
  modal(
    '导出',
    `<div class="libBlock">${actionRow('audiencePreview', 'expand', '新窗口玩家全屏页 · 独立预览', '在新标签页打开 ?view=play 独立玩家试玩页面，与画布「试演」中的玩家视角一致。')}
 ${actionRow('player', 'play', '独立试玩页 · HTML', '本地分支模式，保留章节、条件和存档。无需联网，不调用模型。视频节点静音播放，嵌入的原文件及音轨可被提取。')}
 ${AvatarStudio.known() ? '<label class="include"><input type="checkbox" id="withAvatar">包含主演、各场出场角色和骨骼动画（接收者可提取模型）</label>' : ''}
 ${has ? '<label class="include"><input type="checkbox" id="withClips">同时嵌入动作样片</label>' : ''}
 ${actionRow('projectJSON', 'folder', '工程备份 · JSON', '含原稿、分镜、画布布局和动作定义，可重新导入。')}
 ${actionRow('json', 'guide', '运行时数据 · JSON', '为数字人接入和外部引擎导出剧情数据。')}</div><p>工程文件不含原始角色照片、模型、视频、对话记录、密钥和历史版本。试玩页内的剧情数据可被读取。</p>`,
  );
}
async function player() {
  if (!project.nodes.length) throw Error('请先在章节中添加节点，再导出试玩页。');
  const actionClips = Object.create(null);
  let atlas = '', usedBytes = 0;
  if (isFilm()) {
    const box = document.createElement('div');
    box.className = 'still face';
    document.body.append(box);
    atlas = getComputedStyle(box, '::after').backgroundImage.slice(5, -2);
    box.remove();
  }
  if ($('#withClips')?.checked) {
    const files = project.actions
      .map((a) => [a.id, clips.get(actionKey(project, a))?.file])
      .filter((a) => a[1]);
    usedBytes = files.reduce((s, a) => s + a[1].size, 0);
    if (usedBytes > 80000000) throw Error('嵌入视频合计请控制在 80 MB 内。');
    for (const [id, f] of files)
      actionClips[id] = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(f);
      });
  }
  const avatar = $('#withAvatar')?.checked ? await AvatarStudio.offlineAvatar() : null;
  const guests = new Map();
  const direction = project.nodes.map((n) => SceneDirection.read(n)).filter(Boolean);
  if (avatar) {
    let total = avatar.bytes.length;
    for (const d of [...direction,...project.nodes.flatMap(n=>n.pages||[])]) {
      if (!d.key || (d.driver || d.key) === project.actorId || guests.has(d.key)) continue;
      const actor = await AvatarStudio.offlineAvatar(d.key);
      total += actor.bytes.length;
      if (total > 224000000) throw Error('离线角色过大，请减少嵌入模型或直接使用玩家视角。');
      guests.set(d.key, actor);
    }
  }
  const videos = project.nodes.some((n) => n.kind === 'video') ? await VideoLibrary.exportVideos(project, usedBytes) : {};
  let html = FilmPlayer.html(project, { atlas, actionClips, videos, stills: stillMap(), avatar, direction, guests });
  if (avatar)
    html = html.replace(
      /<script[ >]/i,
      (tag) => '<scr' + 'ipt>' + $('#avatarRuntime').textContent + '</scr' + 'ipt>' + tag,
    );
  emitFile(html, '-试玩.html', 'text/html;charset=utf-8');
  dialog.close();
}
$('#upload').onchange = async (e) => {
  try {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) throw Error('工程文件超过 8 MB。');
    const o = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
    finishOpen(safeDoc(o));
  } catch (e) {
    showError('无法打开工程。' + e.message);
  } finally {
    $('#upload').value = '';
  }
};
function editInfo(fresh = false) {
  const p = fresh ? { title: '未命名作品', actor: '主角', actorId: 'lead', setup: '故事开始了。' } : project;
  form(
    fresh ? '新建项目' : '作品与角色',
    field('title', '作品名称', p.title) +
      `<div class="two">${field('actor', '角色显示名', p.actor)}${field('actorId', '数字人 ID', p.actorId)}</div>` +
      field('setup', '故事背景', p.setup, true, 1500),
    (v) => {
      if (fresh) {
        const next = {
          version: 1,
          ...v,
          actions: copy(project.actions),
          nodes: [
            {
              id: 'start',
              name: '开场',
              line: '在这里写下第一句台词。',
              pose: '桌前',
              ending: true,
              branches: [],
            },
          ],
        };
        setSeason(next);
        const err = checkProject(next);
        if (err.length) return showError(err[0]);
        finishOpen(makeBook(next));
      } else {
        const next = { ...project, ...v };
        commit(next);
      }
    },
    fresh ? '创建项目' : '保存',
  );
}
function help() {
  modal(
    '映场使用指南',
    `<div class="guideStart">
    ${button('import', '导入自己的剧本', 'upload', 'outlineBtn')}<small>粘贴或上传剧本，预览分章和分支。创建新项目不会覆盖当前作品。</small>
    ${button('liveConfig', liveModel ? '检查 AI 设置' : '接入 AI', 'magic', 'outlineBtn')}<small>自由对话可以追问。开放即兴还能影响关系。接入前可用示例台词试走分支。</small>
    ${button('motion', '准备动作', 'motion', 'outlineBtn')}<small>添加可复用的通用动作，AI 会按台词自动挑选。改变剧情的动作请在分支上绑定。</small>
    ${button('playhere', '从这场试演', 'play', 'primary')}<small>试着说一句没写进剧本的话。查看试演记录，把满意的即兴回应写回剧情图。</small>
    </div><details class="libBlock"><summary>更多操作与快捷键</summary><b>剧本与场景</b><p>支持粘贴或上传 TXT、Markdown、DOCX、Fountain、FDX。原稿中写「选择：等车 → 上车」并设置对应场名，即可本地拆分。模型编排由你在导入页主动发送。</p>
 <b>分章与即兴</b><p>点击章名聚焦本章。章内场景并列，卡片下方可跳至其他章节。场景属性里可以编辑角色目标、已知事实和对话自由度。开放即兴时，还能指定留在本场时可用的小动作。</p><b>画布与分支</b><p>全剧视图可手动拖动场景，点「按章排列」恢复自动布局。拖动输出圆点到另一场景可连线。滚轮缩放，按 F 适应当前画布。点连线上的意图修改回应、表情和动作。点击「章内支线」可以从一场戏分出不同经历，并设置汇合点、到访条件和独立结局。添加分支时可选择已有场景，让多条路径汇合。撤销 Ctrl + Z，重做 Ctrl + Shift + Z。</p>
 <b>排演与导出</b><p>场景预览图上的播放键可从当前场景试演。默认按关键词匹配，接入数字人后可调用语义识别。动作成功结束才推进。Ctrl + S 保存本机版本，导出工程用于迁移。</p>
 <small>${external ? '已挂载数字人接口' : '尚未挂载数字人 · 当前为分镜预演'}　·　${apiStatus?.ready ? '服务端模型已配置' : apiStatus ? '本机服务可用' : '单文件模式'}</small></details>`,
  );
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cmd]');
  if (!b || b.disabled || (blockClick && b.closest('#space'))) return;
  const cmd = b.dataset.cmd,
    i = Number(b.dataset.index),
    key = b.dataset.key;
  if (job && !['cancel', 'logs', 'live'].includes(cmd)) return;
  if (!['logs', 'live', 'tts'].includes(cmd)) stopDictation?.();
  if (b.closest('.guideStart')) dialog.close();
  if (cmd === 'motion' && tab === 'motion') return;
  if (
    changedDraft() &&
    ['info', 'versions', 'output', 'library', 'chapters', 'variables', 'import', 'routeSample'].includes(cmd)
  )
    return message('请先保存动作，或放弃草稿。');
  const m = tab === 'motion',
    list = draft?.actions;
  try {
    switch (cmd) {
      default:
        seasonClick(cmd, i);
        break;
      case 'newFlow':
        if (changedDraft()) return message('请先保存动作，或放弃草稿。');
        dialog.close();
        Workflow.create();
        break;
      case 'flow':
        if (!changedDraft()) Workflow.enter(key);
        else message('请先保存动作，或放弃草稿。');
        break;
      case 'routes':
        openRoutes(active);
        break;
      case 'routeSample': {
        const stayInFlow = tab === 'flow';
        finishOpen(makeBook(samples[3], '', {}, true));
        if (stayInFlow) Workflow.enter();
        else openRoutes(0);
        break;
      }
      case 'lanStory':
        AvatarStudio.sample();
        break;
      case 'sideChoice':
        if (tab === 'stage' && activeDetour(nowNode()) && !job)
          perform(e.target.closest('button').textContent.trim());
        break;
      case 'returnStory':
        returnStory();
        break;
      case 'avatars':
      case 'script':
      case 'stage':
      case 'motion':
        if (tab !== cmd) switchPage(cmd);
        break;
      case 'playhere':
        switchPage('stage', active);
        break;
      case 'here':
        if (book.flow?.story) {
          const target = project.nodes[authoredStageIndex()];
          if (target) (book.flow.board ??= {}).edit = target.id;
          Workflow.enter();
        } else switchPage('script', authoredStageIndex());
        break;
      case 'stagePicture':
        active = authoredStageIndex();
        assetDialog();
        break;
      case 'picture':
        assetDialog();
        break;
      case 'chooseImage':
        $('#imageFile').click();
        break;
      case 'removeImage': {
        remember();
        const s = stillMap();
        delete s[cur().id];
        book.stills = s;
        persist();
        dialog.close();
        render();
        break;
      }
      case 'info':
        editInfo();
        break;
      case 'new':
        editInfo(true);
        break;
      case 'pose':
        form(
          '身体姿态',
          field('pose', '当前场景姿态', cur().pose) + '<small>请确保与相连动作的起止姿态一致。</small>',
          (v) => {
            const p = copy(project);
            p.nodes[active].pose = v.pose;
            commit(p);
          },
        );
        break;
      case 'backward':
        backtrack();
        break;
      case 'forward':
        backtrack(true);
        break;
      case 'library':
        await library();
        break;
      case 'help':
        help();
        break;
      case 'import': {
        dialog.className = '';
        Importer.open({
          actions: project.actions,
          server: apiStatus,
          apply: (p, src, parts) => {
            openBook(makeBook(p, src, parts || {}));
            message('已创建新项目，原稿已一并保存');
            return true;
          },
        });
        break;
      }
      case 'close':
        dialog.close();
        break;
      case 'output':
        outputs();
        break;
      case 'projectJSON':
        emitFile(JSON.stringify(pack()), '-工程.json', 'application/json');
        dialog.close();
        break;
      case 'json':
        download(project, '运行时');
        dialog.close();
        break;
      case 'textOut':
        emitFile($('#rawText').textContent, '.txt', 'text/plain;charset=utf-8');
        break;
      case 'audiencePreview': {
        const ai = liveModel?.bookKey === book.key ? liveModel.type : '';
        sessionStorage.setItem('play:' + book.key, ai);
        const url = new URL(location.href);
        url.search = new URLSearchParams({ view: 'play', project: book.key });
        if (ai) url.searchParams.set('ai', ai);
        const win = window.open('about:blank', '_blank');
        if (!win || win.closed) {
          await Vault.save(book);
          dialog.close();
          message('请允许弹窗，或直接点击画布顶部「试演」切换玩家视角');
          break;
        }
        if (ai !== 'direct') win.opener = null;
        try {
          await Vault.save(book);
          if (ai === 'direct') connectPlayer(win, liveModel);
          if (!win.closed) win.location.replace(url.href);
        } catch {
          try {
            win.close();
          } catch {}
        }
        dialog.close();
        break;
      }
      case 'player':
        b.disabled = true;
        try {
          await player();
        } finally {
          b.disabled = false;
        }
        break;
      case 'upload':
        $('#upload').click();
        break;
      case 'starter': {
        const stayInFlow = tab === 'flow';
        finishOpen(makeBook([directorCut(), ...samples][i], '', {}, i !== 2));
        if (stayInFlow) Workflow.enter();
        break;
      }
      case 'localOpen':
        if (key === book.key) dialog.close();
        else finishOpen(await Vault.load(key));
        break;
      case 'serverOpen': {
        const o = await Vault.api('/api/projects/' + key);
        finishOpen({ ...safeDoc(o), serverId: o.id, revision: o.revision });
        break;
      }
      case 'forget':
        if (confirm('确定删除这份本机草稿及其本机历史版本？')) {
          await Vault.remove(key);
          await library();
        }
        break;
      case 'versions':
        await versions();
        break;
      case 'snapshot':
        await Vault.checkpoint(copy(book));
        await versions();
        break;
      case 'push':
        b.disabled = true;
        try {
          await pushVersion();
        } finally {
          b.disabled = false;
        }
        break;
      case 'duplicate':
      case 'webVersion':
      case 'localVersion': {
        const old =
          cmd === 'duplicate'
            ? book
            : cmd === 'webVersion'
              ? await Vault.api('/api/projects/' + book.serverId + '/versions/' + i)
              : await Vault.version(book.key, i);
        const copyDoc = safeDoc(old);
        if (copyDoc.flow && cmd !== 'webVersion' && old.flow?.photo) copyDoc.flow.photo = old.flow.photo;
        copyDoc.project.title = copyDoc.project.title.slice(0, 290) + ' · 副本';
        finishOpen(copyDoc);
        break;
      }
      case 'foldChapter':
      case 'toggleChapters':
        toggleGroup(i);
        break;
      case 'moreLinks':
        modal(project.nodes[i].name + ' · 跨章连接', relatedScenes(i, true));
        break;
      case 'jumpScene':
        if (dialog.open) dialog.close();
        query = '';
        selectScene(i, true);
        if (tiny()) {
          foldRight = true;
          paneState();
        }
        break;
      case 'edgeGroup':
        edgeChoices(Number(b.dataset.from), i);
        break;
      case 'scenes':
      case 'src':
        leftMode = cmd;
        drawOutline();
        break;
      case 'select':
        selectScene(i, !!b.closest('#outline'));
        break;
      case 'edge':
        if (dialog.open) dialog.close();
        selectScene(Number(b.dataset.from), false);
        editBranch(i);
        break;
      case 'node':
      case 'branch':
        editBranch(i, cmd === 'node');
        break;
      case 'deleteBranch':
        removePart(i);
        break;
      case 'deleteNode':
        removePart(null);
        break;
      case 'left':
      case 'right':
      case 'collapse':
        if (cmd === 'left') {
          foldLeft = !foldLeft;
          if (tiny()) foldRight = true;
        }
        if (cmd === 'right') {
          foldRight = !foldRight;
          if (tiny()) foldLeft = true;
        }
        if (cmd === 'collapse') {
          if (tiny()) foldRight = true;
          if (compact()) foldLeft = true;
        }
        paneState();
        fit();
        break;
      case 'pointer':
      case 'grab':
        grab = cmd === 'grab';
        $('#space').classList.toggle('grabbing', grab);
        $('.zoomBar .sel').classList.remove('sel');
        b.classList.add('sel');
        break;
      case 'layout':
        remember();
        book.positions = {};
        view = null;
        render();
        persist();
        break;
      case 'fit':
        fit(true);
        break;
      case 'more':
        zoomBy(view.z * 1.15);
        break;
      case 'less':
        zoomBy(view.z / 1.15);
        break;
      case 'scale':
        zoomBy(1);
        break;
      case 'inspectRoute': {
        const jump = document.querySelector('[data-ujump]');
        if (!jump || !project.nodes[i]) break;
        dialog.close();
        jump.value = project.nodes[i].id;
        jump.dispatchEvent(new Event('change', { bubbles: true }));
        break;
      }
      case 'validate': {
        const errs = checkProject(project);
        modal(
          '剧情检查',
          `<p>${project.nodes.length} 个节点 · ${count()} 条节点连线</p>${errs.length ? esc(errs.join(" ")) : pathSummary()}`,
        );
        bindRouteReport();
        break;
      }
      case 'storyline':
        openStoryline();
        break;
      case 'jumpStoryline':
        jumpStoryline(e.target.closest('button')?.dataset.node);
        break;
      case 'discard':
        draft = null;
        switchPage('script');
        break;
      case 'apply': {
        const errs = checkProject(draft);
        if (errs.length) {
          showActionErrors(errs);
          break;
        }
        remember();
        recentActionId = draft.actions[selected]?.id || '';
        clipSession.apply(draft);
        project = draft;
        draft = null;
        persist();
        switchPage('script');
        message('已保存动作库');
        break;
      }
      case 'choose':
        selected = i;
        editPage();
        window.scrollTo(0, 0);
        break;
      case 'remove':
        if (bindings.get(list[selected])?.length) return message('请先在使用它的分支或即兴场景中解除绑定。');
        if (confirm('从动作库移除这个动作？')) {
          list.splice(selected, 1);
          selected = Math.max(0, selected - 1);
          editPage();
        }
        break;
      case 'catalog':
        catalogDialog();
        break;
      case 'create':
        list.push({
          id: keyId('act'),
          label: '新动作',
          from: cur()?.pose || '桌前',
          to: cur()?.pose || '桌前',
          use: 'gesture',
          shot: 'face',
          ms: 1200,
        });
        selected = list.length - 1;
        editPage();
        $('.editorForm [data-bind$=".label"]')?.select();
        break;

      case 'attach':
        $('#clipInput').click();
        break;
      case 'detach': {
        clipSession.set(list[selected], null);
        tidyClips();
        showClipEditor();
        break;
      }
      case 'exportlog':
        download({ title: project.title, actor: project.actorId, rounds: historyList }, '排演记录');
        break;
      case 'focus':
        focusMode = !focusMode;
        document.body.classList.remove('hudHidden');
        render();
        break;
      case 'stageMode': {
        const mode = b.dataset.mode;
        theaterInspector = mode ? mode === 'inspector' : !theaterInspector;
        document.body.classList.remove('hudHidden');
        document.body.classList.toggle('theaterMonitor', tab === 'stage' && focusMode && theaterInspector && !audienceMode);
        document.querySelectorAll('.stageModePill [data-cmd=stageMode]').forEach((btn) => {
          btn.setAttribute('aria-pressed', String((btn.dataset.mode === 'inspector') === theaterInspector));
        });
        if (!audienceMode) monitor();
        refresh();
        break;
      }
      case 'hideHud': {
        const hidden = document.body.classList.toggle('hudHidden');
        b.setAttribute('aria-pressed', String(hidden));
        break;
      }
      case 'tts':
        if (!tts && !zhVoice()) return message('浏览器没有可用的本机中文语音，继续用字幕预演。');
        tts = !tts;
        if (tab==='stage' && nowNode().pages){stopPageVoice();refresh();break;}
        b.innerHTML = icon(tts ? 'audio' : 'mute') + sayMode();
        break;
      case 'prevPage':
      case 'nextPage':
        turnPage(cmd==='prevPage'?-1:1);
        break;
      case 'skipPages':
        if (!job && nowNode().pages?.length) {
          reader.seek(nowNode(), nowNode().pages.length - 1);
          if (nowNode().ending) refresh();
          else turnPage(1);
        }
        break;
      case 'toggleDialogue':
        playback.clear();
        dialoguePaused = !dialoguePaused;
        refresh();
        break;
      case 'try':
        if (!playback.automatic(nowNode()) && nowNode().branches[i]) perform(nowNode().branches[i].example, i);
        break;
      case 'cancel':
        cancel();
        break;
      case 'retryChoice':
      case 'undo':
        if (!historyList.length) return;
        {
          playback.clear();
          videoPosition = 0;
          // Bookkeeping runs between two visible beats. Undo the entire
          // sequence, including clamped and assigned values, in one step.
          do {
            const last = historyList.pop();
            index = runtimeProject().nodes.findIndex((n) => n.id === last.source);
            if (last.before) world = reconcileValues(last.before);
          } while (historyList.length && (cmd === 'retryChoice' ? playback.automatic(nowNode()) : playback.logic(nowNode())));
          reader.seek(nowNode(),(nowNode().pages?.length||1)-1);
          dialoguePaused = playback.automatic(nowNode());
          displayed = historyList.findLast((x) => x.status === 'completed') || null;
          refresh();
        }
        break;
      case 'reset':
        reset();
        index = stageIndex;
        refresh();
        break;
      case 'logs':
      case 'live':
        sub = cmd;
        monitor();
        if (job) lock();
        break;
      case 'replay':
        {
          const a = historyList.at(-1);
          if (a?.line && a.status === 'completed') perform(null, null, a);
          else message('本轮未完成，可以直接重试。');
        }
        break;
    }
  } catch (err) {
    showError(err.message || '未能完成操作。');
  }
});
document.addEventListener('input', bindInput);
document.addEventListener('keydown', async (e) => {
  if (dialog.open || job) return;
  if (tab === 'stage' && (audienceMode || (flowTheater() && !theaterInspector)) && /^[1-9]$/.test(e.key) && !e.isComposing && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !e.target.closest('input,textarea,select,[contenteditable]')) {
    const choice = document.querySelector('#console [data-shortcut="' + e.key + '"]');
    if (choice?.offsetWidth) {
      e.preventDefault();
      choice.click();
      return;
    }
  }
  if (tab === 'stage' && flowTheater() && e.key.toLowerCase() === 'i' && !e.isComposing && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !e.target.closest('input,textarea,select,[contenteditable]')) {
    e.preventDefault();
    document.querySelector('.stageModePill [data-cmd=stageMode][data-mode="' + (theaterInspector ? 'player' : 'inspector') + '"]')?.click();
    return;
  }
  if (tab === 'stage' && (audienceMode || focusMode) && e.key.toLowerCase() === 'h' && !e.isComposing && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && !e.target.closest('input,textarea,select,[contenteditable]')) {
    e.preventDefault();
    document.body.classList.toggle('hudHidden');
    return;
  }
  if (tab === 'stage' && nowNode().pages && reader.key(e)) { const delta = reader.key(e); e.preventDefault(); turnPage(delta); return; }
  if (e.key === 'Escape' && focusMode && !AvatarStudio.playerMode && !audienceMode) {
    if (book.flow?.story) {
      if (theaterInspector) document.querySelector('.stageModePill [data-cmd=stageMode][data-mode="player"]')?.click();
      return;
    }
    focusMode = false;
    render();
    return;
  }
  if (tab !== 'script') return;
  const key = e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && key === 's') {
    e.preventDefault();
    try {
      await Vault.checkpoint(copy(book));
      message('已保存本机版本');
    } catch {
      message('无法保存版本，请导出工程。');
    }
    return;
  }
  if (e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (ctrl && ['z', 'y'].includes(key)) {
    e.preventDefault();
    backtrack(key === 'y' || e.shiftKey);
  }
  if (!ctrl && key === 'f') fit(true);
  if (e.key === 'Escape') $('#shadePane').click();
});
let prevWidth = innerWidth;
window.addEventListener('resize', () => {
  if (!book) return;
  if (prevWidth > 1190 !== innerWidth > 1190) foldLeft = compact();
  if (prevWidth > 940 !== innerWidth > 940) foldRight = tiny();
  const flip = prevWidth > 700 !== innerWidth > 700;
  prevWidth = innerWidth;
  if (tab === 'script') {
    paneState();
    if (flip) paint();
    fit();
  }
});
window.addEventListener('pagehide', () => {
  clearQte();
  clearTimeout(dialogueTimer);
  if (job?.phase === 'video') cancel();
});
window.addEventListener('beforeunload', (e) => {
  if (!audienceMode && !AvatarStudio.playerMode && (changedDraft() || saving || !stored)) {
    e.preventDefault();
    e.returnValue = '';
  }
});
if (window.speechSynthesis) window.speechSynthesis.getVoices();
boot().then(() => {
  const dest = new URLSearchParams(location.search).get('view');
  if (dest === 'avatars') switchPage('avatars');
  if (dest === 'performance') AvatarStudio.sample();
});
