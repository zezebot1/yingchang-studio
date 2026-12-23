'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
const copy = (o) => JSON.parse(JSON.stringify(o));
const paths = {
  stage: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 8l5 3-5 3ZM8 21h8',
  script: 'M6 2h8l5 5v15H5V2ZM13 3v5h5M8 12h8m-8 4h6',
  motion: 'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  guide: 'M8 8l-5 4 5 4m8-8 5 4-5 4M14 4l-4 16',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  undo: 'M3 10h11a5 5 0 0 1 0 10H9M8 5l-5 5 5 5',
  folder: 'M2 18V6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2ZM3 10h18',
  download: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  reset: 'M4 10a8.5 8.5 0 1 1 1.2 7M4 4v6h6',
  back: 'M20 12H4m6-6-6 6 6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  play: 'M6 4l13 8-13 8Z',
  plus: 'M5 12h14M12 5v14',
  check: 'M4 12l5 5 11-11',
  close: 'M6 6l12 12M6 18 18 6',
  stop: 'M5 5h14v14H5Z',
  pen: 'M15 5l4 4M4 20l1-5L17 3l4 4L9 19Z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  send: 'M12 20V4M5 11l7-7 7 7',
  dots: 'M3 8h5l3 8 3-12 3 8h4',
  end: 'M5 21V4m0 1q4-3 8 0t7 0v9q-3 3-7 0t-8 0',
  route: 'M6 3v14a3 3 0 0 0 3 3h8M6 9h11m-3-3 3 3-3 3m0 5 3 3-3 3',
  audio: 'M4 9h3l5-5v16l-5-5H4ZM16 8q4 4 0 8M19 5q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6',
  sign: 'M3 20h18M5 16V6h14v10H5Zm3-7h8M8 12h4',
};
const icon = (n, w = 16) =>
  `<svg width="${w}" height="${w}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="${paths[n] || paths.stage}"/></svg>`;
document.querySelectorAll('[data-i]').forEach((e) => (e.outerHTML = icon(e.dataset.i)));
const button = (cmd, text, ic = '', cl = '', more = '') =>
  `<button type="button" class="${cl}" data-cmd="${cmd}" ${more}>${ic ? icon(ic) : ''}${esc(text)}</button>`;
const pad = (n) => String(n).padStart(2, '0');
const storageKey = 'yingchang:project:01';
let project = copy(samples[0]),
  draft = null,
  tab = 'script',
  selected = 0,
  sub = 'live',
  focusMode = false,
  theaterInspector = false,
  tts = false;
const flowTheater = () => !audienceMode && !!book?.flow?.story;
let index = 0,
  historyList = [],
  job = null,
  noticeTimer,
  displayed = null,
  detach;
const bridge = window.sevenBridge;
const external = !!(bridge?.speak && bridge?.act && bridge?.mount);
const sayMode = () => (external ? '数字人接口' : tts ? '本机朗读' : '字幕模拟');
const tick = () => performance.now();
// Playback has a compiled view of routing logic. The editor and its backups
// always retain the authored project, even when opening a single scene.
const playback = StoryRuntime.transport();
const reader = playback.reader();
let pageVoice, voicedPage;
function stopPageVoice(){
  pageVoice?.abort();
  pageVoice=null;
  voicedPage=null;
}
function readPage(page,role){
  if(voicedPage===page)return;
  stopPageVoice();
  voicedPage=page;
  const digital=external && !role.textOnly;
  if(!digital && !tts)return;
  const controller=pageVoice=new AbortController();
  const cue={actor:role.id,line:page.line,emotion:'自然'};
  Promise.resolve().then(()=> {
    if(controller.signal.aborted)return;
    return digital?bridge.speak(cue,controller.signal):localSpeech(cue,controller.signal);
  }).catch(()=>{if(!controller.signal.aborted)message('本页朗读未完成，可以继续翻页。')});
}
function turnPage(delta){
  if(job||tab!=='stage'||dialog.open)return;
  const n=nowNode();
  if(!n.pages)return;
  if(reader.turn(n,delta))return refresh();
  if(delta<0||n.ending)return;
  const cursor=playback.select(n.branches,canTake);
  if(cursor<0)return message('没有符合条件的出口，请退回检查路线。');
  playback.clear();
  stopPageVoice();
  perform('',cursor);
}
window.addEventListener('pagehide',stopPageVoice);
let stageScript, stageSource, videoPosition = 0;
function runtimeProject() {
  if (stageSource !== project) {
    stageScript = StoryRuntime.prepare(project, window.ChapterFlow);
    stageSource = project;
  }
  return stageScript;
}
const nowNode = () => runtimeProject().nodes[index];
const stageNode = (id) => runtimeProject().nodes.find((n) => n.id === id);
function authoredStageIndex() {
  if (project.nodes[index]) return index;
  const prior = historyList.findLast((r) => byId(r.source));
  return prior ? project.nodes.findIndex((n) => n.id === prior.source) : stageIndex;
}
function autoLabel(n) {
  return {dialogue:'连续对话', video:'播放视频', condition:'判断条件', variable:'更新状态'}[n.kind] || '';
}
const findAction = (id, p = project) => p.actions.find((a) => a.id === id);
const frame = (key, cl = '') => `<span class="still ${cl} ${esc(key)}"></span>`;
const sceneName = (n) => (n.ending ? '结局' : '场景');
const wait = (ms, signal) =>
  new Promise((ok, err) => {
    const id = setTimeout(ok, ms);
    const quit = () => {
      clearTimeout(id);
      err(Error('已中止'));
    };
    if (signal.aborted) quit();
    else signal.addEventListener('abort', quit, { once: true });
  });
