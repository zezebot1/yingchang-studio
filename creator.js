'use strict';
const audienceMode = new URLSearchParams(location.search).get('view') === 'play';

// Keep a custom provider token in the creator tab. Only a child opened by this tab
// may request a performance, and only while the original project/config is active.
function connectPlayer(child, cfg) {
  const expire = setTimeout(stop, 30000);
  function stop() {
    window.removeEventListener('message', connect);
    clearTimeout(expire);
  }
  function connect(event) {
    if (event.source !== child || event.origin !== location.origin || event.data !== 'yc-play-ready') return;
    stop();
    if (typeof child.attachPerformance !== 'function') return;
    child.attachPerformance(async (data, signal) => {
      if (liveModel !== cfg || book?.key !== cfg.bookKey)
        throw Error('演出连接已关闭，请从创作页重新打开玩家窗口。');
      return generatePerformance(cfg, structuredClone(data), signal);
    });
  }
  window.addEventListener('message', connect);
}
async function joinPerformance() {
  if (!window.opener || location.origin === 'null') return;
  return new Promise((resolve) => {
    const finish = (relay) => {
      clearTimeout(timeout);
      delete window.attachPerformance;
      window.opener = null;
      resolve(relay);
    };
    const timeout = setTimeout(finish, 4000);
    window.attachPerformance = finish;
    window.opener.postMessage('yc-play-ready', location.origin);
  });
}
function syncModelLabel() {
  const el = document.querySelector('.wf .ubar [data-cmd=liveConfig]');
  if (el) {
    const enabled = liveModel?.bookKey === book.key;
    el.innerHTML = icon('magic', 15) + (enabled ? 'AI 已启用' : '演出模型');
    el.classList.toggle('enabled', enabled);
    const hint = document.querySelector('.modehint');
    if (hint && document.querySelector('[data-freedom]')?.value === 'free')
      hint.textContent =
        (enabled ? '演出模型已启用。' : '本地规则可试走支线，接入演出模型后可即兴生成。') +
        '玩家可探索三轮，随时回到当前场景。';
  }
}

