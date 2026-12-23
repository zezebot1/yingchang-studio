'use strict';

// Only completed turns count. Undo, replay, and a return to the same scene follow the same trail.
function activeDetour(node, rounds = historyList) {
  if (node.ending || node.mode !== 'free') return null;
  for (let i = rounds.length - 1; i >= 0; i--) {
    const r = rounds[i];
    if (r.status !== 'completed') continue;
    if (r.source !== node.id || r.branch || r.detour?.step === 'return') return null;
    if (!r.detour) continue;
    const { title, aim, beat } = r.detour;
    return { title, aim, beat, turn: r.detourTurn };
  }
  return null;
}

function detourInput(node, returning, rounds = historyList) {
  if (node.ending || node.mode !== 'free') return {};
  const current = activeDetour(node, rounds);
  const returnTo = node.name + ' · ' + (node.goal?.trim() || node.line);
  if (!current) {
    if (returning) throw Error('本场没有进行中的支线。');
    return { detour: { phase: 'available', title: '', aim: '', beat: '', turn: 0, returnTo } };
  }
  // A player's explicit return goes straight to the closing phase.
  const closing = returning || current.turn === 3;
  return {
    detour: { ...current, phase: closing ? 'closing' : 'active', turn: closing ? 3 : current.turn, returnTo },
  };
}

function finishDetour(record, detail, node, rounds = historyList) {
  const current = activeDetour(node, rounds);
  if (!detail) {
    if (current && record.branch) record.outcome = '结束「' + current.title + '」 · ' + record.outcome;
    return;
  }
  record.detour = detail;
  record.detourTurn = (current?.turn || 0) + (detail.step === 'return' ? 0 : 1);
  const label = { open: '进入支线', continue: '继续支线', return: '结束支线' }[detail.step];
  const outcome = label + '「' + detail.title + '」';
  if (!record.branch) record.name = '即兴支线 · ' + detail.title;
  record.outcome = record.branch
    ? outcome + ' · ' + record.outcome
    : detail.step === 'return'
      ? outcome + ' · 回到「' + node.name + '」'
      : outcome;
}

function localDetourExit(node) {
  const last = historyList.at(-1);
  return !modelOn(node) || (last?.manualReturn && last.status !== 'completed');
}

function returnStory() {
  if (job || tab !== 'stage') return;
  const node = nowNode();
  const current = activeDetour(node);
  if (!current) return;
  if (!localDetourExit(node)) return perform('我们先聊到这里，回到刚才的问题吧。', undefined, undefined, true);
  // An unavailable provider must not trap the player. This undoable marker is never sent as dialogue.
  historyList.push({
    source: node.id,
    targetId: node.id,
    target: node.name,
    name: '结束支线 · ' + current.title,
    status: 'completed',
    manualReturn: true,
    localReturn: true,
    committed: false,
    before: { ...world },
    input: '直接回到主线',
    reason: '本地结束',
    outcome: '回到「' + node.name + '」',
    elapsed: 0,
    marks: [],
    detour: { step: 'return', title: current.title, aim: current.aim, beat: '玩家结束了这次尝试。' },
    detourTurn: current.turn,
  });
  displayed = null;
  refresh();
}

