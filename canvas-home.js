'use strict';
// Blank boards, the ideas workspace and the optional starter share the same creation commands.
const CanvasHome = (() => {
  const shapes = {
    ideas:
      'M12 2a7 7 0 0 0-4.6 12.3c.9.8 1.1 1.7 1.1 2.7h7c0-1 .2-1.9 1.1-2.7A7 7 0 0 0 12 2ZM9.5 21h5M10 10l2 2 2-2M12 12v5',
    libraryMotion:
      'M5 4h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7.5 8v7m4-7 4.5 3.5-4.5 3.5z',
    canvas: 'M3 4.8A1.8 1.8 0 0 1 4.8 3H9v6H3V4.8ZM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6z',
    starInk: 'M11 3C10 9.5 8.5 11 2 12c6.5 1 8 2.5 9 9 1-6.5 2.5-8 9-9-6.5-1-8-2.5-9-9ZM20 2v5m-2.5-2.5h5',
    rightSmall: 'M10 6l6 6-6 6',
    boardChat: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3V6a2 2 0 0 1 2-2Zm3 5h9m-9 4h5',
    playing: 'M7 3l14 9-14 9z',
    newScene:
      'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M12 8v8m-4-4h8',
  };
  function rail() {
    Object.assign(paths, shapes);
    return `<aside class="ycRail" aria-label="工作区">
      <button class="railMark" data-cmd="library" title="映场 · 我的项目" aria-label="映场 · 我的项目"><img src="${YingBrand.compact}" alt=""></button>
      <div class="railTabs">${[
        ['ideas', 'ideas', '创意'],
        ['motions', 'libraryMotion', '动作库'],
        ['canvas', 'canvas', '画布'],
      ]
        .map(
          ([id, g, t]) =>
            `<button data-desk="${id}" aria-pressed="${id === 'canvas'}"><span>${icon(g, 22)}</span>${t}</button>`,
        )
        .join('')}</div>
    </aside>`;
  }
  // Original vector miniatures. All three choices work offline.
  const art = {
    script: `<path d="M10 15 36 7l10 32-26 8z" fill="#3b73d6" stroke="#7daeff"/>
      <g transform="rotate(8 35 26)"><rect x="20" y="6" width="28" height="36" rx="5" fill="url(#fog)" stroke="#cbecff"/>
      <path d="M26 15h10m-10 6h16m-16 5h13m-13 5h7" stroke="#5989d9" stroke-width="2.2" stroke-linecap="round"/></g>
      <circle cx="46" cy="36" r="10" fill="#185ede" stroke="#88c7ff"/><path d="M46 41V31m-4 4 4-4 4 4" stroke="white" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    agent: `<path d="M5 38Q21 36 31 15C42-5 59 11 41 25Q30 34 19 36" fill="none" stroke="#5b9297" opacity=".55"/>
      <path d="M29 4C27 21 21 26 6 28c15 2 21 7 23 23 3-16 7-20 23-23C36 25 32 21 29 4" fill="url(#prism)" stroke="#cafff7"/>
      <path d="M29 8v20H10M29 47V28h20" fill="#63e7cc"/><path d="M49 1q-1 10-10 11 9 1 10 10 2-9 11-10-9-1-11-11Z" fill="#cfb4ff"/>
      <circle cx="11" cy="13" r="2" fill="#8affea"/><circle cx="50" cy="42" r="2.5" fill="#93a8ff"/>`,
    manual: `<path d="M18 27h10q5 0 5-6v-4q0-5 5-5h9M22 27h6q5 0 5 5v5q0 5 5 5h8" stroke="#b692fc" stroke-width="2.4" fill="none"/>
      <rect x="3" y="17" width="23" height="20" rx="5" fill="url(#lilac)" stroke="#e5dfff"/>
      <path d="M10 27h9m-4.5-4.5v9" stroke="#6537b5" stroke-width="2" stroke-linecap="round"/>
      <rect x="41" y="4" width="18" height="16" rx="4" fill="#a589f0" stroke="#d9c3ff"/>
      <rect x="41" y="34" width="18" height="16" rx="4" fill="url(#lilac)" stroke="#d9c3ff"/>`,
  };
  const defs = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="fog" x1="0" y1="0" x2="0.7" y2="1"><stop stop-color="#f3fdff"/><stop offset="1" stop-color="#8cb7ff"/></linearGradient>
  <linearGradient id="lilac" x2=".8" y2="1"><stop stop-color="#fff6ff"/><stop offset="1" stop-color="#b69bff"/></linearGradient>
  <linearGradient id="prism" x2=".75" y2="1"><stop stop-color="#cbfff4"/><stop offset=".48" stop-color="#7fe9fa"/><stop offset=".98" stop-color="#9784ff"/></linearGradient>
  </defs></svg>`;
  const cursor = `<svg width="27" height="27" viewBox="0 0 32 32" aria-hidden="true"><path d="M6 4 28 14 18 17 14 28Z" fill="url(#prism)" stroke="#e1fff8" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
  function empty(seed, cast) {
    const cards = [
      ['script', 'importBoard', '导入剧本', '上传文档或粘贴原稿'],
      ['agent', 'generateScript', '生成剧本', '和 AI 一起构思情节'],
      ['manual', 'manual', seed?.opening ? '继续写节点' : '手动添加节点', '从第一个场景开始'],
    ];
    return `<section class="blankBoard" aria-label="空白画布">
      ${defs}<button class="blankChapter" data-wf="emptyChapter">${icon('plus', 15)}新建章节</button><div class="blankHint">双击画布 ${cursor} 添加节点</div>
      <div class="blankChoices">${cards.map(([type, cmd, title, sub]) => `<button data-wf="${cmd}" class="entryTile ${type}"><svg viewBox="0 0 64 54" width="50" height="44" aria-hidden="true">${art[type]}</svg><strong>${title}</strong><small>${sub}</small><i>${icon('arrow', 16)}</i></button>`).join('')}</div>
      <div class="blankExamples"><span>试试示例</span><button data-wf="galgameExample">樱雨时节 · Galgame 教学 ${icon('rightSmall', 13)}</button><button data-wf="guardianExample">隐形守护者 · 12章谍战 ${icon('rightSmall', 13)}</button><button data-wf="mistExample">雾港末班电 · 谍战 ${icon('rightSmall', 13)}</button><button data-wf="routeExample">零点站台 · 分支图 ${icon('rightSmall', 13)}</button><button data-wf="rain">雨夜来电 ${icon('rightSmall', 13)}</button><button data-wf="template">第七秒 · 多章节 ${icon('rightSmall', 13)}</button></div>
      <label class="canvasLead">${icon('user', 16)} 主演<select aria-label="剧本主演" data-lead-role>${cast}</select></label>
    </section>`;
  }
  function manual(seed, e, dialogue) {
    const split = seed.split ?? !!(seed.left || seed.right);
    const field = (id, title, hint) =>
      `<label>${title}<input data-seed="${id}" maxlength="80" placeholder="${hint}" value="${e(seed[id])}"></label>`;
    return `<div class="nodeForm">
      <div class="forkpair">${field('title', '作品名称', '未命名作品')}${field('chapter', '章节名称', '第一章')}</div>
      ${field('name', '节点名称', '开场')}
      ${dialogue || `<label>开场内容<textarea data-seed="opening" rows="4" maxlength="1500">${e(seed.opening)}</textarea></label>`}
      <label class="seedCheck"><input type="checkbox" data-seed="split" ${split ? 'checked' : ''}><span data-choice-label>以选择节点开场，添加两个选项</span></label>
      <div class="splitFields" ${split ? '' : 'hidden'}>
        <label data-after-talk hidden>选择节点提问<input data-seed="question" maxlength="300" placeholder="接下来，你打算怎么办？" value="${e(seed.question)}"></label>
        <div class="forkpair">${field('left', '玩家选项 A', '例，接听')}${field('right', '玩家选项 B', '例，挂断')}</div>
        <label class="seedCheck"><input type="checkbox" data-seed="free" ${seed.free === false ? '' : 'checked'}>允许玩家自由输入，探索临时支线</label>
      </div>
      <p>多句对白会放在同一个节点里。之后可在画布上连接选择、视频或下一段对话。</p>
      <div class="formActions"><button data-wf="close">取消</button><button class="wprimary" data-wf="startStory">添加到画布 ${icon('arrow', 16)}</button></div>
    </div>`;
  }
  function single(seed, actor) {
    const line = seed.opening?.trim();
    if (!line) throw Error('请先写下这个场景的开场内容。');
    return {
      version: 1,
      title: seed.title?.trim() || '未命名作品',
      actor,
      actorId: 'lead',
      setup: line,
      chapters: [{ id: 'ch1', title: seed.chapter?.trim() || '第一章', goal: '' }],
      variables: [{ id: 'trust', name: '信任', initial: 3 }],
      actions: [],
      nodes: [
        {
          id: 'opening',
          kind: 'dialogue',
          chapterId: 'ch1',
          name: seed.name?.trim() || '开场',
          pose: '桌前',
          line,
          ending: true,
          branches: [],
        },
      ],
    };
  }

  const concepts = [
    [
      'rain',
      '雨夜来电',
      '悬疑',
      '写《雨夜来电》，玩家可以选接听或挂断。接听后她轻轻点头，听见未来的自己说别出门。挂断后她缓缓摇头，门外响起同样的铃声。',
    ],
    ['play', '第七秒', '记忆', '写三章互动剧本《第七秒》，姐姐收到父亲遗留的录音带，玩家要决定是否揭开往事。'],
    ['care', '迟来的信', '亲情', '写三章互动剧本《迟来的信》，玩家在离家前一夜发现一封从未寄出的家书。'],
  ];
  function ideas(text, story, e, mode) {
    return `<div class="ideaPage">
      <section class="ideaHero">
        <h1>${story ? '接下来，会发生什么？' : '你的故事，从哪里开始？'}</h1>
        <div class="ideaEntry"><textarea data-idea maxlength="4000" aria-label="创意描述" placeholder="${story ? '试试给当前剧本增加一条支线…' : '写下故事背景、主角，或一个让玩家为难的选择…'}">${e(text)}</textarea>
          <div><span>${icon('starInk', 15)} ${e(mode)}</span><button data-wf="useIdea" class="wprimary">${story ? '生成修改提案' : '生成剧本提案'}${icon('arrow', 17)}</button></div>
        </div>
      </section>
      <section class="ideaShelf"><h2>${story ? '试试这些改编方式' : '灵感片段'}</h2>
      <div>${concepts.map(([image, title, genre], i) => `<button data-wf="ideaSample" data-value="${i}">${frame(image)}<span class="conceptMeta"><small>${story ? '改编' : genre}</small><strong>${story ? ['寻找证人', '改变结局', '点头回应'][i] : title}</strong>${icon('arrow', 18)}</span></button>`).join('')}</div></section>
    </div>`;
  }
  function prompt(i, story) {
    return story
      ? ['加一条寻找证人的支线', '把第一个结局改成两人重逢', '给第一个选项绑定点头'][i]
      : concepts[i][3];
  }
  function routeExample() {
    const nodes = [];
    const add = (id, kind, name, line, routes, chapterId = 'platform') => {
      const branches = routes.map(([to, label, extra], i) => ({
        id: id + '_' + i,
        to,
        name: label,
        example: label,
        keywords: label,
        line: kind === 'dialogue' ? line : '',
        ...(kind === 'dialogue' ? {} : { direct: true }),
        emotion: '自然',
        actionId: '',
        ...extra,
      }));
      nodes.push({
        id,
        kind,
        name,
        line,
        chapterId,
        pose: '桌前',
        ending: !branches.length,
        branches,
        ...(kind === 'ai'
          ? {
              mode: 'free',
              goal: '问清旅客为什么来找失物。不要泄露寄存柜里的东西。',
              facts: '车站即将关闭，认领失物需要凭证。',
            }
          : kind === 'choice'
            ? { mode: 'fixed' }
            : {}),
      });
    };
    add('platform_start', 'choice', '末班车进站', '广播在念你的名字。车门快关了，你先去哪儿？', [
      ['ticket', '捡起旧车票', { effect: { key: 'proof', delta: 1 } }],
      ['help', '去问站务员'],
      ['aboard', '直接上车'],
    ]);
    add('ticket', 'dialogue', '一行铅笔字', '看，票背面写着我的工号。你从哪儿捡到的？', [['counter', '继续']]);
    add('help', 'dialogue', '空无一人', '站台只剩我值班了。你也是来找失物的？', [['counter', '继续']]);
    add('aboard', 'ending', '错过的广播', '门一合上，广播终于念出了寄件人的名字。那是你失踪多年的姐姐。', []);
    add('counter', 'ai', '失物招领', '你想找什么？还有三分钟，我就要锁门了。', [
      ['check', '认领遗失物'],
      ['counter', '再聊一会儿'],
      ['leave', '告辞离开'],
    ]);
    add('check', 'condition', '有没有凭证', '核验车票', [
      ['safe', '核验通过', { gate: { key: 'proof', min: 1 } }],
      ['counter', '缺票，返回'],
    ]);
    add('leave', 'ending', '空手而归', '你刚走出车站，她便把一只没有地址的信封放回抽屉。', []);
    add(
      'safe',
      'choice',
      '十七号柜',
      '凭证对上了。这封信，你现在就要打开吗？',
      [
        ['read', '当场拆信'],
        ['save', '带回家'],
      ],
      'locker',
    );
    add(
      'read',
      'ending',
      '另一张车票',
      '信封里是明早的返程票。背面那行字，你一眼就认得。姐说，明天见。',
      [],
      'locker',
    );
    add('save', 'ending', '留到天亮', '你把信放在枕边。窗外第一声汽笛响起，家里的门铃也响了。', [], 'locker');
    return {
      version: 1,
      title: '零点站台',
      actor: '林岚',
      actorId: 'lead',
      setup: '深夜，最后一班列车即将离站。',
      actions: [],
      chapters: [
        { id: 'platform', title: '最后三分钟', goal: '' },
        { id: 'locker', title: '未寄出的信', goal: '' },
      ],
      variables: [{ id: 'proof', name: '车票', initial: 0 }],
      nodes,
    };
  }
  return { rail, empty, manual, single, ideas, prompt, routeExample };
})();
