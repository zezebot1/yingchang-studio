// Offline, standalone player. Build a presentation-only snapshot of a validated v1 project.
(function () {
  'use strict';

  // Storage namespace only. Keep it stable when the same story gets a new render.
  function fingerprint(project, film) {
    const ids = project.nodes.map(n => [n.id, ...n.branches.map(b => b.id)]);
    const key = JSON.stringify([project.actorId, ids, (project.variables || []).map(v => v.id), film],
      (k, v) => k === 'still' || k === 'clip' || k === 'videos' ? undefined : v);
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < key.length; i++) {
      const c = key.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x5bd1e995);
      b ^= b >>> 15;
    }
    return [a, b].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
  }

  // Only numeric, relative head rotations are portable. Never serialize raw
  // capture metadata, original footage or author-supplied bone bindings.
  function exportCapture(asset) {
    const invalid = () => { throw Error('提取的头部动作无效，请在创作画布重新提取。'); };
    const { v, id, ms, frames } = asset;
    if (v !== 1 || typeof id !== 'string' || !/^capture_[A-Za-z0-9_-]{1,48}$/.test(id) ||
        !Number.isInteger(ms) || ms < 500 || ms > 12000 ||
        !Array.isArray(frames) || frames.length < 3 || frames.length > 241) invalid();
    let last = -1;
    const rotations = frames.map((row, i) => {
      if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isFinite)) invalid();
      const [time, pitch, yaw, roll] = row;
      if (time <= last || Math.abs(pitch) > 45 || Math.abs(yaw) > 65 || Math.abs(roll) > 35 ||
          (!i && time !== 0) || ((!i || i === frames.length - 1) && (pitch || yaw || roll))) invalid();
      last = time;
      return [time, pitch, yaw, roll];
    });
    if (Math.abs(last - ms / 1000) >= 0.00001) invalid();
    return { v, id, ms, frames: rotations };
  }

  function bundle(project, actionClips, stills, avatar, direction, guests, videos) {
    if (project.version !== 1) throw Error('播放器需要第 1 版工程。');
    const { title, actor, setup } = project;
    const nodeIndex = new Map(project.nodes.map((n, i) => [n.id, i]));
    const chapters = project.chapters || [], variables = project.variables || [];
    const chapterIndex = new Map(chapters.map((c, i) => [c.id, i]));
    const variableIndex = new Map(variables.map((v, i) => [v.id, i]));
    if (variableIndex.size !== variables.length || variables.some(v =>
      !Number.isInteger(v.initial) || v.initial < 0 || v.initial > 10))
      throw Error('请核对剧情变量编号和初始值。');
    function rule(value, field) {
      if (value == null) return;
      const key = variableIndex.get(value.key), amount = value[field];
      if (key === undefined || !Number.isInteger(amount) || (field === 'min' && (amount < 0 || amount > 10)))
        throw Error('请核对分支条件和变量变化。');
      const out = { key, [field]: amount };
      if (field === 'min' && Object.hasOwn(value, 'max')) {
        if (!Number.isInteger(value.max) || value.max < amount || value.max > 10)
          throw Error('请核对分支上限条件。');
        out.max = value.max;
      }
      return out;
    }
    const videoValues = [], videoIndex = new Map();
    function videoRef(id) {
      if (videoIndex.has(id)) return videoIndex.get(id);
      const src = id && videos && Object.hasOwn(videos,id) && videos[id];
      if (typeof src !== 'string' || !/^data:video\/(?:mp4|webm);base64,[a-zA-Z0-9+/]+=*$/i.test(src))
        throw Error('视频节点缺少可用的 MP4 或 WebM 文件，请重新选择后再导出。');
      const index = videoValues.push(src) - 1;
      videoIndex.set(id,index);
      return index;
    }
    function changeFor(setting) {
      if (!setting || (Object.hasOwn(setting,'value') === Object.hasOwn(setting,'delta')))
        throw Error('变量节点需要设置数值。');
      const field = Object.hasOwn(setting,'value') ? 'value' : 'delta';
      const result = rule(setting, field);
      if (result[field] > 10 || result[field] < (field === 'value' ? 0 : -10))
        throw Error('变量节点的值越界。');
      return result;
    }
    const actions = [], actionIndex = new Map();
    const used = new Set(project.nodes.flatMap(n => n.branches.map(b => b.actionId)));
    const casting = new Map(direction.map(d => [d.id,d])), roles = new Map(), moves = new Map();
    const byAction = new Map(project.actions.map(a => [a.id,a]));
    for (const n of project.nodes) {
      for(const p of n.pages||[]) if(p.key&&(p.driver||p.key)!==project.actorId&&!roles.has(p.key))roles.set(p.key,roles.size);
      const d = casting.get(n.id);
      if (!d) continue;
      if (d.key && (d.driver || d.key) !== project.actorId && !roles.has(d.key)) roles.set(d.key,roles.size);
      if (n.ending) continue;
      const list = project.actions.filter(a => d.moves?.includes(a.id) && a.use === 'gesture' &&
        a.from === n.pose && a.to === n.pose).map(a => a.id);
      if (list.length) moves.set(n.id,list);
      for (const id of list) used.add(id);
    }
    for (const { id, label, ms, shot } of project.actions) {
      if (!used.has(id)) continue;
      const clip = actionClips && Object.prototype.hasOwnProperty.call(actionClips, id)
        ? actionClips[id] : '';
      if (clip && (typeof clip !== 'string' ||
        !/^data:video\/(mp4|webm)(?:;codecs=[a-zA-Z0-9.,_ -]+)?;base64,[a-zA-Z0-9+/]+=*$/i.test(clip))) {
        throw Error('请使用嵌入式 MP4 或 WebM 视频。');
      }
      actionIndex.set(id, actions.length);
      actions.push({ label, ms, shot, clip });
    }
    function sceneStill(id) {
      if (!stills || !Object.prototype.hasOwnProperty.call(stills, id)) return;
      const image = stills[id];
      if (image == null || image === '') return;
      if (typeof image !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(image))
        throw Error('场景分镜需要嵌入式 JPEG、PNG 或 WebP 图像。');
      return image;
    }
    // Keep authoring IDs private. The player uses a scene's ordinal as its local ID.
    function prerequisite(branch, source) {
      if (!Object.hasOwn(branch, 'requires')) return;
      const index = nodeIndex.get(branch.requires);
      if (index === undefined || branch.requires === source || project.nodes[index].ending)
        throw Error('请先核对分支的前置场景。');
      return String(index);
    }
    const nodes = project.nodes.map(({ id, name, line, ending, branches, chapterId, kind, mode, videoId, setVariable, pages, timeout }) => ({
      ...(pages ? {pages:pages.map(p=>({line:p.line, performer:p.name||actor, guest:roles.get(p.key), textOnly:!!p.name&&!p.key}))} : {}),
      ...(kind==='video' ? {movie:videoRef(videoId)} : {}),
      ...(timeout ? { timeout } : {}),
      ...(kind ? {kind,buttonsOnly:kind==="choice" && mode==="fixed"} : {}),
      name, line, ending, still: sceneStill(id), chapter: chapterIndex.get(chapterId) ?? 0,
      ...(casting.get(id)?.key ? {performer: casting.get(id).name, guest: roles.get(casting.get(id).key)} : {}),
      ...(moves.has(id) ? {moves: moves.get(id).map(key=>actionIndex.get(key))} : {}),
      choices: branches.map(branch => {
        const { example, keywords, line, to, actionId, gate, gates, effect, effects } = branch;
        if (!nodeIndex.has(to) || (actionId && !actionIndex.has(actionId)))
          throw Error('请先核对分支目标与动作。');
        const packed = { example, keywords, line,...(branch.direct?{direct:true}:{}), next: nodeIndex.get(to), action: actionIndex.get(actionId),
          ...(moves.has(id) && ((actionId && byAction.get(actionId)?.use !== 'gesture') ||
             project.nodes[nodeIndex.get(id)].pose !== project.nodes[nodeIndex.get(to)].pose) ? {fixed:true} : {}),
          gate: rule(gate, 'min'), effect: kind==='variable'?changeFor(setVariable):rule(effect, 'delta'), requires: prerequisite(branch, id) };
        if (gates?.length) packed.gates = gates.map(g => rule(g, 'min'));
        if (kind !== 'variable' && effects?.length) packed.effects = effects.map(ef => rule(ef, 'delta'));
        if (Object.hasOwn(branch, 'unless')) packed.unless = prerequisite({ requires: branch.unless }, id);
        return packed;
      }),
    }));
    const film = {
      title, actor, setup, nodes, actions, ...(videoValues.length?{videos:videoValues}:{}),
      chapters: chapters.map(c => c.title), initial: variables.map(v => v.initial),
      localBranches: project.nodes.some(n => n.mode === 'guided' || n.mode === 'free'),
    };
    film.fingerprint = fingerprint(project, film);
    function packAvatar(model) {
      const { bytes, format, room = '', clips = [], custom = [] } = model;
      if (!['glb', 'ply', 'splat'].includes(format) || typeof bytes !== 'string' ||
          bytes.length > 89478488 || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes) ||
          bytes.length % 4 !== 0 || !Array.isArray(clips))
        throw Error('请使用 64 MB 以内的嵌入式 GLB、PLY 或 SPLAT 数字人。');
      if (typeof room !== 'string' || (room && !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(room)))
        throw Error('数字人背景需要嵌入式 JPEG、PNG 或 WebP 图像。');
      const tracks = actions.map(() => null);
      for (const c of format === 'glb' ? clips : []) {
        if (!actionIndex.has(c?.id)) continue;
        const i = actionIndex.get(c.id);
        if (tracks[i] || typeof c.name !== 'string' || !c.name.trim()) throw Error('请检查数字人动作轨道名称或重复绑定。');
        tracks[i] = c.name;
      }
      const packed = { bytes, format, room, tracks };
      if (format === 'glb') {
        if (!Array.isArray(custom)) throw Error('请检查自定义动作列表。');
        const captures = new Map();
        for (const c of custom) {
          if (!c || typeof c.id !== 'string' || !actionIndex.has(c.id)) continue;
          const i = actionIndex.get(c.id);
          if (actions[i].clip) continue;
          if (captures.size >= 74 || captures.has(c.id) || (tracks[i] && tracks[i] !== c.id))
            throw Error('请检查自定义动作数量与重复绑定。');
          captures.set(c.id, exportCapture(c));
          tracks[i] = c.id;
        }
        if (captures.size) packed.custom = [...captures.values()];
      }
      return packed;
    }
    if (avatar) {
      film.avatar = packAvatar(avatar);
      if (roles.size) film.guests = [...roles.keys()].map(key => {
        const guest = guests.get(key);
        if (!guest) throw Error('缺少本场角色，请回到角色库检查。');
        return packAvatar(guest);
      });
    }
    return JSON.stringify(film).replace(/</g, '\\u003c');
  }

  async function loadAvatar(data) {
    const host = document.getElementById('avatarStage');
    let viewer;
    try {
      if (data.room) host.style.setProperty('--av-room', 'url("' + data.room + '")');
      const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(data.bytes) :
        Uint8Array.from(atob(data.bytes), c => c.charCodeAt(0));
      viewer = window.YingViewer.mount(host, { stage: true });
      await viewer.load(bytes.buffer, data.format, data.format === 'glb' ? data.custom || [] : []);
      host.classList.add('ready');
      return {play: (...args)=>viewer.play(...args), release:()=>viewer.dispose?.()};
    } catch {
      viewer?.dispose?.();
      document.getElementById('notice').textContent = '数字人加载失败。请检查浏览器的 WebGL 支持后重新打开。';
      return null;
    }
  }

  // This function runs in the exported document. No reference to the authoring page survives.
  function play(allowed, next, playback, playMovie, hasIdle, mountActor) {
    'use strict';
    const el = id => document.getElementById(id);
    const film = JSON.parse(el('film').textContent);
    el('film').remove();
    document.title = el('title').textContent = film.title;
    const deck = el('deck'), input = el('say'), choices = el('choices'), frame = el('frame');
    const fallback = document.body.className;
    const pad = n => String(n).padStart(2, '0');
    const norm = s => s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
    const storageKey = 'yingchang:player:1:' + film.fingerprint;
    let memory = [], values = film.initial.slice(), saved = null;
    let visited = new Set(['0']);
    let scene = 0, job = null, narration = false, playTimer, qteTimer = null, moviePosition = 0;
    const clearQte = () => { if (qteTimer) { clearInterval(qteTimer); qteTimer = null; } };
    const reader=playback.reader();
    let pageSpeech;
    function readPage(page){
      if(pageSpeech){
        pageSpeech.onend=pageSpeech.onerror=null;
        window.speechSynthesis.cancel();
        pageSpeech=null;
      }
      if(!page||!narration||!voice())return;
      try{
        const speech=pageSpeech=new SpeechSynthesisUtterance(page.line);
        speech.voice=voice();
        speech.lang=speech.voice.lang;
        speech.onend=speech.onerror=()=>{if(pageSpeech===speech)pageSpeech=null;};
        window.speechSynthesis.speak(speech);
      }catch{setVoice(false);}
    }
    function turnPage(delta){
      const n=film.nodes[scene];
      if(job||!n.pages)return;
      if(reader.turn(n,delta))return showScene();
      if(delta<0||n.ending)return;
      const cursor=autoIndex(n,values,visited);
      if(cursor<0){el('notice').textContent='没有符合条件的出口，请返回上一步。';return;}
      readPage();
      playback.clear();
      start(n.choices[cursor],'');
    }
    const voice = () => window.speechSynthesis?.getVoices()
      .find(v => v.localService && /^zh([-_]|$)/i.test(v.lang));
    const available = () => film.nodes[scene].choices.filter(b => allowed(b, values, visited));
    const autoIndex = (n, state, seen) => playback.select(n.choices, b => allowed(b, state, seen));
    const chapterName = n => film.chapters.length ? '第 ' + pad(n.chapter + 1) + ' 章 · ' + film.chapters[n.chapter] : '';
    el('mode').hidden = !film.localBranches;

    // This is the only point where an effect is applied. Remember the old value,
    // since undoing an addition by subtraction would lose information at 0 and 10.
    function advance(from, state, seen, index, words = '') {
      const source = film.nodes[from];
      const b = source.choices[index];
      if (playback.automatic(source) && index !== autoIndex(source, state, seen))
        throw Error('存档与自动节点的去向不一致。');
      if (!Number.isInteger(index) || !b || !allowed(b, state, seen)) throw Error('存档与当前剧情不符。');
      const step = { from, index, words, line: b.line, shot: film.actions[b.action]?.shot };
      const fx = [...(b.effect ? [b.effect] : []), ...(b.effects || [])];
      if (fx.length) {
        const undoMap = new Map();
        for (const item of fx) if (!undoMap.has(item.key)) undoMap.set(item.key, state[item.key]);
        step.undo = [...undoMap.entries()].map(([key, value]) => ({ key, value }));
      }
      // Only undo the first arrival. Retracing a loop must preserve the earlier visit.
      const dest = String(b.next);
      if (!seen.has(dest)) {
        step.firstVisit = dest;
        seen.add(dest);
      }
      return { step, state: next(state, fx.length === 1 && !b.effects ? fx[0] : fx.length ? fx : null), current: b.next };
    }
    // The save slot contains only numeric choice indices. Replaying with the
    // same rules validates all gates and reconstructs both progress and undo.
    function readSave() {
      try {
        const raw=JSON.parse(localStorage.getItem(storageKey));
        const path=Array.isArray(raw)?raw:raw?.path;
        const offset=Array.isArray(raw)?0:raw?.offset;
        if(!Array.isArray(path)||(!path.length&&!offset)||!Number.isInteger(offset)||offset<0)return null;
        const steps = [], seen = new Set(['0']);
        let state = film.initial.slice(), current = 0;
        for (const index of path) {
          const result = advance(current, state, seen, index);
          steps.push(result.step);
          state = result.state;
          current = result.current;
        }
        if(offset>=(film.nodes[current].pages?.length||1))return null;
        return { state, steps, current, seen, offset };
      } catch { return null; }
    }
    function save() {
      if (job || (!memory.length&&!reader.index)) return;
      try {
        const path=memory.map(r=>r.index);
        localStorage.setItem(storageKey, JSON.stringify(reader.index?{path,offset:reader.index}:path));
        saved = readSave();
        if (!saved) throw Error();
        el('resume').hidden = true;
        el('notice').textContent = '进度已保存在此浏览器。下次打开可继续，重玩会清除存档。';
      } catch {
        el('notice').textContent = '无法保存进度。请检查此浏览器是否允许本地存储。';
      }
    }
    function resume() {
      if (job) return;
      saved = readSave();
      if (!saved) {
        el('resume').hidden = true;
        el('notice').textContent = '未找到可用存档，当前进度保留。';
        return;
      }
      playback.clear();
      moviePosition = 0;
      values = saved.state.slice();
      visited = new Set(saved.seen);
      memory = saved.steps.slice();
      scene = saved.current;
      reader.seek(film.nodes[scene],saved.offset);
      removeClip();
      showScene('已回到上次保存的位置。');
      window.scrollTo(0, 0);
    }

    function match(options, input) {
      const q = norm(input);
      const exact = options.filter(b => q && norm(b.example) === q);
      if (exact.length === 1) return exact[0];
      const matches = options.map(b => [b, b.keywords.split(/[,，]/).map(norm)
        .filter(w => w && q.includes(w)).sort((a, b) => b.length - a.length)[0]]).filter(p => p[1]);
      if (matches.length !== 1) return null;
      const [b, w] = matches[0];
      return /(别|不能|不许|不想|没有|不要|不|没|停下|禁止)$/.test(q.slice(0, q.indexOf(w))) ? null : b;
    }

    function caption(speaker, line, shot = 'face') {
      frame.dataset.shot = shot;
      frame.classList.toggle('lengthy', line.length > 52 || speaker.length > 26 || /\n/.test(line));
      el('speaker').textContent = speaker;
      el('line').textContent = line;
    }
    function paintStill(still) {
      const previous = el('art').querySelector('img');
      if (previous && previous.src === still) return;
      previous?.remove();
      document.body.className = fallback;
      if (!still) return;
      const image = new Image();
      image.alt = '';
      image.onerror = () => {
        if (!image.isConnected) return;
        image.remove();
        document.body.className = fallback;
      };
      document.body.className = 'visual';
      el('art').append(image);
      image.src = still;
    }
    let activeModel, actorReady;
    function castScene(n) {
      const model = film.guests?.[n.guest] || film.avatar;
      if (!model || activeModel === model) return;
      activeModel = model;
      const load = () => {
        const host = el('avatarStage');
        host.classList.remove('ready');
        host.replaceChildren();
        return mountActor(model);
      };
      actorReady = !actorReady ? load() : actorReady.then(previous => {
        previous?.release?.();
        return activeModel === model ? load() : null;
      });
    }
    function showScene(message = '', draft = '', transition = false, paused=false) {
      clearTimeout(playTimer);
      clearQte();
      // Resolve transparent assignments and gates before showing the next
      // visible beat. No player click can choose or bypass an automatic edge.
      let n = film.nodes[scene];
      while (playback.automatic(n) && playback.logic(n) && !paused) {
        const i = autoIndex(n, values, visited);
        if (i < 0 || playback.repeated(scene, values, visited)) {
          message = i < 0 ? '没有可用出口，请返回上一步。' : '已检测到自动循环，请返回上一步。';
          paused = true;
          break;
        }
        const result = advance(scene, values, visited, i);
        transition ||= n.chapter !== film.nodes[result.current].chapter;
        memory.push(result.step);
        values = result.state;
        scene = result.current;
        n = film.nodes[scene];
      }
      const last = memory.at(-1);
      const auto = playback.automatic(n);
      const movie = n.kind==='video';
      el('mode').hidden = !film.localBranches || !!n.buttonsOnly || auto || !!n.ending;
      const cursor = auto ? autoIndex(n, values, visited) : -1;
      if(auto && !paused && cursor < 0){ paused=true; message='没有可用出口，请返回上一步。'; }
      const page=reader.current(n);
      const readingEnding=!!(n.ending&&page&&reader.index<n.pages.length-1);
      readPage(page);
      if(!page?.textOnly)castScene(page||n);
      frame.classList.toggle('reading',!!page);
      frame.classList.toggle('textRole',!!page?.textOnly);
      el('pagePrev').hidden=!page||!reader.index;
      el('pageSkip').hidden=!page||n.pages.length<3||reader.index>=n.pages.length-1;
      el('playLine').classList.toggle('primary',!!page&&(!n.ending||readingEnding));
      const picker = el('roundMotion');
      el('pickMove').hidden = !n.moves?.length;
      picker.replaceChildren(new Option('跟随剧情',''));
      for (const i of n.moves || []) picker.add(new Option(film.actions[i].label,String(i)));
      frame.classList.toggle('cutaway', !!(n.ending && (n.still || last?.shot && last.shot !== 'face')));
      paintStill(n.still);
      document.body.dataset.phase = n.ending ? 'ending' : 'idle';
      el('save').disabled = !last&&!reader.index;
      el('back').disabled = !last;
      el('resume').hidden = !saved || (saved.offset === reader.index && saved.steps.length === memory.length &&
        saved.steps.every((r, i) => r.index === memory[i].index));
      if (!el('resume').hidden) {
        const checkpoint = film.nodes[saved.current];
        el('checkpoint').textContent = chapterName(checkpoint) || checkpoint.name;
      }
      el('again').disabled = el('voice').disabled = false;
      const number = film.nodes.slice(0, scene + 1)
        .filter(other => other.chapter === n.chapter && !playback.logic(other)).length;
      el('count').textContent = n.ending ? (readingEnding ? (reader.index+1)+' / '+n.pages.length+' 幕' : '结 局') : playback.logic(n) ? '暂停' : '第 ' + pad(number) + ' 场';
      el('chapter-title').textContent = chapterName(n);
      el('chapter-title').hidden = !film.chapters.length;
      const reveal = el('reveal');
      reveal.replaceChildren();
      if (transition && film.chapters.length) {
        const title = document.createElement('span');
        title.textContent = chapterName(n);
        reveal.append(title);
      }
      el('chapter').textContent = n.name;
      el('context').textContent = movie ? '静音播放，结束后自动继续'
        : n.kind === 'ai' ? '可输入文字或选择结束交谈'
        : n.kind === 'choice' ? '请选择接下来的行动'
        : n.kind === 'dialogue' || n.ending || playback.logic(n) ? ''
        : scene ? n.line : film.setup;
      if(page){
        if(!n.ending){
          el('count').textContent=(reader.index+1)+' / '+n.pages.length+' 页';
          el('context').textContent='点击画面或按空格继续';
        }else if(readingEnding){
          el('context').textContent='点击画面或按空格进入下一幕';
        }
        caption(n.ending?(page.performer==='旁白'||page.performer===film.actor?film.title:page.performer):page.performer,page.line,n.ending?last?.shot:'face');
      }else caption(n.ending ? film.title : n.performer || film.actor,
        n.ending || n.kind || last && (film.nodes[last.from].kind==='dialogue'||film.nodes[last.from].performer !== n.performer) ? n.line : last?.line || n.line, n.ending ? last?.shot : 'face');
      el('notice').textContent = message;
      el('options').hidden = n.ending||auto;
      el('playLine').hidden = !auto&&!readingEnding;
      el('outro').hidden = !n.ending||readingEnding;
      el('perform').hidden = true;
      input.value = draft;
      choices.replaceChildren();
      if (readingEnding) {
        el('playLine').textContent='下一幕  ›';
        el('playLine').onclick=()=>turnPage(1);
      } else if (n.ending) {
        el('path').textContent = memory.filter(r => !playback.logic(film.nodes[r.from]))
          .slice(-5).map(r => film.nodes[r.from].name).join('　·　');
        el('last').hidden = !memory.some(r => !playback.automatic(film.nodes[r.from]));
      } else if(page){
        el('playLine').textContent=reader.index+1<n.pages.length?'下一句  ›':'继续  ›';
        el('playLine').onclick=()=>turnPage(1);
      } else if(auto){
        const control=el('playLine');
        control.textContent = movie ? (paused ? '继续播放' : '暂停视频')
          : playback.logic(n) ? '重新判断'
          : paused ? '从本句继续' : '暂停对话';
        control.onclick=()=>{
          if(paused)playback.clear();
          showScene('','',false,!paused);
        };
        if(!paused)playTimer=setTimeout(()=>{
          if(playback.repeated(scene,values,visited)) {
            showScene('已检测到自动循环，请返回上一步。','',false,true);
            return;
          }
          start(n.choices[cursor],'');
        },220);
      } else {
        const options = available();
        el('input').hidden = !options.length||!!n.buttonsOnly;
        el('locked').hidden = !!options.length;
        options.forEach((b, i) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.dataset.number = pad(i + 1);
          btn.textContent = b.example;
          btn.onclick = () => start(b, b.example);
          choices.append(btn);
        });
        if (!page && n.timeout && options.length) {
          const fallback = options.at(-1);
          const bar = document.createElement('div');
          bar.className = 'qteBar';
          bar.innerHTML = `<span>⏱ 限时抉择 <b class="qteSec">${n.timeout.toFixed(1)}s</b></span><div class="qteTrack"><i style="animation-duration:${n.timeout}s"></i></div>`;
          choices.prepend(bar);
          const startAt = performance.now(), secEl = bar.querySelector('.qteSec');
          qteTimer = setInterval(() => {
            if (job || film.nodes[scene] !== n) return clearQte();
            const rem = Math.max(0, n.timeout - (performance.now() - startAt) / 1000);
            secEl.textContent = rem.toFixed(1) + 's';
            if (rem <= 0) {
              clearQte();
              start(fallback, fallback.example);
            }
          }, 100);
        }
      }
      deck.scrollTop = 0;
    }

    function removeClip() {
      const video = frame.querySelector('video');
      if (video) {
        video.onended = video.onerror = null;
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
      }
      frame.classList.remove('video');
    }
    function stop(note) {
      const task = job;
      if (!task) return;
      job = null;
      clearTimeout(task.timer);
      task.controller?.abort();
      if (task.speech) {
        task.speech.onend = task.speech.onerror = null;
        window.speechSynthesis.cancel();
      }
      removeClip();
      showScene(note,task.words,false,true);
    }
    function start(branch, words) {
      if (job || film.nodes[scene].ending) return;
      const index = film.nodes[scene].choices.indexOf(branch);
      if (branch && (index < 0 || !allowed(branch, values, visited))) return;
      clearTimeout(playTimer);
      clearQte();
      if (!playback.automatic(film.nodes[scene])) playback.clear();
      const task = job = { words };
      const value = el('roundMotion').value, n = film.nodes[scene], actor = n.performer || film.actor;
      const page=reader.current(n);
      const motion = branch && !branch.fixed && value !== '' && n.moves?.includes(Number(value))
        ? Number(value) : branch?.action;
      const action = branch && film.actions[motion];
      const line = n.kind==='video'?'':n.kind==='dialogue'?n.line:branch?.direct?'':branch?.line || '我没太听明白。你希望我怎么做？';
      document.body.dataset.phase = 'speech';
      el('save').disabled = el('back').disabled = el('again').disabled = el('voice').disabled = true;
      el('resume').hidden = true;
      el('reveal').replaceChildren();
      el('options').hidden = true;
      el('perform').hidden = false;
      el('notice').textContent = '';
      el('playLine').hidden=true;
      el('perform').querySelector('small').textContent=n.kind==='video'?'播放视频':n.kind==='dialogue'?'连续播放':'你说';
      el('cancel').textContent=n.kind==='video'?'暂停视频':n.kind==='dialogue'?'暂停对话':'打断本轮';
      el('answer').textContent = words;
      caption(page?.performer||actor, page?.line||line);
      el('pagePrev').hidden=true;
      el('pageSkip').hidden=true;
      window.scrollTo(0, 0);
      function done() {
        if (task !== job) return;
        clearTimeout(task.timer);
        job = null;
        if (!branch) {
          showScene('请换个说法，或选一句回答。', words);
          caption(actor, line);
          return;
        }
        if(page)reader.seek();
        const crossing = film.nodes[scene].chapter !== film.nodes[branch.next].chapter;
        const result = advance(scene, values, visited, index, words);
        memory.push(result.step);
        values = result.state;
        scene = result.current;
        if (hasIdle || !film.nodes[scene].ending || film.nodes[scene].still) removeClip();
        showScene('', '', crossing);
      }
      function spoken() {
        if (job !== task || task.spoken) return;
        task.spoken = true;
        clearTimeout(task.timer);
        if (task.speech) {
          task.speech.onend = task.speech.onerror = null;
          task.speech = null;
        }
        if (!action) return done();
        document.body.dataset.phase = 'motion';
        caption(actor, action.label, action.shot);
        const track = activeModel?.tracks[motion];
        if (track && (!action.clip || n.guest!=null)) {
          const failed = () => {
            if (task === job) stop('数字人动作未能完成，已回到刚才的选择。');
          };
          task.controller = new AbortController();
          task.timer = setTimeout(failed, 30000);
          actorReady.then(async viewer => {
            if (task !== job) return;
            if (!viewer) return failed();
            const played = await viewer.play(track, task.controller.signal);
            if (played === true) done();
            else failed();
          }).catch(failed);
          return;
        }
        if (film.avatar) frame.classList.add('cutaway');
        if (!action.clip || n.guest!=null) {
          task.timer = setTimeout(done, action.ms);
          return;
        }
        const video = document.createElement('video');
        const failed = () => {
          if (task === job) stop('这段画面无法播放，已回到刚才的选择。');
        };
        video.muted = video.defaultMuted = video.playsInline = true;
        video.onended = done;
        video.onerror = failed;
        task.timer = setTimeout(failed, 30000);
        frame.classList.add('video');
        el('art').append(video);
        video.src = action.clip;
        video.play().catch(failed);
      }
      if(n.kind==='video'){
        frame.classList.add('video','cutaway');
        document.body.dataset.phase='video';
        task.controller=new AbortController();
        playMovie(el('art'), video => {video.src=film.videos[n.movie]},task.controller.signal,moviePosition)
          .then(()=>{
            if(job!==task)return;
            moviePosition=0;
            frame.classList.remove('video');
            spoken();
          }).catch(()=>{
            if(job!==task)return;
            moviePosition=0;
            stop('视频无法播放，请重试或返回上一步。');
          });
        return;
      }
      if(page||branch?.direct)return spoken();
      if (!narration) {
        task.timer = setTimeout(spoken, Math.min(7000, Math.max(1550, 500 + line.length * 115)));
        return;
      }
      const failed = () => {
        if (task !== job || task.spoken) return;
        setVoice(false);
        stop('本机朗读中断，已切回字幕。请重新回答。');
      };
      try {
        const local = voice();
        if (!local) return failed();
        const u = task.speech = new SpeechSynthesisUtterance(line);
        u.voice = local;
        u.lang = local.lang;
        u.onend = spoken;
        u.onerror = failed;
        task.timer = setTimeout(failed, 35000);
        window.speechSynthesis.speak(u);
      } catch { failed(); }
    }

    function setVoice(on) {
      narration = on;
      el('voice').setAttribute('aria-pressed', String(on));
      el('volume').textContent = on ? '朗读开' : '朗读关';
    }
    function back(toChoice=false) {
      if (job || !memory.length) return;
      playback.clear();
      moviePosition=0;
      let last;
      do {
        last=memory.pop();
        scene=last.from;
        if(last.firstVisit)visited.delete(last.firstVisit);
        if(Array.isArray(last.undo))for(const u of last.undo)values[u.key]=u.value;
        else if(last.undo)values[last.undo.key]=last.undo.value;
      } while(memory.length && (toChoice ? playback.automatic(film.nodes[scene]) : playback.logic(film.nodes[scene])));
      removeClip();
      reader.seek(film.nodes[scene],(film.nodes[scene].pages?.length||1)-1);
      showScene('', last.words,false,true);
      window.scrollTo(0, 0);
    }
    function reset() {
      if (job) return;
      playback.clear();
      moviePosition=0;
      reader.seek();
      memory.length = 0;
      values = film.initial.slice();
      visited = new Set(['0']);
      let note = '';
      try { localStorage.removeItem(storageKey); }
      catch { if (saved) note = '已从头开始，浏览器未能清除本机存档。'; }
      saved = null;
      scene = 0;
      removeClip();
      showScene(note);
      window.scrollTo(0, 0);
    }
    el('input').onsubmit = e => {
      e.preventDefault();
      if(playback.automatic(film.nodes[scene]) || film.nodes[scene].buttonsOnly)return;
      const words = input.value.trim();
      if (!words) return input.focus();
      start(match(available(), words), words);
    };
    el('voice').onclick = () => {
      el('notice').textContent = '';
      if (!narration && !voice()) {
        el('notice').textContent = '这台设备没有可用的本地中文语音，可继续阅读字幕。';
        return;
      }
      setVoice(!narration);
      readPage(reader.current(film.nodes[scene]));
    };
    el('pagePrev').onclick=()=>turnPage(-1);
    el('pageSkip').onclick=()=>{const n=film.nodes[scene];if(!job&&n.pages?.length){reader.seek(n,n.pages.length-1);if(n.ending)showScene();else turnPage(1);}};
    frame.addEventListener('click',()=>{if(!window.getSelection()?.toString())turnPage(1);});
    el('back').onclick = () => back();
    el('last').onclick = () => back(true);
    el('save').onclick = save;
    el('resume').onclick = resume;
    el('again').onclick = el('restart').onclick = reset;
    el('cancel').onclick = () => {
      if(document.body.dataset.phase==='video'){
        moviePosition=frame.querySelector('video')?.currentTime||0;
        stop('视频已暂停。');
      } else stop(film.nodes[scene].kind==='dialogue'?'对话已暂停。':'你可以改口。');
    };
    document.addEventListener('keydown', event => {
      if(!job && film.nodes[scene].pages && reader.key(event)){const delta=reader.key(event);event.preventDefault();turnPage(delta);return;}
      if (event.key === 'Escape' && !event.isComposing && job) el('cancel').click();
    });
    window.addEventListener('pagehide', () => {readPage();clearQte();clearTimeout(playTimer);stop('');});
    saved = readSave();
    showScene();
  }

  const style = `
:root{color-scheme:dark;--ink:#0f100f;--cream:#f4efdf;--sub:#b7b6ac;--mint:#aedbc7;--line:#edeada26;--serif:Georgia,"Songti SC","STSong","Noto Serif CJK SC",SimSun,serif}
*{box-sizing:border-box;min-width:0}
[hidden]{display:none!important}
body{margin:0;background:radial-gradient(ellipse 73% 59% at 22% 48%,#2c271e6b,transparent),var(--ink);color:var(--cream);font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{width:min(94%,1530px);min-height:100vh;min-height:100svh;margin:auto;display:flex;flex-direction:column;padding:0 0 4vh}
header,nav,button,form,.tools{display:flex;align-items:center}
header{justify-content:space-between;gap:14px;min-height:88px;border-bottom:1px solid var(--line);padding:12px 0}
h1,h2,p{margin:0}
h1{font:normal clamp(20px,2vw,29px)/1.5 var(--serif);letter-spacing:.13em;display:flex;align-items:center;gap:18px}
h1:before{content:"";width:16px;height:19px;border-left:3px solid var(--mint);border-right:3px solid var(--mint);transform:skew(-23deg);box-shadow:inset 5px 0 var(--ink),inset 8px 0 var(--mint);flex:none;margin-left:4px}
nav{gap:clamp(12px,2.3vw,36px);flex:none}
button,input{font:inherit;color:inherit;background:none;border:0;padding:0}
button{gap:8px;cursor:pointer;color:var(--sub);justify-content:center;transition:background .18s,color .18s;min-height:40px}
nav button{font-size:13px}
button:not(:disabled):hover,button[aria-pressed=true]{color:var(--mint)}
button:disabled{opacity:.36;cursor:default}
button:focus-visible,input:focus-visible{outline:2px solid var(--mint);outline-offset:3px}
svg{display:block;flex-shrink:0;width:17px;height:17px;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;fill:none}
#voice[aria-pressed=true] .off,#voice[aria-pressed=false] .on{display:none}
.layout{display:grid;flex:1;grid-template-columns:minmax(0,1fr) clamp(310px,27vw,425px);align-items:center;gap:clamp(30px,4vw,75px);padding:4vh 0 1vh}
#frame.reading{cursor:pointer}#frame.textRole #avatarStage.ready{display:none}#frame.reading #line{max-height:35vh;overflow:auto;white-space:pre-line}#pagePrev,#pageSkip{margin-right:16px}#deck #playLine.primary{display:inline-flex;align-items:center}#deck #playLine[hidden]{display:none}
#frame{position:relative;isolation:isolate;display:grid;align-items:end;background:#151713;overflow:hidden}
#art,.caption{grid-area:1/1}
#reveal{position:absolute;top:6%;left:5%;pointer-events:none;max-width:88%;z-index:2}
#reveal span{display:block;color:var(--cream);background:linear-gradient(90deg,#0a0c0cdb,#0a0c0c80);border-left:2px solid var(--mint);font:17px/1.65 var(--serif);letter-spacing:.12em;padding:9px 16px;animation:new-chapter 3s ease both;max-height:4.6em;overflow:hidden}
@keyframes new-chapter{0%{opacity:0;transform:translateX(-12px)}18%,76%{opacity:1;transform:none}100%{opacity:0;transform:none}}
#art{position:relative;aspect-ratio:16/9;width:100%;overflow:hidden;align-self:center}
.visual #art:before{content:"";position:absolute;inset:-1.2%;background-size:200% 200%}
[data-shot=play] #art:before{background-position:100% 0%}
[data-shot=mail] #art:before{background-position:0% 100%}
[data-shot=keep] #art:before{background-position:100% 100%}
video{position:absolute;width:100%;height:100%;background:#000;object-fit:contain;inset:0}
#art img{position:absolute;width:100%;height:100%;background:#10110f;object-fit:cover;inset:0}
.caption{position:relative;text-align:center;z-index:1;padding:15% 7% 5%;background:linear-gradient(transparent,#080907aa 55%,#080907df);text-shadow:0 1px 6px #060703;pointer-events:none}
.lengthy .caption{grid-area:2/1;background:#141311;padding:24px 7%;pointer-events:auto}
#speaker{display:block;font:500 13px/1.8 system-ui,sans-serif;color:var(--mint);letter-spacing:.18em;margin:0 auto .7em}
#line{font:500 clamp(19px,1.65vw,27px)/1.65 var(--serif);letter-spacing:.055em;white-space:pre-line;text-wrap:pretty}
.literary #frame:not(.video){background:radial-gradient(ellipse 75% 90% at 18% 91%,#6b452447,transparent),radial-gradient(ellipse 85% 80% at 82% 7%,#2b423b5e,transparent),linear-gradient(128deg,#1c1b16,#101210);align-items:center}
.literary #frame:not(.video) #art{position:absolute;inset:0;aspect-ratio:auto;height:100%;background:linear-gradient(115deg,transparent 24%,#eee4b507,transparent 70%)}
.literary #frame:not(.video) .caption{background:none;padding:clamp(55px,8.5vw,132px) 10%;text-shadow:none;grid-area:1/1;min-height:clamp(300px,33vw,610px);display:flex;justify-content:center;flex-direction:column;pointer-events:auto}
.literary #frame:not(.video) #speaker{display:flex;align-items:center;gap:17px;font-size:14px;margin-bottom:1.5em}
.literary #frame:not(.video) #speaker:before,.literary #frame:not(.video) #speaker:after{content:"";height:1px;width:34px;background:currentColor;opacity:.55;flex:none}
.literary #frame:not(.video) #line{font-size:clamp(24px,2.28vw,40px);line-height:1.8;letter-spacing:.075em;text-wrap:balance}
.literary #frame.lengthy:not(.video) #line{font-size:clamp(18px,1.45vw,24px)}
#deck{align-self:center}
#count,#perform small{font:500 12px/1.6 system-ui,sans-serif;letter-spacing:.15em;color:var(--mint);display:flex;align-items:center;gap:12px}
#count:before{content:"";width:29px;height:1px;background:currentColor}
#marker{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap}
#chapter-title{color:var(--mint);font-size:13px;letter-spacing:.1em}
#resume{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 14px;width:100%;padding:11px 14px;margin-bottom:22px;color:var(--mint);background:#aedbc70a;border:1px solid #aedbc742;border-radius:4px;text-align:left;font-size:14px}
#resume:hover{background:#aedbc71b;border-color:#aedbc7a0}
#checkpoint{font-size:12px;color:var(--sub)}
#mode,#locked{margin-top:12px;color:var(--sub);font-size:12px;line-height:1.7}
h2{font:normal clamp(29px,2.5vw,42px)/1.4 var(--serif);letter-spacing:.12em;margin:10px 0 12px}
#context,#path{color:var(--sub);line-height:1.9;font-size:15px;white-space:pre-line}
#pickMove{font-size:14px;color:var(--sub)}
#roundMotion{margin-left:8px;padding:7px 12px;font:inherit;background:#20221f;border:1px solid var(--line);color:var(--mint);border-radius:8px}
#choices{margin:clamp(20px,3.8vh,40px) 0 20px;border-bottom:1px solid var(--line)}
#choices button{width:100%;border-top:1px solid var(--line);padding:15px 3px;gap:15px;font-size:15px;text-align:left;justify-content:flex-start;color:var(--cream);line-height:1.65}
#choices button:before{content:attr(data-number);color:var(--mint);font:12px/1.4 ui-monospace,Consolas,monospace;letter-spacing:.1em}
#choices button:after{content:"";width:6px;height:6px;border:solid currentColor;border-width:1px 1px 0 0;transform:rotate(45deg);opacity:.55;margin:0 3px 0 auto;flex:none}
#choices button:hover{color:var(--mint);background:#aedbc70b}
.qteBar{margin-bottom:14px;padding:9px 12px;border-radius:8px;background:#2f191f;border:1px solid #9e4254;font-size:13px;color:#ffd0d6;display:grid;gap:6px}
.qteTrack{height:4px;border-radius:99px;background:#ffffff24;overflow:hidden}
.qteTrack i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#ff647c,#ffbe6b);transform-origin:left;animation:qteDrain linear forwards}
@keyframes qteDrain{from{transform:scaleX(1)}to{transform:scaleX(0)}}
form{gap:8px;background:#ffffff06;border:1px solid #ffffff2b;border-radius:5px;padding:5px 6px 5px 15px}
form:focus-within{border-color:var(--mint)}
input{flex:1;width:0;min-height:37px;font-size:15px}
input:focus-visible{outline:none}input::placeholder{color:#a5a79f;font-size:14px}
form button,.primary{color:#12221c;background:var(--mint);border-radius:3px;min-height:35px}
form button{width:36px}
form button:not(:disabled):hover,.primary:not(:disabled):hover{color:#102019;background:#cef0dd}
#notice:not(:empty){color:var(--mint);font-size:14px;line-height:1.75;margin-top:16px}
#perform{margin-top:30px;border-top:1px solid var(--line);padding-top:24px}
#answer{margin:10px 0 25px;color:var(--cream);font:20px/1.65 var(--serif)}
#cancel{border:1px solid var(--line);border-radius:4px;padding:6px 16px;min-height:42px;font-size:14px}
#cancel:before{content:"";width:8px;height:8px;background:currentColor}
.tools{margin-top:30px;gap:24px;flex-wrap:wrap}
.primary{padding:10px 22px}
@media (min-width:901px){
 #deck{max-height:calc(100svh - 150px);min-height:min(100%,310px);overflow:auto;scrollbar-width:thin;scrollbar-color:#53584e transparent;padding:4px}
}
@media (max-width:900px){
 main{width:min(92%,680px)}header{min-height:70px}
 .layout{display:flex;flex-direction:column;align-items:stretch;padding-top:22px;gap:26px}
 #deck{width:100%}#choices{margin:18px 0}#choices button{padding:13px 3px}
 .literary #frame:not(.video) .caption{padding:45px 8%;min-height:260px}
}
@media(max-width:530px){
 main{width:100%;padding:0 0 max(20px,env(safe-area-inset-bottom))}
 header{padding:8px 5%;border-bottom:0;min-height:62px}
 h1{font-size:19px;gap:12px}h1:before{transform:skew(-23deg) scale(.8);margin-left:0}
 nav{gap:15px}nav button{font-size:12px;gap:4px}
 .layout{gap:22px;padding-top:0}#deck{padding:0 5%}
 #count{font-size:11px}h2{font-size:26px;margin:6px 0 8px}
 #context,#path{font-size:14px;line-height:1.7}
 .caption{padding:17% 5% 4%}#speaker{font-size:12px;margin-bottom:4px}
 #line{font-size:17px;line-height:1.6;letter-spacing:.03em}
 .literary #frame:not(.video) .caption{padding:40px 7%;min-height:220px}
 .literary #frame:not(.video) #line{font-size:22px}
 .literary #frame:not(.video) #speaker{font-size:12px;margin-bottom:14px}
 #choices{margin:16px 0}#choices button{padding:12px 2px;gap:12px}
 input{font-size:16px}input::placeholder{font-size:13px}
}
@media(max-width:490px){nav button:not(#voice) span{display:none}nav button{min-width:29px}nav{gap:8px}#marker{gap:5px 10px}#reveal span{font-size:14px;padding:6px 12px}}
@media(max-width:365px){nav #voice span{display:none}nav{gap:5px}}
@media(prefers-reduced-motion:reduce){button{transition:none}#reveal{display:none}}
`;

  function html(project, { videos = {}, atlas = '', actionClips = {}, stills = {}, idle = '', avatar = null, direction = [], guests = new Map() } = {}) {
    const runtime = typeof module !== 'undefined' && module.exports
      ? require('./story-runtime.js') : window.StoryRuntime;
    const chapters = typeof module !== 'undefined' && module.exports
      ? require('./chapter-flow.js') : window.ChapterFlow;
    project = runtime.prepare(project, chapters);
    if (atlas && (typeof atlas !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/i.test(atlas)))
      throw Error('分镜需要嵌入式 PNG 图像。');
    if (idle && (typeof idle !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(idle)))
      throw Error('待机画面需要嵌入式 PNG、JPEG 或 WebP 图像。');
    // A shared idle frame is embedded once. A scene still or a playing clip takes precedence.
    const idleSelector = atlas ? '.visual [data-shot=face] #art:before' : '.visual #frame #art:before';
    const art = (atlas ? '.visual #art:before{background-image:url("' + atlas + '")}' : '') +
      (idle ? idleSelector + '{background:center / cover no-repeat url("' + idle + '");inset:0}' : '');
    const actorStyle = avatar ? [
      '#avatarStage{position:absolute;inset:0;z-index:1;visibility:hidden;pointer-events:none;background:linear-gradient(100deg,#1e2a3bbb,#71595250),radial-gradient(ellipse at 80% 60%,#c4966b,#473935 62%,#202333)}',
      '#avatarStage:before{content:"";position:absolute;inset:-2%;background:var(--av-room,none) center / cover no-repeat;filter:blur(3px) saturate(.87);opacity:.9}',
      '#frame:not(.cutaway) #avatarStage.ready{visibility:visible}',
      '#avatarStage canvas{position:relative;display:block;width:100%;height:100%}'
    ].join('') : '';
    const blobs = avatar ? ' blob:; connect-src blob: data:; worker-src blob:' : '';
    const tabIcon = typeof module !== 'undefined' && module.exports ? require('./brand.cjs').tab : YingBrand.tab;
    const wasm = avatar && [avatar,...guests.values()].some(a=>a.format !== 'glb') ? " 'wasm-unsafe-eval'" : '';
    const svg = path => '<svg aria-hidden="true" viewBox="0 0 24 24">' + path + '</svg>';
    const arrow = svg('<path d="M4 12h16m-6-6 6 6-6 6"/>');
    const back = svg('<path d="M4 10h11a5 5 0 0 1 0 10H9M9 5l-5 5 5 5"/>');
    const reset = svg('<path d="M4 10a8.5 8.5 0 1 1 1.2 7M4 4v6h6"/>');
    const save = svg('<path d="M5 3h14v18l-7-5-7 5ZM9 8h6"/>');
    const volume = svg('<path d="M4 9h3l5-5v16l-5-5H4Z"/><path class="off" d="m16 9 6 6m0-6-6 6"/><path class="on" d="M16 8q4 4 0 8M19 5q7 7 0 14"/>');
    return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:${blobs}; media-src data:; script-src 'unsafe-inline'${wasm}; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0f100f">
<link rel="icon" type="image/png" sizes="64x64" href="${tabIcon}">
<title>互动影游</title><style>${style}${art}${actorStyle}</style></head>
<body class="${atlas || idle || avatar ? 'visual' : 'literary'}"><main>
<header><h1 id="title"></h1>
<nav aria-label="播放控制">
<button id="voice" aria-pressed="false" aria-label="本机朗读角色回复" title="本机朗读角色回复">${volume}<span id="volume">朗读关</span></button>
<button id="save" aria-label="保存进度" title="在此浏览器保存当前进度">${save}<span>保存进度</span></button>
<button id="back" aria-label="返回上一步" title="返回上一步">${back}<span>返回</span></button>
<button id="again" aria-label="重玩" title="重玩并清除本作存档">${reset}<span>重玩</span></button>
</nav></header>
<div class="layout">
<section id="frame" aria-label="画面与字幕"><div id="art" aria-hidden="true">${avatar ? '<div id="avatarStage"></div>' : ''}</div><div id="reveal" aria-hidden="true"></div>
<div class="caption" aria-live="polite" aria-atomic="true"><span id="speaker"></span><p id="line"></p></div></section>
<section id="deck" aria-label="剧情与选择">
<button id="resume" aria-label="继续上次进度" hidden>继续上次进度<span id="checkpoint"></span></button>
<div aria-live="polite"><div id="marker"><div id="chapter-title"></div><div id="count"></div></div><h2 id="chapter"></h2><p id="context"></p></div>
<div id="options"><label id="pickMove" hidden>角色回应动作 <select id="roundMotion"></select></label><div id="choices"></div>
<form id="input" autocomplete="off"><input id="say" type="text" aria-label="你的回答" maxlength="300" spellcheck="false" placeholder="自己回答，按关键词匹配…" enterkeyhint="send"><button type="submit" aria-label="发送">${arrow}</button></form>
<p id="locked" hidden>当前没有可用的选择，请返回上一步或重玩。</p>
<p id="mode" hidden>本地分支模式 · 输入内容仅匹配本场选项，未连接在线对话。</p></div>
<button id="pagePrev" hidden>上一句</button> <button id="playLine" hidden>暂停对话</button> <button id="pageSkip" hidden>跳过本段</button><div id="perform" hidden><small>你说</small><p id="answer"></p><button id="cancel">打断本轮</button></div>
<div id="outro" hidden><p id="path"></p><div class="tools"><button class="primary" id="restart">${reset}再玩一次</button><button id="last">重新选择</button></div></div>
<p id="notice" role="status"></p></section></div>
<noscript>请在浏览器中允许 JavaScript 后重新打开。</noscript></main>
<script type="application/json" id="film">${bundle(project, actionClips, stills, avatar, direction, guests, videos)}<\/script>
<script>(${play.toString()})(${runtime.allowed.toString()},${runtime.next.toString()},(${runtime.transport.toString()})(),${runtime.playMovie.toString()},${!!idle},${avatar ? loadAvatar.toString() : 'null'});<\/script>
</body></html>`;
  }
  const api = { html };
  if (typeof window !== 'undefined') window.FilmPlayer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