const openingStory = (() => {
  const rain = {
    title: '雨夜来电',
    opening: '雨声盖过了门外的脚步。陌生号码第三次亮起，你觉得我该接吗？',
    left: '接听',
    right: '挂断',
    free: true,
    replies: [
      '我听见了自己的声音。她说，她来自明天，让我千万别出门。',
      '我挂掉了。等一下……同样的铃声，怎么从门外传来了？',
    ],
    actions: ['nod_soft', 'shake_soft'],
    ends: ['明天的警告', '门外的铃声'],
    captions: [
      '她反锁了门。第二天清晨，那通电话从通话记录里消失了。',
      '门缝底下透进一线光，屏幕上亮着她自己的名字。',
    ],
  };
  const words = (s) =>
    s
      .split(/[，,]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .join(',') || '选择';
  function build(seed, actor = '林岚', available = []) {
    const title = seed.title?.trim() || '未命名故事',
      line = seed.opening?.trim();
    const options = [seed.left?.trim(), seed.right?.trim()];
    if (!line || !options[0] || !options[1])
      throw Error('请先填写开场台词和两个玩家选项，也可以取消勾选「以选择节点开场，添加两个选项」。');
    if (options[0] === options[1]) throw Error('请给玩家两个不同的选项。');
    const interactive = seed.free !== false;
    const n = {
      id: 'opening',
      kind: 'choice',
      name: '开场',
      chapterId: 'ch1',
      pose: '桌前',
      line,
      ending: false,
      mode: interactive ? 'free' : 'fixed',
      goal: '由玩家决定下一步行动。',
      facts: '',
      branches: [],
    };
    if (interactive) n.pulse = 'trust';
    const nodes = [n];
    options.forEach((text, i) => {
      const id = i ? 'endB' : 'endA',
        action = seed.actions?.[i];
      const reply = seed.replies?.[i] || '好，那就按你说的，' + text + '。';
      n.branches.push({
        id: i ? 'choiceB' : 'choiceA',
        example: text,
        name: text,
        keywords: words(text),
        line: reply,
        emotion: '自然',
        actionId: available.some((c) => c.id === action) ? action : '',
        to: id,
      });
      nodes.push({
        id,
        chapterId: 'ch1',
        name: seed.ends?.[i] || text + '之后',
        ending: true,
        pose: '桌前',
        line: seed.captions?.[i] || '你选择了「' + text + '」。',
        branches: [],
      });
    });
    return {
      version: 1,
      title,
      actor,
      actorId: 'lead',
      setup: line,
      chapters: [{ id: 'ch1', title, goal: '' }],
      variables: [{ id: 'trust', name: '信任', initial: 3 }],
      actions: [],
      nodes,
    };
  }
  function local(ctx, clips) {
    const s = ctx.message.trim();
    const result = (reply, project = null) => ({ reply, project, intents: [], warnings: [], quick: !!project });
    if (
      /^(?:我该|我应该|这个软件|请问)?(?:怎么用|如何使用|从哪[里儿]开始|怎么开始|新手入门|帮助)[？?！!。]*$/.test(
        s,
      )
    )
      return result(
        ctx.project
          ? '点击场景，修改玩家选项、角色回应、动作和去向。保存后，用「玩家视角」从头体验。'
          : '在画布上点「手动添加节点」，写一句开场，也可以勾选「同时创建两个玩家选项」。也可以告诉我，比如「写《雨夜来电》，玩家可以选接听或挂断」。角色可以稍后换。',
      );
    if (ctx.project && !/(?:新写|重写|另写|新建|从头|写一个|写个|重新生成)/.test(s)) return null;
    const pair =
      s.match(
        /(?:玩家(?:可以|能)(?:选择?)?|可以选择?|选择|选项[为是：:]?)([^，。！？、\n]{1,35}?)(?:或者?|还是|、|\/)([^，。！？、\n]{1,35})/,
      ) || s.match(/一个(?:是)?([^，。；、\n]{1,35})[，、；,]\s*(?:另)?一个(?:是)?([^，。；、\n]{1,35})/);
    if (pair && /(?:多|[二两三四五六七八九十]|[2-9]|\d{2,})\s*章/.test(s))
      return result(
        '本地双选项编排只支持一章三场。可以先写开场，再用「章节管理」扩展，或切换到对话模型按要求生成多章。',
      );
    if (!pair) {
      if (!ctx.project && /^(你好|您好|帮帮我|怎么做|怎么写|怎么办|下一步做什么)[？?！!。]*$/.test(s))
        return result('先写一句角色台词和两个玩家选项，或告诉我「玩家可以选敲门或离开」。');
      if (/(?:一|1)章|(?:三|3)场|(?:两|二|2)个选/.test(s) && !/三章/.test(s))
        return result('请补充两个选项，例如「玩家可以选接听或挂断」。我会据此整理开场和两个结局。');
      return null;
    }
    const [left, right] = pair.slice(1).map((t) => t.replace(/[「」“”"' ]/g, ''));
    if (!left || !right || left === right) return result('请告诉我两个不同的选项。');
    const previous = ctx.history.filter((m) => m.role === 'user').at(-1)?.content || '';
    const title = s.match(/《([^》]{1,80})》/)?.[1] || previous.match(/《([^》]{1,80})》/)?.[1] || '未命名故事';
    const before = s
      .slice(0, pair.index)
      .split(/[。！？\n]/)
      .at(-1)
      .replace(/[，,]?(?:玩家)?$/, '')
      .trim();
    const opening =
      (before && !/写一个|我要|帮我|互动故事/.test(before)
        ? before.replace(ctx.actor || '林岚', '我') + '。'
        : '') + '你觉得我该怎么做？';
    const labels = [left, right];
    const replies = ['', ''];
    // Preserve commas within an outcome, e.g. "她点头，门打开了".
    for (const sentence of s.slice(pair.index + pair[0].length).split(/[。！？\n；;]/)) {
      let current = -1;
      for (const clause of sentence.split(/[，,]/)) {
        const part = clause.trim().replace(/^(?:如果|若)?(?:玩家)?(?:选择?)?[「“]?/, '');
        if (/^(?:两条|两个|各自|分别结束)/.test(part)) break;
        const ix = labels.findIndex(
          (label) =>
            part.startsWith(label) &&
            /^(?:[」”])?(?:之后|后|时|则|就|会|可以|将|能|[：:]|$)/.test(part.slice(label.length)),
        );
        if (ix >= 0) {
          current = ix;
          replies[ix] = part
            .slice(labels[ix].length)
            .replace(/^[」”]?(?:之后|后|时)?(?:则|就)?(?:会|可以|将|能)?[：:]?\s*/, '');
        } else if (current >= 0 && clause.trim()) {
          replies[current] += (replies[current] ? '，' : '') + clause.trim();
        }
      }
    }
    const actions = replies.map((t) =>
      /摇头/.test(t)
        ? 'shake_soft'
        : /点头/.test(t)
          ? 'nod_soft'
          : /低头/.test(t)
            ? 'look_down'
            : /挥手/.test(t)
              ? 'wave_soft'
              : '',
    );
    const captions = replies.map((t) => t?.replace(/^.*?(?:点头|摇头|低头|挥手)[，,]?/, '').trim() || '');
    const p = build(
      {
        title,
        opening,
        left,
        right,
        actions,
        captions,
        replies: replies.map(
          (t, i) =>
            t && '我' + [left, right][i] + '了。' + (captions[i] ? captions[i].replace(/^她/, '') + '。' : ''),
        ),
        free: !/只允许选择|关闭自由|禁止自由/.test(s),
      },
      ctx.actor || '林岚',
      clips,
    );
    return result('本地规则已整理成一章三场。两个选项分别通向独立结局，点开场景可以调整演出。', p);
  }
  return { build, rain, local, words };
})();
