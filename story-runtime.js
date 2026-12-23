(function () {
  'use strict';

  // 工作台使用变量编号，独立播放器使用数字索引。两个函数可原样内嵌到离线页面。
  function allowed(branch, world, visited) {
    if (!branch) return false;
    if (Object.hasOwn(branch, 'requires')) {
      const id = branch.requires;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,300}$/.test(id) || !visited) return false;
      try {
        if (!Set.prototype.has.call(visited, id)) return false;
      } catch {
        return false;
      }
    }
    if (Object.hasOwn(branch, 'unless')) {
      const id = branch.unless;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,300}$/.test(id) || !visited) return false;
      try {
        if (Set.prototype.has.call(visited, id)) return false;
      } catch {
        return false;
      }
    }
    const checkGate = (g) => {
      if (g == null) return true;
      const { key, min, max } = g;
      if (
        world == null ||
        !Object.hasOwn(world, key) ||
        !Number.isFinite(world[key]) ||
        !Number.isFinite(min) ||
        world[key] < min
      )
        return false;
      if (max != null && (!Number.isFinite(max) || world[key] > max)) return false;
      return true;
    };
    if (!checkGate(branch.gate)) return false;
    if (Array.isArray(branch.gates) && !branch.gates.every(checkGate)) return false;
    return true;
  }

  function next(world, effect) {
    const state = Array.isArray(world) ? world.slice() : { ...world };
    const list = Array.isArray(effect) ? effect : effect ? [effect] : [];
    for (const item of list) {
      if (!item || !Object.hasOwn(state, item.key)) continue;
      const { key, delta, value } = item;
      if (Number.isFinite(state[key]) && Number.isFinite(value)) {
        state[key] = Math.max(0, Math.min(10, value));
      } else if (Number.isFinite(state[key]) && Number.isFinite(delta)) {
        state[key] = Math.max(0, Math.min(10, state[key] + delta));
      }
    }
    return state;
  }

  // Both the editor and the exported page use this exact scheduler. A chapter
  // router is just a condition, independent of where its cards were drawn.
  function transport() {
    const logic = (node) => node.kind === 'condition' || node.kind === 'variable';
    const automatic = (node) =>
      !node.ending && (logic(node) || node.kind === 'video' || node.kind === 'dialogue');
    function select(branches, open) {
      let fallback = -1;
      for (let i = 0; i < branches.length; i++) {
        const branch = branches[i];
        if (!open(branch)) continue;
        if (branch.gate || branch.gates?.length || branch.requires || branch.unless) return i;
        if (fallback < 0) fallback = i;
      }
      return fallback;
    }
    // Visits are monotonic between user actions. Repeating the same state
    // without a new visit means no further automatic turn can escape.
    const trail = new Set();
    function repeated(index, values, visits) {
      const key = JSON.stringify([index, values, visits.size]);
      // Bound pathological counters as well as simple cycles.
      if (trail.size >= 10000 || trail.has(key)) return true;
      trail.add(key);
      return false;
    }
    // Turning a page never changes a branch, a variable or a visit.
    function reader(){
      let scene, at=0;
      function seek(n,i=0){
        scene=n;
        at=Math.min(Math.max(0,i),Math.max(0,(n?.pages?.length||1)-1));
      }
      function current(n){
        if(scene!==n)seek(n);
        return n?.pages?.[at];
      }
      function turn(n,delta){
        if(!current(n) || at+delta<0 || at+delta>=n.pages.length)return false;
        at+=delta;
        return true;
      }
      function key(event){
        if(event.defaultPrevented||event.isComposing||event.repeat||event.altKey||event.ctrlKey||event.metaKey||
          event.target.closest('textarea,input,select,[contenteditable],a,button:not([data-read-next]):not(#playLine)')) return 0;
        if(event.key==='ArrowLeft')return -1;
        return [' ','Enter','ArrowRight'].includes(event.key)?1:0;
      }
      return {current,seek,turn,key,get index(){return at;}};
    }
    return { automatic, logic, select, repeated, reader, clear: () => trail.clear() };
  }

  // Never persist routing nodes or generated end cards into the author's graph.
  function prepare(project, chapters) {
    const script = chapters ? chapters.compile(project) : project;
    if (!script.nodes.length) throw Error('请先添加一个剧情节点。');
    const nodes = [], tails = [], ids = new Set(script.nodes.map((n) => n.id));
    for (const original of script.nodes) {
      const node = { ...original };
      const authored = project.nodes[nodes.length];
      // Chapter transitions can cut to another camera and starting pose.
      // Authored scene-to-scene moves still require an exact pose match.
      if (!authored || (authored.ending && !node.ending)) node.chapterCut = true;
      nodes.push(node);
      if (node.kind === 'ai') node.mode = node.mode === 'guided' ? 'guided' : 'free';
      if (!node.ending || !['dialogue', 'variable', 'video', 'ai'].includes(node.kind)) continue;
      const ai = node.kind === 'ai';
      let to = 'terminal_' + nodes.length;
      while (ids.has(to)) to += '_';
      ids.add(to);
      const text = ai ? '结束交谈' : '继续';
      node.ending = false;
      node.branches = [{
        id: 'finish', name: text, keywords: text, example: text, emotion: '自然',
        direct: node.kind !== 'dialogue', line: node.kind === 'dialogue' ? node.line : '', actionId: '', to,
      }];
      tails.push({
        id: to, name: '终场', chapterId: node.chapterId, line: '故事结束。', pose: node.pose,
        kind: 'ending', ending: true, branches: [],
      });
    }
    return { ...script, nodes: [...nodes, ...tails] };
  }

  // The caller owns the media source. No timeout advances a scene. Only the
  // native ended event can commit it, including when reading from IndexedDB.
  async function playMovie(host, attach, signal, position = 0) {
    const video = document.createElement('video');
    video.playsInline = video.muted = video.defaultMuted = true;
    video.volume = 0;
    video.disablePictureInPicture = video.disableRemotePlayback = true;
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:#000;object-fit:contain;z-index:8';
    let release, onAbort;
    const pending = new Promise((resolve, reject) => {
      video.onended = resolve;
      video.onerror = () => reject(Error('视频无法播放，请检查素材或编码'));
      video.onloadedmetadata = () => {
        if (position > 0 && position < video.duration) video.currentTime = position;
      };
      onAbort = () => reject(Error('已停止视频'));
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      host.append(video);
      Promise.resolve().then(() => attach(video)).then((clean) => {
        if (signal.aborted || !video.isConnected) {
          clean?.();
          return reject(Error('视频画面已关闭'));
        }
        release = clean;
        return video.play();
      }).catch(reject);
    });
    try {
      await pending;
    } finally {
      signal.removeEventListener('abort', onAbort);
      video.onloadedmetadata = video.onended = video.onerror = null;
      video.pause();
      release?.();
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  }

  function outcome(branch, siblings = [], sourceId) {
    if (!branch) return '即兴停留';
    const merged = siblings.some(
      (other) => other !== branch && (branch.id == null || other.id !== branch.id) && other.to === branch.to,
    );
    const changes =
      (Number.isFinite(branch.effect?.delta) && branch.effect.delta !== 0) ||
      (Array.isArray(branch.effects) && branch.effects.some((ef) => Number.isFinite(ef?.delta) && ef.delta !== 0));
    if (sourceId && sourceId === branch.to) return '留在本场';
    if (merged) return changes ? '汇合 · 状态变化' : '汇合 · 状态不变';
    return changes ? '转场 · 状态变化' : '转场';
  }

  // 只从原剧本解析编号。多个同名目标也视为错误，避免误选第一项。
  function locate(items, id, label) {
    let match = -1;
    if (typeof id === 'string' && id && Array.isArray(items)) {
      for (let i = 0; i < items.length; i++) {
        if (items[i]?.id !== id) continue;
        if (match !== -1) throw Error(label + '编号重复。');
        match = i;
      }
    }
    if (match === -1) throw Error(label + '不存在。');
    return match;
  }

  function resolveGesture(project, source, id, motion) {
    // 自动候选由工作台提供。场景显式保存的名单（包括空名单）不能被自动候选覆盖。
    const automatic = motion?.automatic === true;
    const configured = Object.hasOwn(source, 'gestures');
    if (automatic && configured) throw Error('场景已配置动作名单，不能自动选用其他动作。');
    if (!automatic && !configured) throw Error('本场未允许该即兴动作。');
    const ids = automatic ? motion.candidates : source.gestures;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 12 ||
      new Set(ids).size !== ids.length ||
      !ids.includes(id)
    )
      throw Error('本场未允许该即兴动作。');
    let selected = null;
    for (const key of ids) {
      if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,300}$/.test(key)) throw Error('场内动作编号无效。');
      if (automatic && key !== id) continue;
      const action = project.actions[locate(project.actions, key, '场内动作')];
      if (action.use === 'plot') throw Error('剧情动作必须由分支指定，不能作为场内动作。');
      if (!source.pose || action.from !== source.pose || action.to !== source.pose)
        throw Error('场内动作必须从本场姿态开始并回到该姿态。');
      if (key === id) selected = action;
    }
    return selected;
  }

  // 生成计划不改变世界状态。只有演出成功后，调用方才用 next 提交 change。
  function plan(project, sourceIndex, world, branchId, proposal, motion, visited) {
    const nodes = project?.nodes;
    const source =
      Number.isInteger(sourceIndex) &&
      sourceIndex >= 0 &&
      Array.isArray(nodes) &&
      sourceIndex < nodes.length &&
      nodes[sourceIndex];
    if (!source || source.ending || !Array.isArray(source.branches)) throw Error('当前场景不可继续演出。');
    const id = branchId ?? null;
    const proposed = proposal != null;
    let gesture = null;
    if (proposed) {
      if (source.mode !== 'guided' && source.mode !== 'free') throw Error('固定演出不接受即兴建议。');
      const keys = ['line', 'emotion', 'reason', 'branchId', 'delta', 'gestureId'];
      if (
        typeof proposal !== 'object' ||
        Array.isArray(proposal) ||
        !Object.hasOwn(proposal, 'branchId') ||
        !Object.hasOwn(proposal, 'delta') ||
        Object.keys(proposal).some((k) => !keys.includes(k))
      )
        throw Error('即兴建议包含无效字段。');
      for (const name of ['line', 'emotion', 'reason']) {
        if (!Object.hasOwn(proposal, name)) continue;
        const value = proposal[name];
        if (typeof value !== 'string' || !value.trim() || value.length > 600 || [...value].length > 300)
          throw Error('即兴建议中的文本无效。');
      }
      if (proposal.branchId !== id) throw Error('即兴建议与本轮分支不一致。');
      if (
        proposal.delta !== 0 &&
        !(
          id === null &&
          source.mode === 'free' &&
          source.pulse &&
          (proposal.delta === 1 || proposal.delta === -1)
        )
      )
        throw Error('本轮不允许这样改变状态。');
      if (Object.hasOwn(proposal, 'gestureId') && proposal.gestureId !== null) {
        if (id !== null && motion?.automatic !== true) throw Error('选中分支时不能另选场内动作。');
        gesture = resolveGesture(project, source, proposal.gestureId, motion);
      }
    }

    function stateKey(key) {
      locate(project.variables, key, '状态变量');
      if (
        !world ||
        !Object.hasOwn(world, key) ||
        !Number.isInteger(world[key]) ||
        world[key] < 0 ||
        world[key] > 10
      )
        throw Error('当前状态值缺失或越界。');
      return key;
    }
    if (id === null) {
      const change =
        proposed && proposal.delta !== 0 ? { key: stateKey(source.pulse), delta: proposal.delta } : null;
      return {
        dest: sourceIndex,
        branch: null,
        action: gesture,
        change,
        kind: proposed ? 'improvise' : 'clarify',
      };
    }

    const branch = source.branches[locate(source.branches, id, '当前场景的分支')];
    for (const reqField of ['requires', 'unless']) {
      if (!Object.hasOwn(branch, reqField)) continue;
      const prior = nodes[locate(nodes, branch[reqField], '前置场景')];
      if (prior === source || prior.ending) throw Error('前置场景不能是当前场景或结局。');
    }
    for (const g of [...(branch.gate ? [branch.gate] : []), ...(branch.gates || [])]) {
      stateKey(g.key);
      if (!Number.isInteger(g.min) || g.min < 0 || g.min > 10) throw Error('分支门槛越界。');
      if (Object.hasOwn(g, 'max') && (!Number.isInteger(g.max) || g.max < g.min || g.max > 10))
        throw Error('分支上限门槛越界。');
    }
    if (!allowed(branch, world, visited)) throw Error('分支条件尚未满足。');
    const dest = locate(nodes, branch.to, '目标场景');
    const target = nodes[dest];
    if (gesture && branch.actionId !== '') throw Error('已绑定动作的分支不能叠加场内动作。');
    const action = branch.actionId
      ? project.actions[locate(project.actions, branch.actionId, '分支动作')]
      : gesture;
    let change = null;
    if (
      !source.pose ||
      !target.pose ||
      (action ? action.from !== source.pose || action.to !== target.pose : !source.chapterCut && source.pose !== target.pose)
    )
      throw Error('动作与场景的起止姿态不匹配。');
    if (source.kind === 'variable') {
      const setting = source.setVariable;
      if (!setting || (Object.hasOwn(setting, 'value') === Object.hasOwn(setting, 'delta')))
        throw Error('请先为变量节点设置一个有效的数值。');
      const field = Object.hasOwn(setting, 'value') ? 'value' : 'delta';
      const amount = setting[field];
      if (!Number.isInteger(amount) || amount < (field === 'value' ? 0 : -10) || amount > 10)
        throw Error('变量节点的值越界。');
      change = { key: stateKey(setting.key), [field]: amount };
    } else {
      const items = [...(branch.effect ? [branch.effect] : []), ...(branch.effects || [])];
      for (const ef of items) {
        if (!Number.isInteger(ef.delta) || ef.delta < -10 || ef.delta > 10)
          throw Error('剧本中的状态变化量越界。');
      }
      if (items.length === 1 && !branch.effects) {
        change = { key: stateKey(items[0].key), delta: items[0].delta };
      } else if (items.length) {
        change = items.map((ef) => ({ key: stateKey(ef.key), delta: ef.delta }));
      }
    }
    return { dest, branch, action, change, kind: 'transition' };
  }

  const api = { allowed, next, outcome, plan, prepare, transport, playMovie };
  if (typeof window !== 'undefined') window.StoryRuntime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