function clearNotice() {
  clearTimeout(noticeTimer);
  $('#toast').classList.remove('on');
  $('#toast').textContent = '';
}
function message(t) {
  clearTimeout(noticeTimer);
  $('#toast').textContent = t;
  $('#toast').classList.add('on');
  noticeTimer = setTimeout(() => $('#toast').classList.remove('on'), 3200);
}
function download(data, tag) {
  const a = document.createElement('a'),
    url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.href = url;
  a.download = project.title.replace(/[^\w\u3400-\u9fff-]/g, '_').slice(0, 40) + '-' + tag + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const dialog = $('#dialog');
function modal(title, html) {
  dialog.className = 'ycBox';
  dialog.innerHTML = `<div class="row split"><h2 id="modalTitle">${esc(title)}</h2>${button('close', '', 'close', 'minor', 'aria-label="关闭"')}</div>${html}`;
  if (!dialog.open) dialog.showModal();
}
function zhVoice() {
  return window.speechSynthesis?.getVoices().find((v) => v.localService && /^zh([-_]|$)/i.test(v.lang));
}
function localSpeech({ line }, signal) {
  if (!tts) return wait(Math.min(7000, Math.max(1550, 500 + line.length * 115)), signal);
  const voice = zhVoice();
  if (!voice) throw Error('缺少本机中文语音，请切回字幕。');
  return new Promise((ok, err) => {
    const u = new SpeechSynthesisUtterance(line);
    u.lang = voice.lang;
    u.voice = voice;
    u.rate = 1;
    const cancel = () => {
      u.onend = u.onerror = null;
      speechSynthesis.cancel();
      err(Error('已中止'));
    };
    u.onend = () => {
      signal.removeEventListener('abort', cancel);
      ok();
    };
    u.onerror = () => {
      signal.removeEventListener('abort', cancel);
      err(Error('本机朗读失败，请切回字幕模拟。'));
    };
    signal.addEventListener('abort', cancel, { once: true });
    speechSynthesis.speak(u);
  });
}

// 样片仅在本页的当前工程内有效，只有带着正确的演员和动作编号才能被调用。
const actionKey = (p, a) => JSON.stringify([p.actorId, a.id]);
const clipSession = createClipSession(actionKey, (url) => URL.revokeObjectURL(url));
const clips = clipSession.clips;
const releaseClips = () => clipSession.reset();
function tidyClips() {
  clipSession.collect([...undoList, ...redoList]);
}
function showClipEditor() {
  if (tab !== 'motion' || !draft.actions[selected] || external) return;
  const a = draft.actions[selected],
    clip = clipSession.get(a);
  $('#clipArea').innerHTML =
    `<div class="row split"><h3>本机动作样片</h3><div class="row">${clip ? button('detach', '解除', 'close', 'minor small') : ''}${button('attach', clip ? '更换视频' : '选择视频', 'folder', 'edge small')}</div></div>
 <small>${clip ? '已绑定 ' + esc(clip.name) + ' · 等视频播完才推进剧情。' : '可选 MP4 或 WebM，建议 20 秒以内。排演时静音播放，替代动作分镜计时。'} 仅本次有效，导出试玩页时可选嵌入。</small>
 <input id="clipInput" type="file" hidden accept="video/mp4,video/webm,.mp4,.webm">`;
  const pos = $('.poster');
  pos.innerHTML = clip ? `<video src="${esc(clip.url)}" muted controls playsinline></video>` : actionPoster(a);
  $('#clipInput').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/\.(mp4|webm)$/i.test(f.name)) return message('请选择 MP4 或 WebM 视频。');
    clipSession.set(a, { file: f, name: f.name, url: URL.createObjectURL(f) });
    tidyClips();
    showClipEditor();
    message('已选择样片，保存动作后生效');
  };
}
function playClip({ action, actor }, signal) {
  const clip = clips.get(actionKey({ actorId: actor || project.actorId }, action));
  if (!clip) return AvatarStudio.act(action, signal);
  const host = $('#host'),
    video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  host.replaceChildren(video);
  return new Promise((ok, err) => {
    const clean = () => {
      signal.removeEventListener('abort', aborted);
      video.onended = video.onerror = video.onplaying = null;
    };
    let settled = false;
    function fail(msg) {
      if (settled) return;
      settled = true;
      clean();
      video.pause();
      video.remove();
      err(Error(msg));
    }
    const aborted = () => fail('样片已停止');
    signal.addEventListener('abort', aborted, { once: true });
    video.onerror = () => fail('样片无法解码，请更换视频');
    video.onplaying = () => {
      if (job && !job.replay) job.record.marks.push({ name: '样片开始', ms: Math.round(tick() - job.started) });
    };
    video.onended = () => {
      if (settled) return;
      settled = true;
      clean();
      ok();
    };
    video.src = clip.url;
    video.play().catch(() => fail('样片播放失败'));
  });
}
let bindings = new Map();
function bindActions() {
  bindings = new Map();
  if (tab === 'motion')
    for (const a of draft.actions)
      bindings.set(
        a,
        draft.nodes.flatMap((n) => [
          ...n.branches.filter((b) => b.actionId === a.id).map((b) => ({ ref: b, key: 'actionId' })),
          ...(n.gestures || []).flatMap((id, i) => (id === a.id ? [{ ref: n.gestures, key: i }] : [])),
        ]),
      );
}

const engine = new StageEngine(external ? bridge : { speak: localSpeech, act: playClip }, {
  speechTimeout: 35000,
  motionTimeout: 30000,
});
let dialoguePaused = false,
  dialogueTimer,
  qteTimer = null,
  stopDictation;
const clearQte = () => {
  if (qteTimer) {
    clearInterval(qteTimer);
    qteTimer = null;
  }
};
const discKey = () => 'yc-disc-' + (book?.key || 'draft');
function loadDiscovery() {
  try {
    const raw = JSON.parse(localStorage.getItem(discKey()) || '{}');
    return {
      seen: new Set(Array.isArray(raw.seen) ? raw.seen : []),
      snaps: raw.snaps && typeof raw.snaps === 'object' ? raw.snaps : {},
    };
  } catch {
    return { seen: new Set(), snaps: {} };
  }
}
function saveDiscovery(n) {
  if (!n?.id || tab !== 'stage' || job) return;
  const d = loadDiscovery();
  d.seen.add(n.id);
  if (!n.ending) {
    d.snaps[n.id] = {
      world: { ...world },
      history: historyList.map((h) => ({ ...h })),
    };
  }
  const keys = Object.keys(d.snaps);
  if (keys.length > 260) delete d.snaps[keys[0]];
  try {
    localStorage.setItem(discKey(), JSON.stringify({ seen: [...d.seen], snaps: d.snaps }));
  } catch {}
}
function storylineStats() {
  const rt = runtimeProject();
  const d = loadDiscovery();
  const total = rt.nodes.length || 1;
  const seenCount = rt.nodes.filter((o) => d.seen.has(o.id)).length;
  const ends = rt.nodes.filter((o) => o.ending);
  const unlockedEnds = ends.filter((o) => d.seen.has(o.id)).length;
  return { d, pct: Math.round((seenCount / total) * 100), seenCount, total, unlockedEnds, totalEnds: ends.length };
}
function jumpStoryline(nodeId) {
  if (job) return;
  const rt = runtimeProject();
  const idx = rt.nodes.findIndex((o) => o.id === nodeId);
  if (idx < 0) return;
  const { d } = storylineStats();
  const snap = d.snaps[nodeId];
  clearQte();
  clearTimeout(dialogueTimer);
  playback.clear();
  videoPosition = 0;
  historyList = snap?.history ? copy(snap.history) : [];
  world = snap?.world
    ? reconcileValues(snap.world)
    : Object.fromEntries(varsOf(project).map((v) => [v.id, v.initial]));
  index = idx;
  reader.seek(rt.nodes[idx], 0);
  dialoguePaused = playback.automatic(rt.nodes[idx]);
  displayed = historyList.findLast((x) => x.status === 'completed') || null;
  if (dialog.open) dialog.close();
  refresh();
  message('已携带当时好感与经历状态，跳转至「' + rt.nodes[idx].name + '」');
}
function openStoryline() {
  if(job)return;
  const rt=runtimeProject();
  const { d,pct,seenCount,total,unlockedEnds,totalEnds }=storylineStats();
  const pills=varsOf(project).map(v=>`<span>${esc(v.name)} <b>${world[v.id]??v.initial}</b></span>`).join('');
  const chapters=chaptersOf(project).length?chaptersOf(project):[{id:'',title:project.title}];
  const map=chapters.map((ch,ci)=>{
    const nodes=rt.nodes.filter(o=>(o.chapterId||'')===ch.id);
    if(!nodes.length)return '';
    const seen=nodes.filter(o=>d.seen.has(o.id));
    const here=nodes.some(o=>o.id===rt.nodes[index]?.id);
    const head=`<b><i>${pad(ci+1)}</i> ${esc(ch.title)}</b><small>${seen.length} / ${nodes.length}</small>`;
    if(!seen.length)return `<div class="slChapter slFuture">${head}${icon('clock',14)}</div>`;
    return `<details class="slChapter${here?' slHere':''}" ${here?'open':''}>
      <summary>${head}${icon('down',16)}</summary>
      <div class="slGrid">${seen.map(o=>{
        const cur=rt.nodes[index]?.id===o.id;
        const jump=!!d.snaps[o.id];
        const caption=cur?'当前位置':o.ending?'已达成结局':o.timeout?'限时选择':jump?'从这里继续':'已探索';
        return `<button type="button" class="slNode on${o.ending?' slEnding':''}${cur?' now':''}" data-cmd="jumpStoryline" data-node="${esc(o.id)}" ${jump?'':'disabled'} title="${esc(o.name)} · ${jump?'恢复当时的状态并从这里重玩':caption}"><b>${esc(o.name)}</b><small>${caption}</small></button>`;
      }).join('')}</div>
    </details>`;
  }).join('');
  modal('故事线',`<div class="storylineModal">
    <div class="slStats">
    <div class="slProgress"><strong>探索度 ${pct}%</strong><small>节点 ${seenCount} / ${total}　·　结局 ${unlockedEnds} / ${totalEnds}</small></div>
    <progress max="${total}" value="${seenCount}" aria-label="探索进度"></progress>
    ${pills?`<div class="slVars">${pills}</div>`:''}</div>
    <p class="slTip">${qteTimer?'倒计时已暂停。':''}选择已探索的节点，恢复当时的状态并从那里重玩。</p>
    <div class="slChapters">${map}</div>
    <button type="button" data-cmd="close" class="slReturn">${icon('play',15)}继续当前剧情</button>
    </div>`);
  const list=dialog.querySelector('.slChapters');
  const active=list.querySelector('.slHere');
  if(active)list.scrollTop=active.getBoundingClientRect().top-list.getBoundingClientRect().top+list.scrollTop-3;
}