// Offline actions only affect the running session. Authored exits still go through canTake.
function sideIdeas(title) {
  if (/电话|来电|号码|通话|回拨|录音/.test(title)) return ['对照通话记录', '听听周围的声音'];
  if (/水|河|岸|桥/.test(title)) return ['沿岸观察地形', '试探一下深浅'];
  if (/照片|相片|影像|监控/.test(title)) return ['放大边角的细节', '核对拍摄时间'];
  return ['先观察周围', '暂时停下，保留线索'];
}
function localExcursion(n, input, match) {
  if (n.mode !== 'free' || !book.flow?.story || bridge?.identify) return;
  const current = activeDetour(n);
  const raw = input.trim().replace(/[。！]+$/, '');
  if (!raw || n.branches.some((b) => [b.example, b.name].some((t) => norm(t) === norm(raw)))) return;
  const alternative =
    /(?:把|尝试|尝一尝|利用|调|伸|拆|摸|离开|扔|丢|开|一起|说|叫|跳|推|拉|关|带|送|站|写|喊|取|退|跑|藏|改|转|报|求|爬|放|发|接近|先|试试|不如|改为|换个|另外|能否|能不能|我想|我们|我去|看看|检查|查看|调查|找|回拨|拨打|录音|放大|拿|观察|调查|沿着|打开|躲|蹲|绕|查|翻|用|请|让|拍|听听|记下|对照|核对|试探|救|打给|敲|问问|叫)/;
  if (match && !/(?:先别|先不|不[想要]|别急|换个|不如|改为|另外|能不能先|先查)/.test(raw)) return;
  if (!current && !alternative.test(raw)) return;
  const aim = current?.aim || raw.slice(0, 150),
    title =
      current?.title ||
      raw
        .replace(/^.*[，,]/, '')
        .replace(/^(我们|我想|不如|要不|先)+/, '')
        .slice(0, 24) ||
      raw.slice(0, 24);
  const step = !current ? 'open' : current.turn >= 3 || raw.includes('暂时停下') ? 'return' : 'continue';
  const clues = {
    对照通话记录: '三次来电的间隔完全相同，都是七秒。',
    听听周围的声音: '雨声里混进了很轻的铃声，听起来像是从门外传来的。',
    沿岸观察地形: '上游有一处水面很平，岸边还留着脚印。',
    试探一下深浅: '脚下的泥突然松了，我赶紧退回了岸上。',
    放大边角的细节: '玻璃的反光里，还站着一个人。',
    核对拍摄时间: '照片上的时间，和我记得的差了整整一天。',
    先观察周围: '我停下来听了一会儿。等一下，刚才好像有什么动静。',
  };
  const attempt = raw.slice(0, 80);
  const opening = /号码|回拨|来电|电话|通话/.test(aim)
    ? '我翻开了最近的通话。奇怪，这个号码在昨天就打来过。'
    : /录音/.test(aim)
      ? '我开始录音了。等一下，耳机里怎么会有另一个人的呼吸声？'
      : /照片|相片/.test(aim)
        ? '我找到了原图。右下角一片模糊，好像有人动过。'
        : '好，先试试「' + attempt + '」。我们要留意什么？';
  const line =
    step === 'return'
      ? '我记下了「' + title + '」这条线索。刚才的事，你想怎么选？'
      : step === 'open'
        ? opening
        : Object.hasOwn(clues, raw)
          ? clues[raw]
          : '「' + attempt + '」这一步我试过了。接下来要继续查，还是回去？';
  const changed = historyList.some((r) => r.source === n.id && r.detour && r.done && r.change);
  const delta = step === 'continue' && n.pulse === 'trust' && !changed ? 1 : 0;
  const detail = { step, title, aim, beat: line };
  return [
    null,
    '本地规则 · 临时支线',
    { line, emotion: '思考', branchId: null, reason: '试探新办法', gestureId: null, delta },
    undefined,
    detail,
  ];
}
function sideSuggestions(n) {
  const side = activeDetour(n);
  if (!side || modelOn(n) || !book.flow?.story || side.turn >= 3) return '';
  const options = sideIdeas(side.title).filter(
    (s) => !historyList.slice(-side.turn).some((r) => r.input === s),
  );
  return options.length
    ? '<div class="suggest sidesteps">' +
        options.map((s) => button('sideChoice', s, '', 'chip')).join('') +
        '</div>'
    : '';
}

function detourStatus(node) {
  const active = activeDetour(node);
  if (!active) return '';
  const { turn, title, aim, beat } = active;
  const buttonText = localDetourExit(node) ? '直接回到主线' : '回到主线';
  const hint = turn === 3 ? '下一轮收束' : '第 ' + turn + ' 轮';
  return `<section id="detourStatus" data-turn="${turn}" aria-label="即兴支线">
    <div class="detourHeading"><div><small>${icon('route', 14)} 即兴支线 · ${hint}</small><strong>${esc(title)}</strong></div>
      ${button('returnStory', buttonText, 'back', 'edge small', job ? 'disabled' : '')}</div>
    <details><summary aria-live="polite">${esc(beat)}</summary><p>这次尝试 · ${esc(aim)}</p><p>返回场景 · ${esc(node.name)}</p></details>
  </section>`;
}
