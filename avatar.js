'use strict';
const AvatarStudio = (() => {
  const LAN = 'yc_lan_tripo',
    names = {
      nod_soft: '轻轻点头',
      shake_soft: '缓缓摇头',
      look_down: '低头沉思',
      look_side: '转头看向窗外',
      wave: '抬手招呼',
      wave_soft: '轻轻招手',
      idle: '待机呼吸',
      tap_twice: '轻敲两下',
    };
  const labels = {
    company: '自研 3DGS',
    tripo: 'Tripo',
    meshy: 'Meshy',
    manual: 'Tripo 网页',
    local: '本机导入',
  };
  const studioURL = 'https://studio.tripo3d.ai/workspace/generate';
  const demo = () => ({
    key: LAN,
    name: '林岚',
    format: 'glb',
    provider: 'tripo',
    sample: true,
    status: 'ready',
    clips: [],
  });
  let pageState,
    performanceView,
    dbPromise,
    retained,
    pollTimer,
    checking = false;
  const playerMode = new URLSearchParams(location.search).get('view') === 'cast';
  const cache = new Map(),
    ephemeral = new Map();
  const isCapture = (id) => typeof id === 'string' && /^capture_[A-Za-z0-9_-]{1,48}$/.test(id);
  const captures = () =>
    typeof book !== 'undefined' && Array.isArray(book?.flow?.custom) ? book.flow.custom : [];
  // Project-specific tracks belong to the book, never to the shared actor library.
  function libraryAsset(a) {
    if (!a.clips?.some((c) => isCapture(c.id))) return a;
    return { ...a, clips: a.clips.filter((c) => !isCapture(c.id)) };
  }
  function openDB() {
    return (dbPromise ||= new Promise((ok, no) => {
      const req = indexedDB.open('ying-avatars-1', 1);
      req.onupgradeneeded = () => {
        for (const k of ['assets', 'files']) req.result.createObjectStore(k);
      };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => no(req.error);
    }));
  }
  async function storage(storeName, op, key, value) {
    const db = await openDB();
    return new Promise((ok, no) => {
      const t = db.transaction(storeName, ['get', 'getAll'].includes(op) ? 'readonly' : 'readwrite'),
        s = t.objectStore(storeName);
      const req = op === 'put' ? s.put(value, key) : op === 'getAll' ? s.getAll() : s[op](key);
      t.oncomplete = () => ok(req.result);
      t.onabort = () => no(t.error);
      t.onerror = () => no(t.error);
    });
  }
  async function save(a, blob) {
    a = libraryAsset(a);
    cache.set(a.key, a);
    try {
      if (blob) {
        await storage('files', 'put', a.key, blob);
        ephemeral.delete(a.key);
      }
      await storage('assets', 'put', a.key, a);
    } catch {
      if (blob) ephemeral.set(a.key, blob);
      message('本机存储不可用，当前资产仅在本页保留，请下载备份。');
    }
  }
  async function bytesFor(a) {
    if (a.sample) {
      const raw = document.getElementById('lanModel').textContent.trim();
      if (!raw) throw Error('当前构建缺少林岚模型。');
      return Uint8Array.fromBase64
        ? Uint8Array.fromBase64(raw).buffer
        : Uint8Array.from(atob(raw), (x) => x.charCodeAt(0)).buffer;
    }
    const blob = ephemeral.get(a.key) || (await storage('files', 'get', a.key));
    if (!blob) throw Error('未在当前浏览器找到模型，请重新导入。');
    return blob.arrayBuffer();
  }
  const makeKey = () => 'av_' + uid().replace(/-/g, '');
  const activeKey = (a) => a.driverId || a.key;
  const getAsset = async (key) =>
    key === LAN ? demo() : cache.get(key) || (await storage('assets', 'get', key).catch(() => null));
  const known = (key = project.actorId) =>
    key === LAN ||
    key.startsWith('av_') ||
    [...cache.values()].some((a) => a.driverId === key && a.status === 'ready');
  const titleFor = (c) => (Object.hasOwn(names, c.name) ? names[c.name] : c.name);
  const clipId = (a, c, i) =>
    a.sample || Object.hasOwn(names, c.name) || isCapture(c.name) ? c.name : 'yc_' + a.key.slice(-10) + '_' + i;
  function asClips(a, data, custom = captures()) {
    const format = data.format || a.format;
    if ((format && format !== 'glb') || !Array.isArray(data.clips)) return [];
    const titles = new Map(
      (Array.isArray(custom) ? custom : [])
        .filter((c) => isCapture(c?.id) && typeof c.label === 'string' && c.label.trim())
        .map((c) => [c.id, c.label.trim().slice(0, 120)]),
    );
    return data.clips.map((c, i) => {
      const id = clipId(a, c, i);
      if (!isCapture(id)) return { ...c, id, label: titleFor(c) };
      const title = titles.get(id) || c.title || c.label || '提取的头部动作';
      return { ...c, id, title, label: title };
    });
  }
  function cast(p, a) {
    // A local capture stays in book.flow when an incompatible actor is cast.
    // Remove unavailable candidates before the live model can select them.
    const supportsCaptures = a.format === 'glb' && a.compatible !== false;
    const replaced = new Set(
      p.actions
        .filter((x) =>
          isCapture(x.id)
            ? !supportsCaptures
            : /^yc_[0-9a-f]{10}_\d+$/.test(x.id) && !a.clips?.some((c) => c.id === x.id),
        )
        .map((x) => x.id),
    );
    if (replaced.size) {
      const inUse = p.nodes.some(
        (n) => n.branches.some((b) => replaced.has(b.actionId)) || n.gestures?.some((id) => replaced.has(id)),
      );
      if (inUse) throw Error('新演员不支持剧本已绑定的动作。请先更换动作绑定，或选择兼容的角色。');
      p.actions = p.actions.filter((x) => !replaced.has(x.id));
    }
    p.actor = a.name;
    p.actorId = activeKey(a);
    for (const c of a.clips || []) {
      if (isCapture(c.id) && !supportsCaptures) continue;
      if (p.actions.some((x) => x.id === c.id)) continue;
      p.actions.push({
        id: c.id,
        label: c.label.slice(0, 120),
        shot: 'face',
        from: p.nodes[0].pose,
        to: p.nodes[0].pose,
        ms: Math.max(300, Math.min(12000, c.ms)),
        use: 'gesture',
      });
    }
  }

  async function resolveActor(key) {
    if (key === LAN) return retained || demo();
    const found = [...cache.values()].find((a) => activeKey(a) === key);
    if (found) return found;
    if (key.startsWith('av_')) return getAsset(key);
    const list = await storage('assets', 'getAll').catch(() => []);
    const match = list.find((a) => a.driverId === key);
    if (match) cache.set(match.key, match);
    return match;
  }
  async function offlineAvatar(key = project.actorId) {
    const custom = captures();
    const a = await resolveActor(key);
    if (!a || a.status !== 'ready') throw Error('无法读取本机演员模型，请先在数字人页预览。');
    const bytes = await bytesFor(a);
    const format = YingViewer.inspect(bytes, a.format);
    const base = a.clips?.length ? a.clips : a.sample ? sampleClips() : [];
    const tracks = format === 'glb' ? base.filter((c) => !isCapture(c.id)) : [];
    const motion = format === 'glb' && a.compatible !== false ? custom.slice(0, 74) : [];
    return {
      format,
      bytes: (await toData(new Blob([bytes]))).split(',')[1],
      clips: [
        ...tracks.map(({ id, name }) => ({ id, name })),
        ...motion.filter((c) => isCapture(c?.id)).map(({ id }) => ({ id, name: id })),
      ],
      custom: motion,
      room: document.getElementById('lanRoom').textContent.trim(),
    };
  }
  function sampleClips() {
    return ['nod_soft', 'shake_soft', 'look_down', 'look_side', 'wave_soft'].map((id, i) => ({
      id,
      name: id,
      label: names[id],
      ms: [1500, 2000, 2500, 2000, 2800][i],
    }));
  }
  function playerControls() {
    return (
      button('avatars', '重新选角', 'user', 'edge') +
      button('liveConfig', liveModel ? 'AI 已启用' : '接入 AI', 'magic', 'edge')
    );
  }
  function beginPlayer(a) {
    const p = copy(samples[3]);
    p.title = '第七秒';
    const role = a.name;
    cast(p, a);
    p.actor = '姐姐 · ' + role;
    p.setup = p.setup.replaceAll('林岚', () => role);
    for (const n of p.nodes) {
      for (const k of ['line', 'goal', 'facts']) if (n[k]) n[k] = n[k].replaceAll('林岚', () => role);
      for (const b of n.branches)
        for (const k of ['line', 'example']) b[k] = b[k].replaceAll('林岚', () => role);
    }
    applyCues(p, a);
    const cfg = liveModel,
      doc = makeBook(p, '', {}, true);
    openBook(doc);
    if (cfg) liveModel = { ...cfg, bookKey: doc.key };
    switchPage('stage');
  }
  function applyCues(p, a) {
    const cues = {
      photo: 'look_down',
      slow: 'nod_soft',
      insist: 'shake_soft',
      answer: 'look_side',
      recall: 'nod_soft',
      tomorrow_only: 'shake_soft',
      notice: 'look_down',
      unfold: 'look_down',
      awake: 'nod_soft',
      rest: 'look_side',
      sit: 'nod_soft',
      child: 'look_side',
      silence: 'look_down',
      ask: 'look_side',
      portrait: 'nod_soft',
      hug: 'nod_soft',
      voice: 'look_side',
      sister: 'nod_soft',
      seven: 'wave_soft',
    };
    for (const n of p.nodes)
      for (const b of n.branches)
        if (!b.actionId && Object.hasOwn(cues, b.id)) {
          const c = a.clips?.find((x) => x.name === cues[b.id]);
          if (c) b.actionId = c.id;
        }
  }

  function sample() {
    if (job || changedDraft()) return message('请先结束试演或保存动作。');
    if (dialog.open) dialog.close();
    if (project.actorId === LAN && project.title === '第七秒 · 数字人版') return switchPage('stage');
    const a = demo(),
      p = copy(samples[3]);
    a.clips = sampleClips();
    p.title = '第七秒 · 数字人版';
    cast(p, a);
    applyCues(p, a);
    openBook(makeBook(p, '', {}, true));
    switchPage('stage');
  }
  function mountStage(key = project.actorId) {
    const section = $('.stage'),
      host = $('#avatarStage');
    if (!host || !known(key)) return;
    const custom = captures();
    const run = (performanceView = { host, key, clips: [], ended: false });
    section.classList.add('hasPerformer');
    run.ready = (async () => {
      const a = await resolveActor(key);
      if (run.ended) return false;
      if (!a || a.status !== 'ready') throw Error('本机缺少此数字人，请到数字人页导入。');
      const bytes = await bytesFor(a);
      if (run.ended) return false;
      const viewer = (run.viewer = YingViewer.mount(host, { stage: true }));
      const data = await viewer.load(bytes, a.format, a.format === 'glb' ? custom : []);
      if (run.ended) return false;
      run.clips = asClips(a, data, custom);
      if (!a.sample) {
        a.compatible = data.compatible;
        a.clips = run.clips.filter((c) => !isCapture(c.id));
      }
      run.format = data.format;
      run.loaded = true;
      section.classList.add('actorReady');
      syncStage();
      return true;
    })().catch((err) => {
      if (!run.ended) {
        run.failed = true;
        run.viewer?.dispose();
        run.viewer = null;
        section.classList.remove('hasPerformer');
        message('数字人加载失败，已保留分镜。' + err.message);
        syncStage();
      }
      return false;
    });
    return () => {
      run.ended = true;
      run.viewer?.dispose();
      if (performanceView === run) performanceView = null;
    };
  }
  function hasAction(a) {
    return !!a && !!performanceView?.clips.some((c) => c.id === a.id);
  }
  async function act(a, signal) {
    const run = performanceView;
    if (!run && isCapture(a.id)) throw Error('请先选择带兼容骨骼的 GLB 角色，再播放提取的动作。');
    if (!run) return wait(a.ms, signal);
    const loaded = await run.ready;
    if (signal.aborted) return false;
    const c = run.clips.find((c) => c.id === a.id);
    if (loaded && c) return run.viewer.play(c.name, signal);
    if (isCapture(a.id)) throw Error('当前角色无法播放这段头部动作。请检查角色骨骼或重新提取动作。');
    if (
      (known(run.key) && /^yc_[0-9a-f]{10}_\d+$/.test(a.id)) ||
      (run.key === LAN && Object.hasOwn(names, a.id))
    )
      throw Error('数字人动作未能载入。请检查本机资产后重试。');
    return wait(a.ms, signal);
  }
  function syncStage() {
    const run = performanceView;
    if (!run || run.ended || run.failed || !run.host.isConnected) return;
    const motion = job?.phase === 'motion',
      action = job?.record?.action;
    const acting =
      motion &&
      action &&
      hasAction(action) &&
      !clips.has(actionKey({ actorId: job.record.actor || project.actorId }, action));
    run.host.hidden = !!(motion && !acting);
    if (!run.host.hidden)
      $('.connected').innerHTML =
        '<i></i>' + (!run.loaded ? '正在载入角色' : run.format === 'glb' ? '三维角色' : '3DGS 预览');
    if (acting) $('.subtitle span').textContent = '角色动作';
  }
  const thumbnail = (a) =>
    a.sample
      ? '<span class="avThumb avLan"></span>'
      : a.thumb
        ? `<span class="avThumb"><img src="${esc(a.thumb)}" alt=""></span>`
        : `<span class="avThumb">${icon('user', 20)}</span>`;
  function downloadFile(blob, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  const tag = (a) => ({ glb: 'GLB', ply: '3DGS PLY', splat: '3DGS SPLAT', '3dgs': '3DGS' })[a.format] || '';
  const providerName = (a) =>
    a.provider === 'meshy' && a.kind === 'rig' ? 'Meshy 绑骨' : labels[a.provider] || '本机角色';
  const description = (a) => [providerName(a), tag(a)].filter(Boolean).join(' / ');
  const states = {
    queued: '排队中',
    running: '生成中',
    succeeded: '待取回',
    ready: '可用',
    failed: '生成失败',
    manual: '待导入',
    download: '待下载',
  };
  const current = (s) => s === pageState && s.el.isConnected;
  function rows(s) {
    if (!current(s)) return;
    const records = [demo(), ...[...cache.values()].sort((a, b) => b.time - a.time)];
    $('#avCount').textContent = records.length;
    $('#avCards').innerHTML = records
      .map(
        (
          a,
        ) => `<button type="button" data-av="select" data-id="${esc(a.key)}" class="avCard ${a.key === s.asset?.key ? 'selected' : ''}">
    ${thumbnail(a)}<span><b>${esc(a.name)}</b><small>${a.sample ? '内置角色 · GLB' : esc((a.previewFailed ? '预览失败' : states[a.status]) + ' · ' + (a.provider === 'meshy' ? description(a) : tag(a) || providerName(a)))}</small></span>${project.actorId === activeKey(a) ? '<em>出演中</em>' : ''}</button>`,
      )
      .join('');
  }
  function warn(s, t = '') {
    if (!current(s)) return;
    $('#avNotice').textContent = t;
    $('#avNotice').hidden = !t;
  }
  function showBusy(s, b) {
    s.busy = b;
    if (!current(s)) return;
    $('#avCreator').disabled = b;
    actionState(s);
  }
  function actionState(s) {
    if (!current(s)) return;
    const type = $('#avProvider').value;
    const enabled = s.providers.includes(type);
    const manual = type === 'tripo' && !enabled;
    const meshy = type === 'meshy';
    const thirdParty = type === 'company' ? '自研服务' : ' ' + labels[type];
    $('#avPolicy').textContent = manual
      ? '网页模式 · 保存后在 Tripo 上传照片、绑骨，再导入 GLB。'
      : meshy
        ? enabled
          ? '照片将发送到 Meshy 生成 GLB。可在创作画布继续绑骨，分两次计费。'
          : 'Meshy 尚未连接。请先查看接入说明，或导入已有 GLB。'
        : enabled
          ? type === 'company'
            ? '照片仅在提交时发往自研生成服务。'
            : '照片将在提交时发往 Tripo，可能消耗积分。'
          : '自研服务未连接。可以先预览照片或导入成品。';
    $('#avConnect').hidden = enabled || manual;
    $('#avAlternative').hidden = type !== 'company' || enabled;
    const alt = s.providers.includes('meshy') ? 'meshy' : 'tripo';
    $('#avAlternative').dataset.av = alt;
    $('#avAlternative').textContent = '用 ' + labels[alt] + ' 建模 →';
    $('#avConsentText').textContent = enabled
      ? '我有权使用这张照片，同意发送到' + thirdParty + '。'
      : '我已获得照片中人物的使用授权。';
    $('#avGenerate').disabled =
      s.busy || !s.image || !$('#avConsent').checked || !$('#avName').value.trim() || (!enabled && !manual);
    $('#avGenerate').innerHTML =
      icon('magic', 18) +
      (s.busy
        ? '正在提交…'
        : manual
          ? '保存并前往 Tripo'
          : type === 'company'
            ? '生成 3DGS 数字人'
            : '用 ' + labels[type] + ' 生成模型');
    $('#avName').disabled = s.busy;
  }
  function toData(blob) {
    return new Promise((ok, no) => {
      const reader = new FileReader();
      reader.onerror = () => no(Error('无法读取文件。'));
      reader.onload = () => ok(reader.result);
      reader.readAsDataURL(blob);
    });
  }
  async function picture(s, file) {
    if (!file || s.busy) return;
    const seq = ++s.pic;
    warn(s);
    clearImage(s);
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024)
      throw Error('请上传 5 MB 以内的 JPG 或 PNG 照片。');
    const img = await createImageBitmap(file).catch(() => null);
    if (!img || img.width * img.height > 40000000) {
      img?.close();
      throw Error('无法读取图片或像素过大，请换一张清晰的人像。');
    }
    const size = img.width + ' × ' + img.height;
    const shortEdge = Math.min(img.width, img.height);
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const k = Math.max(96 / img.width, 96 / img.height);
    canvas
      .getContext('2d')
      .drawImage(img, (96 - img.width * k) / 2, (96 - img.height * k) / 2, img.width * k, img.height * k);
    img.close();
    const image = await toData(file);
    if (!current(s) || seq !== s.pic) return;
    s.image = image;
    s.shortEdge = shortEdge;
    s.thumb = canvas.toDataURL('image/jpeg', 0.8);
    s.file = file;
    $('#avDrop').classList.add('withImage');
    $('#avPhoto').src = image;
    $('#avPhoto').hidden = false;
    $('#avRemove').hidden = false;
    $('#avPhotoInfo').textContent = size + ' · 点击更换';
    actionState(s);
  }
  function clearImage(s) {
    s.image = null;
    s.shortEdge = null;
    s.thumb = null;
    s.file = null;
    $('#avConsent').checked = false;
    $('#avDrop').classList.remove('withImage');
    $('#avPhoto').hidden = true;
    $('#avPhoto').removeAttribute('src');
    $('#avRemove').hidden = true;
    $('#avPhotoInfo').textContent = 'JPG、PNG · 最大 5 MB';
    actionState(s);
  }

  async function submit(s) {
    if (s.busy || $('#avGenerate').disabled || !s.image) return;
    const provider = $('#avProvider').value,
      name = $('#avName').value.trim();
    if (provider === 'meshy' && s.shortEdge < 32) throw Error('Meshy 需要宽和高都不少于 32 像素的照片。');
    const a = { key: makeKey(), name, time: Date.now(), thumb: s.thumb, provider };
    const manual = provider === 'tripo' && !s.providers.includes(provider);
    warn(s);
    showBusy(s, true);
    try {
      if (manual) {
        window.open(studioURL, '_blank', 'noopener,noreferrer');
        a.provider = 'manual';
        a.status = 'manual';
        await save(a, s.file);
      } else {
        const q = await fetch('/api/avatars', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Ying-Client': 'studio' },
          body: JSON.stringify({ image: s.image, provider, name }),
          redirect: 'error',
          signal: AbortSignal.timeout(125000),
        });
        const t = await q.json();
        if (!q.ok || !t.id) throw Error(t.error || '生成任务提交失败。');
        a.task = t.id;
        updateTask(a, t);
        await save(a);
      }
      if (current(s)) {
        clearImage(s);
        await select(s, a);
      }
      poll();
    } finally {
      showBusy(s, false);
    }
  }
  function updateTask(a, t) {
    a.status = t.status;
    a.progress = t.progress || 0;
    a.error = t.error || '';
    a.retry = 0;
    if (a.provider !== 'meshy') return;
    a.kind = t.kind || a.kind || 'model';
    if (t.expiresAt) a.expiresAt = t.expiresAt;
    if (['running', 'queued'].includes(t.status)) a.retry = Date.now() + 1000 * (t.retryAfter || 5);
  }
  async function poll(force) {
    if (checking) return;
    checking = true;
    try {
      await Promise.all(
        [...cache.values()]
          .filter(
            (a) =>
              a.task &&
              ['queued', 'running', 'succeeded'].includes(a.status) &&
              (!a.retry || a.retry < Date.now() || a.key === force),
          )
          .map(async (a) => {
            const endpoint = '/api/avatars/' + encodeURIComponent(a.task);
            try {
              const t = await Vault.api(endpoint);
              if (!cache.has(a.key)) return;
              updateTask(a, t);
              if (t.status === 'succeeded') {
                const q = await fetch(endpoint + '/file', {
                  headers: { 'X-Ying-Client': 'studio' },
                  redirect: 'error',
                  signal: AbortSignal.timeout(90000),
                });
                if (!q.ok) {
                  const problem = await q.json().catch(() => null);
                  throw Error((problem?.error || '结果暂时无法取回。') + '请重试。');
                }
                const file = await q.blob();
                if (!file.size || file.size > 64 * 1024 * 1024) throw Error('文件过大或内容为空，无法预览。');
                a.format = t.format;
                a.driverId = t.driverId;
                a.status = 'ready';
                await save(a, file);
              } else await save(a);
            } catch (e) {
              a.error = e.message;
              a.retry = Date.now() + 30000;
              await save(a);
            }
            const s = pageState;
            if (s && current(s)) {
              rows(s);
              if (s.asset === a) {
                if (a.status === 'ready') await select(s, a);
                else taskView(s, a);
              }
            }
          }),
      );
    } finally {
      checking = false;
      clearTimeout(pollTimer);
      const waits = [...cache.values()]
        .filter((a) => a.task && ['queued', 'running', 'succeeded'].includes(a.status))
        .map((a) => (a.retry ? Math.max(50, a.retry - Date.now()) : 3500));
      if (pageState && waits.length) pollTimer = setTimeout(() => poll(), Math.min(...waits));
    }
  }
  function taskView(s, a) {
    if (!current(s)) return;
    const manual = a.status === 'manual';
    $('#avProgress').hidden = false;
    const pct = Math.max(0, Math.min(100, +a.progress || 0));
    $('#avProgress').innerHTML = `<div class="avRequest">${thumbnail(a)}
    <h3>${manual ? '在 Tripo 完成建模' : esc(a.provider === 'meshy' ? providerName(a) + ' · ' + states[a.status] : states[a.status])}</h3>
    ${
      manual
        ? `<p>下载原图，在 Tripo 上传并完成绑骨。导出 GLB 后回到这里继续。</p>
      <div class="avLine"><button data-av="source">下载原图</button><a href="${studioURL}" target="_blank" rel="noopener noreferrer">打开 Tripo ↗</a></div>
      <button data-av="attach" class="avMain">${icon('upload')}导入这次的 GLB</button>`
        : `${a.status === 'failed' ? '' : `<progress value="${pct}" max="100"></progress><b>${pct}%</b>`}
      <p>${esc(a.error || '可以继续编辑剧情，返回数字人页查看进度。')}</p>
      <button data-av="${a.status === 'failed' ? 'again' : 'refresh'}">${a.status === 'failed' ? '重新选择照片' : '刷新任务'}</button>`
    }
    </div>`;
  }
  async function select(s, a, bytes) {
    if (!current(s)) return;
    const seq = ++s.seq;
    s.viewer?.dispose();
    s.viewer = null;
    s.asset = a;
    rows(s);
    warn(s);
    s.ready = false;
    $('#avCast').disabled = true;
    $('#avFit').hidden = true;
    $('#avDownload').hidden = a.status !== 'ready';
    $('#avProgress').hidden = true;
    $('#avActions').replaceChildren();
    $('#avActor').textContent = a.name;
    $('#avModelTag').textContent = description(a);
    if ($('#avFlow')) $('#avFlow').dataset.key = a.key;
    $('#avModelSub').textContent = a.sample ? '《第七秒》 · 原创角色' : '我的数字人';
    $('#avCast').textContent = project.actorId === activeKey(a) ? '进入试演' : '加入当前剧本';
    $('#avTry').hidden = playerMode || !a.sample || project.actorId === LAN;
    if (playerMode) $('#avCast').textContent = '用这个角色开始游戏';
    $('#avDelete').hidden = !!a.sample || ['running', 'queued'].includes(a.status);
    $('#avSpin').setAttribute('aria-pressed', 'false');
    $('#avBody').setAttribute('aria-pressed', 'true');
    $('#avPort').setAttribute('aria-pressed', 'false');
    $('#avNote').textContent = '';
    $('#avLoading').hidden = true;
    if (a.status !== 'ready') return taskView(s, a);
    $('#avLoading').hidden = false;
    $('#avLoading').textContent = '正在载入三维资产…';
    try {
      const buffer = bytes || (await bytesFor(a));
      if (!current(s) || s.seq !== seq) return;
      const viewer = (s.viewer = YingViewer.mount($('#avViewport')));
      const custom = !playerMode && a.format === 'glb' ? captures() : [];
      const data = await viewer.load(buffer, a.format, custom);
      if (!current(s) || s.seq !== seq) return;
      a.previewFailed = false;
      a.clips = asClips(a, data, custom);
      a.format = data.format;
      a.compatible = data.compatible;
      if (a.sample) retained = libraryAsset(a);
      if (!a.sample) await save(a);
      if (!current(s) || s.seq !== seq) return;
      rows(s);
      $('#avModelTag').textContent = description(a);
      $('#avLoading').hidden = true;
      $('#avFit').hidden = false;
      $('#avModelSub').textContent = [
        a.sample ? '《第七秒》' : '',
        data.bones ? data.bones + ' 根骨骼' : a.format === 'glb' ? '未检测到骨骼' : '高斯泼溅',
        a.clips.length ? a.clips.length + ' 个动作' : '',
      ]
        .filter(Boolean)
        .join('  ·  ');
      $('#avActions').innerHTML = a.clips
        .map((c, i) => `<button data-av="motion" data-n="${i}">${icon('play', 14)}${esc(c.label)}</button>`)
        .join('');
      $('#avNote').textContent = a.clips.length
        ? data.generated
          ? '已按 Mixamo 骨架自动匹配动作。下载保留原始模型，导出试玩可带上动作。'
          : ''
        : a.driverId
          ? '已获得数字人 ID，试演动作由接入的驱动服务提供。'
          : a.provider === 'meshy' && a.kind !== 'rig' && !data.bones
            ? '这是静态 GLB。可在创作画布单独提交自动绑骨，再试演角色动作。'
            : data.bones
              ? '骨架已绑定，文件未包含动画。请导入带动作轨道的 GLB。'
              : '可旋转查看静态资产，动作和口型需接入驱动服务。';
      $('#avCast').disabled = false;
      s.ready = true;
    } catch (e) {
      if (!current(s) || s.seq !== seq) return;
      s.viewer?.dispose();
      s.viewer = null;
      $('#avLoading').textContent = a.driverId ? '资产将由自研播放器加载。' : '暂时无法预览';
      warn(s, /webgl/i.test(e.message) ? '请开启浏览器硬件加速后重试。' : e.message);
      if (a.driverId) {
        s.ready = true;
        $('#avCast').disabled = false;
        if (!external) $('#avNote').textContent = '尚未接入自研播放器，仅可绑定驱动 ID。';
      }
      if (!a.driverId && !a.sample && !/webgl/i.test(e.message)) {
        a.previewFailed = true;
        rows(s);
      }
    }
  }
  async function importFile(s, file) {
    if (!file || s.busy) return;
    const manual = s.attach;
    s.attach = null;
    const format = file.name.split('.').pop().toLowerCase();
    if (!['glb', 'ply', 'splat'].includes(format) || (manual && format !== 'glb'))
      throw Error('请选择支持的三维模型格式。');
    if (!file.size || file.size > 64 * 1024 * 1024) throw Error('请选择 64 MB 以内的模型文件。');
    const bytes = await file.arrayBuffer();
    YingViewer.inspect(bytes, format);
    if (!current(s)) return;
    const name =
      $('#avName').value.trim() ||
      file.name
        .replace(/\.[^.]+$/, '')
        .trim()
        .slice(0, 70) ||
      '新角色';
    const a = manual || { key: makeKey(), time: Date.now(), name, provider: 'local' };
    a.status = 'ready';
    a.format = format;
    await save(a, file);
    await select(s, a, bytes);
  }

  function page() {
    const el = $('#app');
    el.className = '';
    const s = (pageState = { el, seq: 0, pic: 0, providers: [], busy: false });
    detach = () => {
      clearTimeout(pollTimer);
      s.viewer?.dispose();
      s.seq++;
      pageState = null;
    };
    el.innerHTML = `<div class="avShell">
    <div class="avHead"><div><h1>数字人工作室</h1><p>用一张照片创建角色，在剧本里试演。</p>${playerMode ? '' : '<button type="button" id="avFlow" class="avLink" data-cmd="flow">打开创作画布 →</button>'}</div>
    <div class="avHeadBtns">${playerMode ? '' : '<a class="avPlayer" target="_blank" rel="noopener" href="?view=cast">玩家选角 ↗</a>'}<button class="avOut" data-av="import">${icon('folder', 17)}导入三维资产</button></div>
    <input type="file" id="avImport" hidden accept=".glb,.splat,.ply"></div>
    <div class="avGrid">
    <section class="avPanel avLeft">
      <fieldset id="avCreator">
      <h2>${icon('user', 19)}创建数字人</h2>
      <div class="avField"><label for="avName">角色名称</label><input id="avName" type="text" maxlength="60" placeholder="给角色取个名字" autocomplete="off"></div>
      <div class="avField">
        <div class="avLine"><label for="avFile">人物照片</label><button data-av="help" class="avLink">照片要求 ${icon('help', 14)}</button></div>
        <div class="avUpload"><button type="button" id="avDrop" data-av="pick">
        <img id="avPhoto" alt="已选照片预览" hidden>
        <span class="avUploadArt"><i>${icon('user', 33)}</i><em>${icon('plus', 15)}</em></span>
        <b><span>上传照片</span> 或拖到这里</b>
        <small id="avPhotoInfo">JPG、PNG · 最大 5 MB</small>
        </button><button type="button" class="avRemove" id="avRemove" data-av="remove" aria-label="移除照片" hidden>${icon('close')}</button></div>
        <input id="avFile" type="file" accept="image/jpeg,image/png" hidden>
      </div>
      <div class="avField"><div class="avLine"><label for="avProvider">生成方式</label><button id="avConnect" data-av="config" class="avLink">接入说明</button></div>
        <select id="avProvider"><option value="company">自研 3DGS · 照片重建</option><option value="meshy">Meshy · 人物 GLB</option><option value="tripo">Tripo · 三维网格</option></select>
        <small id="avPolicy"></small><button type="button" class="avLink" data-av="tripo" id="avAlternative">暂用 Tripo 建模 →</button></div>
      <div class="avEnd"><label class="avConsent"><input type="checkbox" id="avConsent"><span id="avConsentText"></span></label>
        <button data-av="generate" id="avGenerate" class="avMain" disabled>生成 3DGS 数字人</button></div>
      </fieldset>
    </section>
    <section class="avPanel avRight">
      <div class="avScene">
        <div class="avFloor"></div>
        <div class="avTop"><div><span id="avModelTag"></span><h2 id="avActor">林岚</h2><small id="avModelSub"></small></div>
          <div class="avTools">
           <button type="button" data-av="download" id="avDownload" title="下载资产" aria-label="下载资产">${icon('download', 17)}</button>
           <button type="button" data-av="delete" id="avDelete" title="移除本机记录" aria-label="移除本机记录" hidden>${icon('trash', 17)}</button>
          </div>
        </div>
        <div id="avViewport"></div><div id="avLoading" role="status"></div>
        <div id="avProgress" aria-live="polite" hidden></div>
        <div id="avFit">
          <div class="avTools">
            <button data-av="body" id="avBody" aria-pressed="true">全身</button>
            <button data-av="portrait" id="avPort" aria-pressed="false">半身</button>
          </div>
          <div class="avTools">
            <button data-av="spin" id="avSpin" title="自动旋转" aria-label="自动旋转" aria-pressed="false">${icon('reset', 17)}</button>
            <button data-av="flip" title="上下翻转" aria-label="上下翻转">${icon('redo', 17)}</button>
            <button data-av="fit" title="重置视图" aria-label="重置视图">${icon('fit', 17)}</button>
          </div>
        </div>
      </div>
      <div class="avTray">
        <div class="avLine"><h3>动作预览</h3><span class="avTip">拖动旋转 · 滚轮缩放</span></div>
        <div id="avActions"></div><small id="avNote"></small>
        <div class="avBinding"><span>${icon('script', 16)}<b>${esc(project.title)}</b></span>
        <button data-av="try" id="avTry" class="avOut">${icon('play', 15)}试演《第七秒》</button>
        <button data-av="cast" id="avCast" class="avMain" disabled>加入当前剧本</button></div>
      </div>
    </section></div>
    <div id="avNotice" role="alert" hidden></div>
    <section class="avShelf"><div class="avLine"><h2>我的数字人 <span id="avCount"></span></h2><small>保存在此浏览器</small></div><div id="avCards"></div></section>
  </div>`;
    const report = (e) => {
      warn(s, e.message);
      if (current(s)) message(e.message);
    };
    if (playerMode) {
      $('.avHead h1').textContent = '第七秒 · 选角';
      $('.avHead p').textContent = '上传照片创建主角，或直接让林岚出演。';
      $('.avBinding>span b').textContent = '第七秒';
    }
    const actOn = async (b) => {
      const a = s.asset;
      switch (b.dataset.av) {
        case 'import':
        case 'attach':
          s.attach = b.dataset.av === 'attach' ? a : null;
          $('#avImport').click();
          break;
        case 'pick':
          $('#avFile').click();
          break;
        case 'remove':
          s.pic++;
          clearImage(s);
          warn(s);
          break;
        case 'generate':
          await submit(s);
          break;
        case 'meshy':
        case 'tripo':
          $('#avProvider').value = b.dataset.av;
          $('#avProvider').onchange();
          break;
        case 'source': {
          const blob = ephemeral.get(a.key) || (await storage('files', 'get', a.key));
          downloadFile(blob, a.name + (blob.type === 'image/png' ? '.png' : '.jpg'));
          break;
        }
        case 'again':
          $('#avName').value = a.name;
          $('#avFile').click();
          break;
        case 'refresh':
          await poll(a.key);
          break;
        case 'select':
          if (!s.busy) await select(s, b.dataset.id === LAN ? demo() : cache.get(b.dataset.id));
          break;
        case 'try':
          sample();
          break;
        case 'cast': {
          if (!s.ready) return;
          if (playerMode) return beginPlayer(a);
          if (project.actorId === activeKey(a)) return switchPage('stage');
          const p = copy(project);
          cast(p, a);
          if (commit(p)) {
            switchPage('script', active);
            message('已将「' + a.name + '」设为主演，可在试演中查看。');
          }
          break;
        }
        case 'download':
          downloadFile(new Blob([await bytesFor(a)]), a.name + '.' + a.format);
          break;
        case 'delete': {
          if (a.sample) return;
          if (project.actorId === activeKey(a)) return message('请先在作品与角色设置中更换当前主演。');
          if (
            !confirm('从此浏览器移除「' + a.name + '」？引用该模型的其他草稿将无法再预览它。云端任务不受影响。')
          )
            return;
          cache.delete(a.key);
          ephemeral.delete(a.key);
          await Promise.all(['assets', 'files'].map((k) => storage(k, 'delete', a.key).catch(() => {})));
          await select(s, demo());
          break;
        }
        case 'motion': {
          if (!s.ready) return;
          $('#avActions')
            .querySelectorAll('button')
            .forEach((x) => x.classList.remove('playing'));
          b.classList.add('playing');
          const stamp = ++s.play;
          await s.viewer.play(a.clips[+b.dataset.n].name);
          if (s.play === stamp) b.classList.remove('playing');
          break;
        }
        case 'body':
        case 'portrait': {
          const portrait = b.dataset.av === 'portrait';
          $('#avBody').setAttribute('aria-pressed', String(!portrait));
          $('#avPort').setAttribute('aria-pressed', portrait);
          s.viewer?.fit(b.dataset.av);
          break;
        }
        case 'spin': {
          const v = b.getAttribute('aria-pressed') !== 'true';
          b.setAttribute('aria-pressed', v);
          s.viewer?.spin(v);
          break;
        }
        case 'fit':
          s.viewer?.fit();
          break;
        case 'flip':
          s.viewer?.flip();
          break;
        case 'help':
          modal(
            '怎样选人物照片',
            `<p>选一张光线均匀、脸部清晰的单人照。使用自己或已获得授权的照片。</p><p>全身角色建议人物正对镜头，露出头顶和鞋子，双臂与身体之间留出空隙。避免多人、重度滤镜和大面积遮挡。</p><p>支持 JPG、PNG，最大 5 MB。选择和预览都在本机完成。</p>`,
          );
          break;
        case 'config':
          modal(
            '连接数字人服务',
            `<p>请在映场服务端配置对应服务并重启。密钥仅保存在服务端。</p><p>Meshy 使用 <code>MESHY_API_KEY</code>。照片生成带贴图的 GLB 后，可在创作画布继续绑骨。两次操作分别计费。</p><p>自研服务使用 <code>YING_AVATAR_URL</code> 和 <code>YING_AVATAR_KEY</code>，可返回 3DGS PLY、SPLAT 或 GLB。驱动 ID 可供播放器接入口型、微表情和动作。</p><p>Tripo 使用 <code>TRIPO_API_KEY</code>。也可切换到 Tripo 网页模式，或导入已生成的模型。</p>`,
          );
          break;
      }
    };
    s.play = 0;
    $('.avShell').onclick = (e) => {
      const b = e.target.closest('[data-av]');
      if (b && !b.disabled) actOn(b).catch(report);
    };
    $('#avFile').onchange = (e) => {
      picture(s, e.target.files[0]).catch(report);
      e.target.value = '';
    };
    $('#avImport').onchange = (e) => {
      importFile(s, e.target.files[0]).catch(report);
      e.target.value = '';
    };
    $('#avDrop').ondragover = (e) => {
      e.preventDefault();
      e.currentTarget.classList.add('drag');
    };
    $('#avDrop').ondragleave = (e) => e.currentTarget.classList.remove('drag');
    $('#avDrop').ondrop = (e) => {
      e.preventDefault();
      e.currentTarget.classList.remove('drag');
      picture(s, e.dataTransfer.files[0]).catch(report);
    };
    $('#avProvider').onchange = () => {
      $('#avConsent').checked = false;
      actionState(s);
    };
    $('#avName').oninput = $('#avConsent').onchange = () => actionState(s);
    actionState(s);
    if (/^https?:$/.test(location.protocol))
      Vault.api('/api/avatars')
        .then((x) => {
          if (!current(s)) return;
          s.providers = x.providers || [];
          $('#avConsent').checked = false;
          actionState(s);
        })
        .catch(() => {});
    storage('assets', 'getAll')
      .catch(() => [])
      .then((list) => {
        if (!current(s)) return;
        for (const item of list) if (!cache.has(item.key)) cache.set(item.key, item);
        if (!s.asset) {
          const pending = [...cache.values()]
            .filter((x) => x.status !== 'ready' && x.status !== 'failed')
            .sort((a, b) => b.time - a.time)[0];
          select(
            s,
            pending || [...cache.values()].find((x) => activeKey(x) === project.actorId) || demo(),
          ).catch(report);
        }
        rows(s);
        poll();
      });
  }
  return {
    demo,
    bytesFor,
    save,
    getAsset,
    activeKey,
    cast,
    sampleClips,
    asClips,
    applyCues,
    makeKey,
    toData,
    storage,
    labels,
    downloadFile,
    page,
    sample,
    mountStage,
    syncStage,
    hasAction,
    act,
    known,
    playerMode,
    playerControls,
    resolveActor,
    offlineAvatar,
  };
})();