function reset() {
  reader.seek();
  stopPageVoice();
  clearQte();
  clearTimeout(dialogueTimer);
  playback.clear();
  videoPosition = 0;
  stageSource = null;
  dialoguePaused = false;
  stopDictation?.();
  resetWorld();
  index = 0;
  historyList = [];
  job = null;
  displayed = null;
  sub = 'live';
}
function lock() {
  document
    .querySelectorAll(
      '#rail button,header button,.stageHead button,#monitor button:not([data-cmd=live]):not([data-cmd=logs])',
    )
    .forEach(
      (b) => (b.disabled = !!job || (['undo', 'exportlog'].includes(b.dataset.cmd) && !historyList.length)),
    );
}
let stageCastKey = '';
function mountCurrentRole(role) {
  const { key, id } = role;
  if (stageCastKey === key) return;
  if (stageCastKey && typeof detach === 'function') detach();
  stageCastKey = key;
  $('.stage').classList.remove('actorReady', 'hasPerformer');
  $('#avatarStage').replaceChildren();
  $('#avatarStage').hidden = false;
  $('#host').replaceChildren();
  detach = role.textOnly ? null : external ? bridge.mount($('#host'), id) : AvatarStudio.mountStage(key);
}
function stagePage() {
  document.body.classList.remove('hudHidden');
  const unified = flowTheater();
  $('#app').innerHTML =
    `<div class="stageHead">${
      unified
        ? `<div class="stageLeft">${button('flow', '返回画布', 'back', 'stageBack')}<span class="stageSep"></span><h1>${esc(project.title)}</h1><span class="badge" id="chapter"></span></div>
           <div class="stageModePill" role="group" aria-label="试演视角">
             <button type="button" data-cmd="stageMode" data-mode="player" aria-pressed="${!theaterInspector}">${icon('eye', 14)}玩家视角</button>
             <button type="button" data-cmd="stageMode" data-mode="inspector" aria-pressed="${theaterInspector}">${icon('sliders', 14)}导演监看</button>
           </div>
           <div class="row headtools"><div class="stageNavGroup">${button('storyline', '故事线', 'route', 'minor')}${button('undo', '退回', 'undo', 'minor')}${button('reset', '重来', 'reset', 'minor')}</div><div class="stageUtilGroup">${button('hideHud', '纯享', 'eye', 'minor', 'title="隐藏对白框欣赏画面 (快捷键 H / 右键)"')}${button('liveConfig', liveModel ? 'AI' : '模型', 'magic', 'minor' + (liveModel ? ' liveOn' : ''), 'title="演出模型设置"')}${button('output', '导出', 'download', 'minor')}</div></div>`
        : `<div><div class="row"><h1>${esc(project.title)}</h1><span class="badge" id="chapter"></span></div>${audienceMode ? '' : '<p>' + esc(project.setup) + '</p>'}</div><div class="row headtools">${button('storyline', '故事线', 'route', 'minor')}${button('undo', '退回', 'undo', 'minor')}${button('reset', '重来', 'reset', 'minor')}${audienceMode || focusMode ? button('hideHud', '纯享', 'eye', 'minor', 'title="隐藏对白框欣赏画面 (快捷键 H / 右键)"') : ''}${audienceMode ? '' : AvatarStudio.playerMode ? AvatarStudio.playerControls() : button('focus', focusMode ? '退出沉浸' : '沉浸试玩', 'expand', 'edge')}</div>`
    }</div>
 <div class="workspace"><div class="left">
  <div class="stage"><div id="backdrop"></div><div id="avatarStage"></div><div id="host"></div><div class="shade"></div>
    <div class="topline"><span class="connected"><i></i>${external ? '数字人接入' : '分镜预演'}</span><span id="take"></span></div>
    <div class="subtitle" aria-live="polite"></div>
  </div>
  <div id="console"></div>
 </div><aside id="monitor"></aside></div>`;
  stageCastKey = '';
  $('.stage').addEventListener('click', (ev)=>{
    if (document.body.classList.contains('hudHidden')) {
      document.body.classList.remove('hudHidden');
      return;
    }
    if(!ev.target.closest('button,video,input,a,select')&&!window.getSelection()?.toString())turnPage(1);
  });
  $('.stage').addEventListener('contextmenu', (ev) => {
    if (!audienceMode && !focusMode) return;
    ev.preventDefault();
    document.body.classList.toggle('hudHidden');
  });
  refresh();
}
function offerSpeechInput() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const input = $('#say');
  if (!Speech || !input || input.form.hidden || !window.isSecureContext) return;
  const mic = document.createElement('button');
  mic.type = 'button';
  mic.className = 'listenBeat';
  mic.innerHTML =
    '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v3m-3 0h6"/></svg>';
  input.after(mic);
  let rec;
  const clear = () => {
    if (rec) rec.onend = rec.onerror = rec.onresult = null;
    rec = null;
    mic.title = '语音输入，浏览器可能联网识别，确认文字后再发送';
    mic.setAttribute('aria-pressed', 'false');
    mic.setAttribute('aria-label', '语音输入');
    window.removeEventListener('pagehide', stop);
    stopDictation = null;
  };
  function stop() {
    const old = rec;
    clear();
    old?.abort();
  }
  clear();
  mic.onclick = () => {
    try {
      if (rec) {
        rec.stop();
        return;
      }
      if (
        !window.confirm('启用语音输入？浏览器可能将声音发送到其识别服务。识别结果只填入输入框，由你确认发送。')
      )
        return;
      rec = new Speech();
      rec.lang = 'zh-CN';
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const words = ev.results[0][0].transcript.trim();
        if (words && input.isConnected) {
          input.value = (input.value + words).slice(0, 300);
          input.focus();
          message('识别完成，请确认后发送。');
        }
      };
      rec.onerror = () => {
        clear();
        message('无法识别语音。可检查麦克风权限，或改用文字。');
      };
      rec.onend = clear;
      stopDictation = stop;
      window.addEventListener('pagehide', stop);
      rec.start();
      mic.setAttribute('aria-pressed', 'true');
      mic.setAttribute('aria-label', '结束录音');
      mic.title = '结束录音';
      message('正在听，点击麦克风结束。');
    } catch {
      clear();
      message('当前环境不支持语音输入，请用文字回答。');
    }
  };
}
function scheduleAdvance(n) {
  const panel = $('#console');
  dialogueTimer = setTimeout(() => {
    if (job || dialoguePaused || !panel.isConnected || nowNode() !== n) return;
    if(dialog.open){
      dialog.addEventListener('close',()=>{if(panel.isConnected&&nowNode()===n&&!job&&!dialoguePaused)scheduleAdvance(n)},{once:true});
      return;
    }
    const cursor = playback.select(n.branches, canTake);
    if (cursor < 0 || playback.repeated(index, world, visitedScenes())) {
      dialoguePaused = true;
      refresh();
      message(cursor < 0 ? '这里没有符合条件的出口，请检查条件或返回上一步。' : '检测到自动循环，已暂停。请检查连线与条件。');
      return;
    }
    perform('', cursor);
  }, playback.logic(n) ? 0 : 180);
}
function refresh() {
  stopDictation?.();
  clearQte();
  clearTimeout(dialogueTimer);
  const unsent = !job ? $('#say')?.value : '';
  const n = nowNode(),
    r = job?.record || displayed,
    step = job?.phase || 'idle';
  const actingNode = job?.replay ? stageNode(r.source) || n : n;
  const auto = playback.automatic(n);
  // Conditions and assignments are transparent. Do not render a flash of
  // an internal node, its state names, or chapter destinations on screen.
  if (playback.logic(n) && auto && !dialoguePaused) {
    if (!job) scheduleAdvance(n);
    return;
  }
  const page = reader.current(actingNode);
  const role = page ? SceneDirection.speaker(page) : SceneDirection.actor(actingNode);
  if(!page || job)stopPageVoice();
  $('.stage').classList.toggle('reading',!!page&&!job);
  mountCurrentRole(role);
  const activeFrame =
    step === 'motion' ? r.action.shot : n.ending && r?.action && !job ? r.action.shot : 'face';
  const ended = n.ending && !job;
  const video = actingNode.kind === 'video';
  const pauseText = video ? '暂停视频' : '暂停对话';
  const resumeText = video ? '继续播放' : playback.logic(n) ? '重新判断' : '从本句继续';
  if (!external && !ended && step !== 'motion') $('#host').replaceChildren();
  const byClip = !external && r?.action && clips.has(actionKey({ actorId: role.id }, r.action));
  $('.connected').innerHTML =
    '<i></i>' + (external ? '数字人接入' : byClip && step === 'motion' ? '本机样片' : '分镜预演');
  $('#chapter').textContent = [
    chapterName(n),
    ended ? '结局 · ' + n.name : '第 ' + pad(index + 1) + ' 场  /  ' + n.name,
  ]
    .filter(Boolean)
    .join('　/　');
  $('#backdrop').innerHTML = step === 'motion' && isFilm() ? frame(activeFrame) : scenePhoto(n);
  const blank = needsImage(n) && !external && !job && !AvatarStudio.known(role.key);
  $('.stageBlank')?.remove();
  if (blank && !focusMode && project.nodes[index] && !video)
    $('.stage').insertAdjacentHTML('beforeend', button('stagePicture', '添加分镜', 'image', 'stageBlank'));
  $('#take').textContent =
    step === 'motion'
      ? '动作 · ' + r.action.label
      : ended
        ? '终场'
        : 'TAKE  ' + pad(historyList.length + (job?.replay ? 0 : 1));
  const quote =
    step === 'interpret'
      ? '…'
      : step === 'motion'
        ? r.action.label
        : ended
          ? n.line
          : !job && (auto || r?.auto || r?.direct || (['choice','ai'].includes(n.kind) && r?.source !== n.id))
            ? n.line
            : (r?.actor === role.id && r.line) || n.line;
  const label =
    step === 'motion'
      ? byClip
        ? '本机样片'
        : '动作分镜'
      : ended
        ? page && page.name && page.name !== '旁白'
          ? page.name + ' · 结局'
          : '结局  /  ' + n.name
        : step === 'interpret'
          ? '正在理解'
          : role.name;
  $('.subtitle').innerHTML = `<span>${esc(label)}</span><div>${esc(page && step!=='motion' ? page.line : quote)}</div>`;
  AvatarStudio.syncStage();
  if (audienceMode) {
    $('.connected').textContent = role.name;
    $('#take').textContent = ended
      ? '终场'
      : auto
        ? autoLabel(n)
        : modelOn(n)
          ? '即兴演出'
          : n.mode === 'free'
            ? '自由行动 · 本地规则'
            : '选择剧情';
  }
  const prev = $('[data-cmd=undo]');
  prev.disabled = !historyList.length || !!job;
  $('#console').classList.remove('hasDecisions');
  const readingEnding = ended && page && reader.index < n.pages.length - 1;
  if (job) {
    $('#console').innerHTML =
      `<div class="speaking"><div class="row split"><b class="status">${icon('dots', 20)} ${job.replay ? '回放 · ' : ''}${{ video:'视频播放中', interpret: modelOn(n) ? '角色正在思考' : '匹配分支', speech: external ? '正在说话' : sayMode(), motion: external ? '执行动作' : byClip ? '播放样片' : AvatarStudio.hasAction(r?.action) ? '执行动作' : '动作分镜' }[step]}</b>${button('cancel', job.replay ? '停止回放' : r.auto ? pauseText : '打断本轮', 'stop', 'edge')}</div><div class="utterance">${r.auto ? autoLabel(actingNode) + ' · ' + esc(n.name) : '你说　' + esc(r.input)}</div><div class="meter"><i></i></div></div>`;
  } else if (page && (!ended || readingEnding)) {
    const pos=reader.index;
    const count=n.pages.length;
    $('#take').textContent='';
    $('#console').innerHTML=`<div class="pageControls">
      <span class="count">${pos+1} / ${count}</span>
      ${external?'':button('tts',tts?'朗读开':'朗读关',tts?'audio':'mute','minor small')}
      <span class="pageSpace"></span><small class="pageHint">点击画面或按空格</small>
      ${pos?button('prevPage','上一句','back','minor'):''}
      ${count>=3&&pos+1<count?button('skipPages',ended?'直达落幕':'跳过本段','forward','minor'):''}
      ${button('nextPage',pos+1<count?(ended?'下一幕':'下一句'):'继续','next','gold','data-read-next')}
    </div>`;
    readPage(page,role);
  } else if (auto) {
    $('#console').innerHTML =
      `<div class="speaking row split"><b class="status">${dialoguePaused ? '已暂停 · ' + autoLabel(n) : autoLabel(n)}</b><div class="row">${external || n.kind !== 'dialogue' ? '' : button('tts', sayMode(), tts ? 'audio' : 'mute', 'minor small')}${button('toggleDialogue', dialoguePaused ? resumeText : pauseText, dialoguePaused ? 'play' : 'stop', 'edge')}</div></div>`;
    if (!dialoguePaused) scheduleAdvance(n);
  } else if (ended) {
    if (page) readPage(page, role);
    const endsCount = n.pages?.length || 1;
    const stEnd = storylineStats();
    const tierMatch = /^【([^】]+)】/.exec(n.name);
    const tierText = tierMatch ? tierMatch[1] : /正统|真结局|芳华/.test(n.name) ? '真结局' : '故事结束';
    $('#console').innerHTML =
      `<div class="ending"><div><small>${esc(tierText)} · 已解锁 ${Math.min(stEnd.totalEnds, stEnd.unlockedEnds + (stEnd.d.seen.has(n.id) ? 0 : 1))} / ${stEnd.totalEnds} 结局${endsCount > 1 ? ` · 第 ${endsCount}/${endsCount} 幕` : ''}</small><h2>${esc(n.name)}</h2></div><div class="row">${endsCount > 1 ? button('prevPage', '回看尾声', 'back', 'minor') : ''}${historyList.at(-1)?.line ? button('replay', '回放末轮', 'play', 'edge') : ''}${historyList.some((a) => byId(a.source) && !playback.automatic(byId(a.source))) ? button('retryChoice', '重新选择', 'undo', 'gold') : ''}${button('reset', '从头开始', 'reset', 'edge')}</div></div>` +
      (audienceMode || focusMode
        ? `<div class="playerCoCreateBar"><span>从短视频提取动作，保存在本机动作库</span><input hidden type="file" id="coCreateVideo" accept="video/mp4,video/webm,video/quicktime"><button type="button" id="coCreateActionBtn" title="使用不超过 64 MB 的动作视频">共创动作</button></div>`
        : '');
    if ($('#coCreateActionBtn')) {
      const btn = $('#coCreateActionBtn'),
        picker = $('#coCreateVideo');
      btn.onclick = () => picker.click();
      picker.onchange = async () => {
        const file = picker.files[0];
        picker.value = '';
        if (!file) return;
        if (file.size > 64 * 1024 * 1024) return message('视频请控制在 64 MB 以内。');
        btn.disabled = true;
        btn.textContent = '正在提取动作…';
        try {
          const track = await MotionAssets.capture(file);
          const name = (file.name.replace(/\.[^.]+$/, '') || '玩家共创动作').slice(0, 48);
          const saved = (await AvatarStudio.storage('files', 'get', 'wf-catalog')) || [];
          const entry = { ...track, label: name, origin: 'player' };
          await AvatarStudio.storage('files', 'put', [entry, ...saved.filter((x) => x.id !== entry.id)], 'wf-catalog');
          message('共创动作「' + name + '」已存入本机动作库（可在工作台按玩家共创查看）');
        } catch (err) {
          message(err?.message || '共创动作提取失败，请换一段清晰的正面短视频');
        } finally {
          btn.disabled = false;
          btn.textContent = '共创动作';
        }
      };
    }
  } else {
    $('#console').innerHTML =
      `<div class="row split question"><strong>${n.kind==='ai' && !activeDetour(n) ? (modelOn(n)?'直接和角色交谈，也可以主动结束。':'当前为本地规则，可输入文字或点选出口。') : n.kind === 'choice' && !activeDetour(n) ? '你想怎么做？' : modelOn(n) && !index ? '你可以随意说，角色会接着聊。' : index ? esc(n.line) : '你想怎么做？'}</strong>${external ? '' : button('tts', sayMode(), tts ? 'audio' : 'mute', 'minor small')}</div>
  ${SceneDirection.select(n)}${suggestionBox(n)}
  <form id="composer"><input aria-label="你的台词" autocomplete="off" maxlength="300" id="say" placeholder="${modelOn(n) ? '试试提出自己的办法，或继续追问…' : n.mode === 'free' && book.flow?.story ? (activeDetour(n) ? '接下来，你想怎么做？' : /来电|电话|号码/.test(n.line) ? '也可以试试别的行动，例如「先查一下号码」' : '也可以自己提出新的行动…') : bridge?.identify ? '用自己的话回答…' : '也可以自己输入，按关键词匹配…'}"><button type="submit" class="gold" aria-label="发送">${icon('send', 20)}</button></form>`;
    $('#composer').onsubmit = (e) => {
      e.preventDefault();
      const t = $('#say').value.trim();
      if (t) perform(t);
      else $('#say').focus();
    };
  }
  if (!ended && !auto && !page && !job) {
    if (n.timeout && n.branches.length) {
      const fallbackIdx = [...n.branches.keys()].reverse().find((idx) => canTake(n.branches[idx]));
      if (fallbackIdx != null) {
        const choices=[...document.querySelectorAll('#console .suggest [data-cmd=try]')];
        const defaultButton=choices.find(el=>Number(el.dataset.index)===fallbackIdx);
        const label=n.branches[fallbackIdx].example.replace(/（超时默认）$/,'');
        if(defaultButton){
          defaultButton.textContent=label;
          defaultButton.classList.add('timedDefault');
          defaultButton.setAttribute('aria-label',label+'，超时默认选择');
        }
        $('#console').insertAdjacentHTML('afterbegin',
          `<div class="qteBar"><span class="qteLabel">${icon('clock',16)}限时抉择 <b data-qte-sec>${n.timeout.toFixed(1)}s</b></span><div class="qteTrack"><i data-qte-fill></i></div></div>`);
        const secEl=$('#console [data-qte-sec]'),fill=$('#console [data-qte-fill]');
        let last=performance.now(), remaining=n.timeout*1000;
        qteTimer=setInterval(()=>{
          if(job||nowNode()!==n||!secEl.isConnected)return clearQte();
          const now=performance.now(),delta=now-last;
          last=now;
          // Opening progress or switching away must not make a choice for the player.
          if(dialog.open||document.hidden)return;
          remaining=Math.max(0,remaining-delta);
          secEl.textContent=(remaining/1000).toFixed(1)+'s';
          fill.style.transform='scaleX('+(remaining/(n.timeout*1000))+')';
          if(!remaining){
            clearQte();
            perform(n.branches[fallbackIdx].example,fallbackIdx);
          }
        },80);

      }
    }
    if ((audienceMode || n.kind === 'choice' || flowTheater()) && modeOf(n) === 'fixed') {
      $('#composer').hidden = true;
      if (audienceMode || (flowTheater() && !theaterInspector)) {
        $('#console').classList.add('hasDecisions');
        document.querySelectorAll('#console .suggest [data-cmd=try]').forEach((el, i) => {
          if (i < 9) {
            el.dataset.shortcut = i + 1;
            el.setAttribute('aria-keyshortcuts', String(i + 1));
          }
        });
      }
    } else {
      offerSpeechInput();
      if (flowTheater() && !theaterInspector) {
        document.querySelectorAll('#console .suggest [data-cmd=try]').forEach((el, i) => {
          if (i < 9) {
            el.dataset.shortcut = i + 1;
            el.setAttribute('aria-keyshortcuts', String(i + 1));
          }
        });
      }
    }
  }
  saveDiscovery(n);
  const slBtn = $('[data-cmd=storyline]');
  if (slBtn) {
    const st = storylineStats();
    slBtn.disabled=!!job;
    slBtn.title='已解锁 '+st.unlockedEnds+' / '+st.totalEnds+' 个结局';
    slBtn.innerHTML = icon('route') + esc(`故事线 · ${st.pct}%`);
  }
  if (!ended && !auto) $('#console').insertAdjacentHTML('afterbegin', detourStatus(n));
  if (unsent && $('#say')) $('#say').value = unsent;
  if (!audienceMode) monitor();
  lock();
  prev.disabled = !historyList.length || !!job;
}
function monitor() {
  const n = nowNode(),
    r = job?.record || historyList.at(-1),
    pending = !!job,
    stage = job?.phase,
    last = !pending && r,
    logs = sub === 'logs';
  const head = `<div class="monitorTabs">${button('live', '导演监看', 'dots', logs ? '' : 'chosen')}${button('logs', '记录 ' + historyList.length, 'clock', logs ? 'chosen' : '')}</div>`;
  if (logs) {
    $('#monitor').innerHTML =
      head +
      `<div class="log"><div class="row split"><span>本场排演</span>${button('exportlog', '导出记录', 'download', 'minor small', !historyList.length ? 'disabled' : '')}</div>${
        historyList.length
          ? historyList
              .slice()
              .reverse()
              .map(
                (a, i) =>
                  `<article><div class="row split"><b>${pad(historyList.length - i)}　${esc(a.name)}</b><small>${a.elapsed} ms</small></div>${a.auto ? '' : '<p>你　' + esc(a.input) + '</p>'}<p>角色　${esc(a.line || '—')}</p><small>${esc(a.reason)} · ${esc(a.action?.label || '无动作')} · ${esc(a.outcome)}</small><small>${a.marks.map((m) => esc(m.name) + ' ' + m.ms + 'ms').join('　')}</small>${turnButtons(a, historyList.length - i - 1)}</article>`,
              )
              .join('')
          : '<p class="hint">完成一次互动后，这里会显示分支依据、台词、动作和各阶段用时。</p>'
      }</div>`;
    return;
  }

  const movie = r?.auto && stageNode(r.source)?.kind === 'video';
  let steps = [
    [
      r?.auto ? autoLabel(stageNode(r.source)) : '理解输入',
      r
        ? r.name + ' · ' + r.reason
        : modelOn(n)
          ? '可停留交谈或推进剧情'
          : bridge?.identify
            ? '模型判定分支'
            : '本地关键词匹配',
    ],
    [
      movie ? '静音播放' : '角色说话',
      movie ? '视频完整播放后继续' : r?.direct ? '直接进入下一节点' : r?.emotion ? r.emotion + ' · ' + (r.mode || sayMode()) : '等台词结束',
    ],
    [
      '执行动作',
      r
        ? r.action?.label
          ? (r.actionSource === 'player'
              ? '玩家自选 · '
              : r.actionSource === 'auto'
                ? 'AI 自动 · '
                : r.actionSource === 'branch'
                  ? '剧情 · '
                  : '') +
            (r.clip ? '样片 · ' : external ? '' : AvatarStudio.hasAction(r.action) ? '三维 · ' : '分镜 · ') +
            r.action.label
          : r.direct ? '无额外动作' : '本轮只对话'
        : modelOn(n) && motionOptions(n).items.length
          ? 'AI 随台词选择，分支动作优先'
          : '按分支调用动作',
    ],
    ['更新剧情', last ? r.outcome : '完成后才写入进度'],
  ];
  const incomplete = last && r.status !== 'completed';
  let current = incomplete ? 0 : pending ? ['interpret', movie ? 'video' : 'speech', 'motion'].indexOf(stage) : last ? 4 : 0;
  $('#monitor').innerHTML =
    head +
    `${liveMonitor(n)}<div class="panelBlock"><div class="row split"><h3>演出顺序</h3><span class="state">${job?.replay ? '回放中' : pending ? '进行中' : incomplete ? '剧情未变' : last ? '本轮结束' : '等待输入'}</span></div>
 <ol>${steps.map(([t, d], i) => `<li class="${i === current ? 'current' : i < current ? 'done' : ''}"><span>${i < current ? icon('check', 13) : i + 1}</span><div><b>${t}</b><small>${esc(d)}</small></div></li>`).join('')}</ol>
 </div><div class="panelBlock bottom"><div class="row split"><h3>${n.ending ? '本次路径' : '当前分支'}</h3>${button('here', '编辑', 'pen', 'minor small')}</div>
 ${
   n.ending
     ? `<p class="trail">${[project.nodes[stageIndex].name, ...historyList.filter((a) => a.committed).map((a) => a.target)].map(esc).join('　›　')}</p>`
     : n.branches
         .map((b) => {
           const ac = findAction(b.actionId);
           return `<div class="mini ${canTake(b) ? '' : 'gateOff'}">${ac && isFilm() ? frame(ac.shot) : scenePhoto(stageNode(b.to))}<div><b>${esc(b.name)}</b> <small>${esc([!canTake(b) ? '锁定' : ac?.label || '对话', flagDesc(b)].filter(Boolean).join(' · '))}</small></div>${icon('arrow', 13)}<span>${esc(stageNode(b.to)?.name)}</span></div>`;
         })
         .join('')
 }
 ${historyList.length && !job && !incomplete && !n.ending && !r?.localReturn && r?.line ? button('replay', '回放末轮', 'play', 'edge full') : ''}</div>`;
}
function norm(s) {
  return s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}
async function classify(n, input, signal) {
  if (bridge?.identify && n.mode !== 'fixed') {
    const id = await bridge.identify(
      {
        actor: SceneDirection.actor(n).id,
        node: n.id,
        input,
        options: n.branches.map((b) => ({ id: b.id, name: b.name, example: b.example })),
        history: historyList
          .filter((a) => a.status === 'completed' && (!a.auto || a.line))
          .slice(-8)
          .map((a) => ({ input: a.input, line: a.line, committed: a.committed })),
      },
      signal,
    );
    const b = n.branches.find((b) => b.id === id);
    if (id != null && !b) throw Error('模型返回的分支不在当前场景中');
    return [b, b ? '模型判定' : '未能确定'];
  }
  const q = norm(input);
  const ex = n.branches.filter((b) => norm(b.example) === q && q);
  if (ex.length === 1) return [ex[0], '示例匹配'];
  const matches = n.branches
    .map((b) => [
      b,
      b.keywords
        .split(/[,，]/)
        .map(norm)
        .filter((w) => w && q.includes(w))
        .sort((a, b) => b.length - a.length)[0],
    ])
    .filter((p) => p[1]);
  if (matches.length !== 1) return [null, matches.length ? '多种意图' : '未命中关键词'];
  const [candidate, w] = matches[0],
    before = q.slice(0, q.indexOf(w));
  if (/(别|不能|不许|不想|没有|不要|不|没|停下|禁止)$/.test(before)) return [null, '疑似否定'];
  return [candidate, '命中「' + w + '」'];
}
async function perform(input, branchIndex, prev, returning = false) {
  if (job || (nowNode().ending && !prev) || (!prev && playback.automatic(nowNode()) && input !== '')) return;
  clearNotice();
  clearQte();
  const n = nowNode(),
    start = tick();
  if (!playback.automatic(n) && !prev) playback.clear();
  const chosenMove = !prev && !returning && !playback.automatic(n) ? $('#roundMotion')?.value : '';
  const record = prev
    ? copy(prev)
    : {
        source: n.id,
        status: 'pending',
        before: { ...world },
        chapter: briefChapter(n),
        input,
        ...(playback.automatic(n) ? { auto: true } : {}),
        ...(returning ? { manualReturn: true } : {}),
        name: '判定中',
        reason: '等待',
        actor: n.pages ? SceneDirection.speaker(n.pages.at(-1)).id : SceneDirection.actor(n).id,
        mode: sayMode(),
        marks: [],
        committed: false,
      };
  const task = (job = {
    record,
    started: start,
    phase: prev ? 'speech' : 'interpret',
    controller: new AbortController(),
    replay: !!prev,
    draft: returning ? $('#say')?.value || '' : undefined,
  });
  const mark = (name) => record.marks.push({ name, ms: Math.round(tick() - start) });
  let timer, fail, detour;
  try {
    if (!prev) {
      refresh();
      let [b, reason, proposed, motionTurn, detail] = await Promise.race([
        decide(n, input, branchIndex, task.controller.signal, returning),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('理解输入超时')), modelOn(n) ? 28000 : 12000);
        }),
      ]);
      clearTimeout(timer);
      if (job !== task) return;
      detour = detail;
      const turnProject = MotionLibrary.forPlan(runtimeProject(), motionTurn);
      const plan = StoryRuntime.plan(
        turnProject,
        index,
        record.before,
        b?.id,
        proposed,
        motionTurn?.automatic ? { automatic: true, candidates: motionTurn.ids } : undefined,
        visitedScenes(),
      );
      const manual = SceneDirection.resolve(
        n, project.nodes[plan.dest] ? plan : { ...plan, dest: index }, chosenMove, returning,
      );
      if (manual) plan.action = manual;
      if (external && plan.action?.use === 'preview')
        throw Error('该动作只有预演时序，请先在动作库绑定真实动作');
      b = plan.branch;
      const { action: a, dest, kind, change } = plan;
      Object.assign(record, {
        name: b?.name || (proposed ? '自由交谈' : '请求澄清'),
        improvised: !!proposed,
        kind,
        gestureId: manual?.id || proposed?.gestureId || null,
        actionSource: manual
          ? 'player'
          : b?.actionId
            ? 'branch'
            : proposed?.gestureId
              ? motionTurn?.automatic
                ? 'auto'
                : 'scene'
              : 'none',
        change,
        reason: record.auto ? autoLabel(n) : reason,
        direct: record.auto ? n.kind !== 'dialogue' || !!n.pages : !!b?.direct && !proposed,
        branch: b?.id || '',
        emotion: proposed?.emotion || b?.emotion || '等候',
        line: record.auto
          ? n.kind === 'dialogue' ? n.pages?.at(-1)?.line || n.line : ''
          : b?.direct && !proposed
            ? ''
            : proposed?.line || b?.line || '我没太听明白。你希望我怎么做？',
        action: a ? copy(a) : null,
        clip: a && clips.has(actionKey({ actorId: record.actor }, a)) && !external,
        target: turnProject.nodes[dest].name,
        targetId: turnProject.nodes[dest].id,
        dest,
      });
      mark('判定');
      if (bridge?.compose && b && !record.direct && !record.auto && !proposed && n.mode !== 'fixed') {
        const line = await Promise.race([
          bridge.compose(
            {
              actor: record.actor,
              node: n.id,
              input,
              branch: b.id,
              draft: b.line,
              emotion: b.emotion,
              actionId: record.action?.id || '',
            },
            task.controller.signal,
          ),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('生成台词超时')), 12000);
          }),
        ]);
        if (job !== task) return;
        if (typeof line !== 'string' || !line.trim() || line.length > 180) throw Error('生成的台词无效');
        record.line = line.trim();
        mark('台词就绪');
      }
    }
    if (n.kind === 'video' && !prev) {
      if (!n.videoId) throw Error('视频节点尚未添加素材');
      task.phase = 'video';
      mark('播放视频');
      refresh();
      const signal = task.controller.signal;
      await StoryRuntime.playMovie(
        $('.stage'),
        (video) => VideoLibrary.attach(video, n.videoId, signal),
        signal,
        videoPosition,
      );
      if (task !== job) return;
      videoPosition = 0;
      mark('视频结束');
    }
    const result = await engine.run(record, (phase) => {
      if (job !== task) return;
      if (phase === 'speech' || phase === 'motion') {
        task.phase = phase;
        mark(phase === 'speech' ? '说话' : '动作');
        refresh();
      }
    });
    if (job !== task) return;
    if (!result.ok) throw Error(result.error || '排演中止');
    if (!prev) {
      if (n.pages) reader.seek();
      applyRound(record, detour);
      mark('结束');
    }
  } catch (error) {
    if (job !== task) return;
    task.controller.abort();
    record.status = 'failed';
    record.outcome = '失败 · 剧情未变';
    record.error = String(error.message || error);
    mark('失败');
    if (record.auto) { dialoguePaused = true; videoPosition = 0; }
    fail = true;
    message(record.error.replace(/[。，]+$/, '') + '，剧情未推进。');
  } finally {
    clearTimeout(timer);
    if (job === task) {
      if (!prev) {
        record.elapsed = Math.round(tick() - start);
        historyList.push(record);
        if (!fail) displayed = record;
      }
      job = null;
      refresh();
      if (returning && $('#say')) $('#say').value = task.draft;
      else if (fail && $('#say')) $('#say').value = input;
    }
  }
}
function cancel() {
  if (!job) return;
  const old = job;
  if (old.record.auto && !old.replay) {
    if (old.phase === 'video') videoPosition = $('.stage > video')?.currentTime || 0;
    dialoguePaused = true;
    job = null;
    old.controller.abort();
    engine.cancel();
    refresh();
    return;
  }
  job = null;
  old.controller.abort();
  engine.cancel();
  if (!old.replay) {
    const a = old.record;
    a.elapsed = Math.round(tick() - old.started);
    a.marks.push({ name: '打断', ms: a.elapsed });
    a.status = 'aborted';
    a.outcome = '已打断 · 剧情未变';
    a.committed = false;
    historyList.push(a);
  }
  refresh();
  if ($('#say') && !old.replay) $('#say').value = old.draft ?? old.record.input;
  message(old.replay ? '已停止回放' : '已打断，保留原剧情进度');
}
const input = (o, k, label, addr = '', type = 'text') =>
  `<label>${label}<input type="${type}" data-bind="${addr}${k}" value="${esc(o[k])}"></label>`;
const opts = (pairs, value) =>
  pairs
    .map(([id, label]) => `<option value="${esc(id)}" ${value === id ? 'selected' : ''}>${esc(label)}</option>`)
    .join('');
const pick = (addr, key, label, choices, value) =>
  `<label>${label}<select data-bind="${addr}${key}">${opts(choices, value)}</select></label>`;
const block = (o, k, label, addr = '') =>
  `<label>${label}<textarea rows="2" data-bind="${addr}${k}">${esc(o[k])}</textarea></label>`;
const keyId = (prefix) => prefix + '_' + Date.now().toString(36);

function catalogDialog() {
  const source = draft,
    pose = cur().pose;
  const hasSDK = typeof bridge?.listActions === 'function';
  modal(
    '批量导入动作',
    `<p>可复用其他工程的动作。仅导入编号、名称和表演设置，保留当前剧本和视频。</p>
   <div class="catalogBtns">${button('loadCatalog', '选择 JSON 文件', 'upload', 'outlineBtn')}${hasSDK ? button('sdkCatalog', '读取数字人动作', 'motion', 'outlineBtn') : ''}
   <input type="file" id="catalogFile" hidden accept=".json,application/json"></div>
   <div class="row catalogLinks">${button('getTemplate', '下载模板', 'download', 'minor small')}${draft.actions.length ? button('getCatalog', '导出当前动作清单', 'download', 'minor small') : ''}</div>
   <div id="catalogPreview" aria-live="polite">支持工程备份、运行时数据和动作数组。缺失姿态时采用「${esc(pose)}」。相同 ID 自动跳过。</div>
   <div class="row right">${button('close', '取消', '', 'outlineBtn')}${button('addCatalog', '加入动作草稿', 'plus', 'primary', 'disabled')}</div>`,
  );
  const file = $('#catalogFile'),
    view = $('#catalogPreview'),
    add = $('[data-cmd=addCatalog]');
  const clicks = (name, handler) => (dialog.querySelector('[data-cmd=' + name + ']').onclick = handler);
  clicks('getTemplate', () =>
    download(
      {
        actions: [
          { id: 'nod_soft', label: '轻轻点头', from: pose, to: pose, use: 'gesture', shot: 'face', ms: 1200 },
          { id: 'turn_page', label: '翻至下一页', from: pose, to: pose, use: 'plot', shot: 'face', ms: 1800 },
        ],
      },
      '动作导入模板',
    ),
  );
  if (draft.actions.length)
    clicks('getCatalog', () =>
      download({ actions: source.actions.map((a) => ({ ...a, use: MotionLibrary.usage(a) })) }, '动作清单'),
    );
  let ctrl,
    items = [];
  const valid = () => dialog.open && view.isConnected && source === draft;
  dialog.addEventListener('close', () => ctrl?.abort(), { once: true });
  const read = async (loader) => {
    ctrl?.abort();
    const pending = (ctrl = new AbortController());
    add.disabled = true;
    view.textContent = '正在核对动作…';
    view.className = '';
    const timer = setTimeout(() => {
      pending.abort();
      if (ctrl === pending && valid()) view.textContent = '读取超时，请检查数字人连接后重试。';
    }, 15000);
    try {
      const raw = await loader(pending.signal);
      if (!valid() || pending.signal.aborted) return;
      const out = ActionCatalog.preview(raw, source, pose);
      items = out.items;
      const general = items.filter((a) => a.use === 'gesture').length;
      view.innerHTML = `<b>${items.length ? '新增 ' + items.length + ' 项' : '没有新增动作'} · 跳过 ${out.skipped} 项</b>
        <p>${general} 项通用表演可供同姿态场景自动匹配。请将影响剧情的动作设为「剧情操作」。</p>
        <div class="catalogRows">${items.map((a) => `<div><span>${esc(a.label)}<small>${esc(a.id)}</small></span><span>${esc(a.from)}${a.from === a.to ? '' : ' → ' + esc(a.to)}</span><span>${{ gesture: '通用表演', preview: '仅预演', plot: '剧情操作' }[a.use]}</span></div>`).join('')}</div>`;
      add.disabled = !items.length;
    } catch (err) {
      if (valid() && !pending.signal.aborted) {
        view.className = 'catalogError';
        view.textContent = '未导入。' + (err.message || '请核对文件或数字人接口。');
      }
    } finally {
      clearTimeout(timer);
    }
  };
  clicks('loadCatalog', () => file.click());
  file.onchange = () => {
    const f = file.files[0];
    file.value = '';
    if (f)
      read(async () => {
        if (f.size > 8 * 1024 * 1024) throw Error('请选择 8 MB 以内的文件。');
        return f.text();
      });
  };
  if (hasSDK)
    clicks('sdkCatalog', () => read((signal) => bridge.listActions({ actor: source.actorId }, signal)));
  add.onclick = () => {
    if (!valid() || add.disabled || !items.length) return;
    selected = source.actions.length;
    source.actions.push(...items);
    dialog.close();
    editPage();
    window.scrollTo(0, 0);
    message('已加入 ' + items.length + ' 个动作，核对后请点击「保存动作」');
  };
}

function actionPoster(a) {
  const use = MotionLibrary.usage(a);
  if (isFilm() && use === 'plot' && a.shot !== 'face') return frame(a.shot) + '<span>静态预演</span>';
  const label = { gesture: '通用表演', preview: '仅预演', plot: '剧情操作' }[use];
  return `<div class="gesturePoster">${icon('motion', 32)}<b>${esc(a.label || '新动作')}</b><small>${label} · ${esc(a.from)} · ${esc(a.ms / 1000)} 秒</small></div>`;
}
function actionUsage(a, p) {
  const fixed = p.nodes.flatMap((n) =>
    n.branches.filter((b) => a.id && b.actionId === a.id).map((b) => esc(n.name) + ' / ' + esc(b.name)),
  );
  const eligible = p.nodes.filter(
    (n) =>
      freeNode(n) &&
      n.pose === a.from &&
      n.pose === a.to &&
      (n.gestures ? n.gestures.includes(a.id) && a.use !== 'plot' : MotionLibrary.usage(a) === 'gesture'),
  );
  return `<b>使用范围</b><p>可供 ${eligible.length} 个场景选用，${fixed.length} 个分支固定使用</p>${
    eligible.length
      ? '<small>AI 可选　' +
        eligible
          .slice(0, 8)
          .map((n) => esc(n.name))
          .join('、') +
        (eligible.length > 8 ? '…' : '') +
        '</small>'
      : ''
  }${fixed.length ? '<small>固定执行　' + fixed.join('　·　') + '</small>' : ''}`;
}
function actionTile(a) {
  return isFilm() && MotionLibrary.usage(a) === 'plot' && a.shot !== 'face'
    ? frame(a.shot)
    : `<i class="actIcon ${MotionLibrary.usage(a)}">${icon('motion', 20)}</i>`;
}
function editPage() {
  const p = draft,
    m = tab === 'motion',
    list = m ? p.actions : p.nodes,
    entry = list[selected];
  const q = 'actions.' + selected + '.';
  const editor = !entry
    ? ''
    : `<div class="library"><div class="actionMedia"><div class="poster">${actionPoster(entry)}</div><div id="clipArea" class="branch"></div></div><div class="stack">${input(entry, 'label', '动作名称', q)}
 ${input(entry, 'id', '动作 ID · 对应资产编号', q)}
 <label>动作用途<select data-bind="${q}use">${opts([['gesture', '通用表演 · AI 自动选择'], ['plot', '剧情操作 · 仅在指定分支执行'], ...(entry.use === 'preview' ? [['preview', '仅用于分镜预演']] : [])], MotionLibrary.usage(entry))}</select></label>
 <div class="two">${input(entry, 'from', '起始姿态', q)}${input(entry, 'to', '结束姿态', q)}</div>
 <div class="two">${pick(
   q,
   'shot',
   '预演分镜',
   [
     ['face', '角色近景'],
     ['play', '播放键'],
     ['mail', '信封'],
     ['keep', '抽屉'],
   ],
   entry.shot,
 )}${input(entry, 'ms', '模拟时长（毫秒）', q, 'number')}</div></div></div>
 <div class="usedIn">${actionUsage(entry, p)}</div>`;
  $('#app').innerHTML =
    `<div class="stageHead"><div><h1>${m ? '动作库' : '剧本编排'}</h1><p>${m ? '添加一次通用动作，AI 在相同姿态的场景中自动选用。' : '为每种意图设置回应、动作和去向。应用修改后从头排演。'}</p></div><div class="row">${button('catalog', '批量导入', 'upload', 'outlineBtn')}${button('create', '新增', 'plus', 'outlineBtn')}${button('discard', '放弃', 'reset', 'minor')}${button('apply', '保存动作', 'check', 'gold')}</div></div>
 <div class="editor"><aside class="navList"><div class="row split"><b>${m ? '动作' : '剧情节点'} · ${list.length}</b></div>
 ${list.map((a, i) => `<button class="navItem ${i === selected ? 'on' : ''}" data-cmd="choose" data-index="${i}">${m ? actionTile(a) : `<span class="number">${pad(i + 1)}</span>`}<span><b>${esc(a.name || a.label)}</b><small>${m ? esc(a.id) : a.ending ? '结局' : a.branches.length + ' 条分支'}</small></span>${!m && a.ending ? icon('end') : ''}</button>`).join('')}</aside>
 <div class="editorForm">${entry ? `<div class="row split"><h2>${m ? '动作属性' : sceneName(entry) + ' · ' + esc(entry.id)}</h2>${selected || m ? button('remove', '删除', 'close', 'minor small') : ''}</div>${editor}` : '点击「新增」添加第一个通用动作。'}
 <div role="alert" id="errors" tabindex="-1"></div><div class="row right">${button('apply', '保存动作', 'check', 'gold')}</div></div></div>`;
  showClipEditor();
  const nav = $('.navList'),
    item = nav.querySelector('.navItem.on');
  if (item) {
    if (nav.scrollWidth > nav.clientWidth)
      nav.scrollLeft += item.getBoundingClientRect().left - nav.getBoundingClientRect().left - 12;
    if (nav.scrollHeight > nav.clientHeight)
      nav.scrollTop += item.getBoundingClientRect().top - nav.getBoundingClientRect().top - 50;
  }
}
function showActionErrors(errs) {
  const problem = checkProject.firstActionIssue(draft);
  if (problem && selected !== problem.i) {
    selected = problem.i;
    editPage();
  }
  const box = $('#errors');
  box.textContent = errs.join(' ');
  const field =
    problem && document.querySelector('[data-bind="actions.' + problem.i + '.' + problem.key + '"]');
  if (field) {
    field.closest('label').insertAdjacentElement('beforebegin', box);
    field.focus({ preventScroll: true });
    field.setAttribute('aria-invalid', 'true');
  }
  box.scrollIntoView({ block: 'center' });
}
function bindInput(e) {
  const f = e.target;
  if (!draft || !f.dataset.bind) return;
  const parts = f.dataset.bind.split('.'),
    k = parts.pop(),
    o = parts.reduce((ref, k) => ref[k], draft);
  o[k] = f.type === 'number' ? Number(f.value) : f.value;
  if (tab === 'motion') {
    $('#errors').textContent = '';
    $('.editorForm [aria-invalid]')?.removeAttribute('aria-invalid');
    if (k === 'id') for (const { ref, key } of bindings.get(o) || []) ref[key] = o.id;
    if (!clipSession.get(o) || external) $('.poster').innerHTML = actionPoster(o);
    $('.usedIn').innerHTML = actionUsage(o, draft);
    const nav = document.querySelectorAll('.navItem')[selected];
    if (!nav) return;
    nav.querySelector('b').textContent = o.label;
    nav.querySelector('small').textContent = o.id;
    if (['shot', 'use', 'label', 'from', 'to'].includes(k)) nav.firstElementChild.outerHTML = actionTile(o);
  } else if (k === 'name' && !f.dataset.bind.includes('branches'))
    document.querySelectorAll('.navItem')[selected].querySelector('b').textContent = o.name;
}
