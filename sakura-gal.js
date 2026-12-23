'use strict';
// Classic beginner-friendly Galgame blueprint:
// Common Route (Ch.1-2) -> Condition Gate Branching Point (Ch.3) ->
// Heroine Personal Routes / AI Climax / True End / Normal End / Hidden Route (Ch.4).
function sakuraGal(art) {
  const project = {
    version: 1,
    title: '樱雨时节 · 春日社团恋曲',
    actor: '林澈',
    actorId: 'lin_che',
    setup:
      '四月樱花盛开的校园社团季。作为新闻部干事，你在文艺部副部长「苏清辞」与轻音部主唱「夏知柠」之间协助筹备学园祭，不同好感度与雨天约定将导向截然不同的个人结局。',
    chapters: [],
    variables: [
      { id: 'qing', name: '清辞好感', initial: 1 },
      { id: 'ning', name: '知柠好感', initial: 1 },
      { id: 'mood', name: '社团默契', initial: 1 },
    ],
    nodes: [],
    actions: [],
  };
  const stills = {};
  const eff = (key, delta) => ({ effect: { key, delta } });
  const effs = (...items) => ({ effects: items.map(([key, delta]) => ({ key, delta })) });
  const req = (id) => ({ requires: id });
  const gate = (key, min) => ({ gate: { key, min } });
  const gates = (...items) => ({ gates: items.map(([key, min]) => ({ key, min })) });
  const combo = (...parts) => Object.assign({}, ...parts);

  let chapterId;
  function chapter(id, title, goal) {
    chapterId = id;
    project.chapters.push({ id, title, goal });
  }
  function scene(id, kind, shot, name, line, exits = [], extra = {}) {
    const branches = exits.map(([example, to, rule = {}, keywords], i) => ({
      id: id + '_b' + i,
      name: example,
      example,
      keywords: keywords || example,
      ...(kind === 'dialogue' ? { line } : { line: '', direct: true }),
      emotion: '自然',
      actionId: '',
      to,
      ...rule,
    }));
    project.nodes.push({
      id,
      kind,
      chapterId,
      name,
      line,
      pose: '站立',
      branches,
      ending: kind === 'ending',
      ...(kind === 'choice' ? { mode: 'fixed' } : {}),
      ...extra,
    });
    stills[id] = art[shot] || art.dawn || '';
  }
  const narrate = (line) => ['旁白', line];
  const say = (id, shot, name, lines, next, extra = {}) => {
    const pages = lines.map((x) => (typeof x === 'string' ? { line: x } : { name: x[0], line: x[1] }));
    scene(id, 'dialogue', shot, name, pages[0].line, [['继续', next]], { pages, ...extra });
  };
  const ask = (id, shot, name, line, routes, extra = {}) =>
    scene(id, 'choice', shot, name, line, routes, extra);
  const check = (id, name, ...routes) =>
    scene(id, 'condition', 'wire', name, '自动判定女主好感度与雨天伏笔，分配个人线走向', routes);
  const end = (id, shot, name, line) => scene(id, 'ending', shot, name, line);

  // ================= 第1章 · 共通线 I：樱花坂道招新 =================
  chapter('c1', '樱花坡道与社团招新', '共通线开篇：结识两位女主并产生第一次好感分流。');
  say(
    'gal_open',
    'dawn',
    '四月樱坂初遇',
    [
      narrate('四月中旬的风里飘着细碎樱花瓣，教学楼走廊里正播放着社团招新广播。'),
      ['苏清辞', '林同学，这箱校史特刊有点重，方便搭把手送去旧书馆吗？'],
      ['夏知柠', '喂别听她一本正经啦——学园祭主题歌试听小样刚录完，来天台听第一遍吧！'],
      ['林澈', '两位同时邀约，下午的空闲时间却只够先去一边帮忙……'],
    ],
    'gal_club_q',
  );
  ask('gal_club_q', 'visitor', '放学后的选择', '两位女生都在楼梯口望着你，你打算先去哪里帮忙？', [
    ['先帮苏清辞搬运校史特刊去旧书馆', 'gal_c1_qing', effs(['qing', 2], ['mood', 1])],
    ['先陪夏知柠去天台试听主题歌并改传单', 'gal_c1_ning', effs(['ning', 2], ['mood', 1])],
    ['婉拒两边，独自先去校门口买限时周边', 'gal_c1_lazy', eff('mood', -1)],
  ]);
  say(
    'gal_c1_qing',
    'wire',
    '旧书馆午后',
    [
      narrate('阳光透过百叶窗落在旧书架上。清辞踮起脚归档特刊，递给你一杯温麦茶。'),
      ['苏清辞', '谢谢你总是这么靠谱……其实学园祭那天，我有件很重要的话想对你说。'],
    ],
    'gal_rain_scene',
  );
  say(
    'gal_c1_ning',
    'ferry',
    '天台吉他的风',
    [
      narrate('知柠坐在天台水泥栏杆旁拨响木吉他，夕阳把她的马尾染成橘金色。'),
      ['夏知柠', '哈哈果然挑对了搭档！等你写好采访稿，学园祭安可曲特意留给你点歌哦。'],
    ],
    'gal_rain_scene',
  );
  say(
    'gal_c1_lazy',
    'operator',
    '独行归途',
    [
      narrate('你溜出校门逛了一圈游戏店，错过了一整个下午的社团排练与整理分工。'),
    ],
    'gal_rain_scene',
  );

  // ================= 第2章 · 共通线 II：雨天约定与QTE =================
  chapter('c2', '梅雨归途与筹备危机', '常见 Galgame 关键伏笔 Flag + 限时 QTE 突发事件，随后再次收敛。');
  say(
    'gal_rain_scene',
    'call',
    '突如其来的五月雨',
    [
      narrate('两周后的傍晚骤降大雨。教学楼门口只剩一把社团公用折叠伞。'),
      narrate('清辞手里抱着装裱好的油画海报，而知柠的吉他软包就在风廊边缘。'),
    ],
    'gal_rain_q',
  );
  ask('gal_rain_q', 'call', '一把雨伞的选择', '走廊屋檐雨帘越来越密，你会怎么做？', [
    ['把折叠伞撑向苏清辞身侧并送她进站（解锁雨天约定）', 'gal_umbrella', effs(['qing', 2], ['mood', 1])],
    ['帮夏知柠罩好吉他防雨袋，护送她赶末班巴士', 'gal_c2_bus', effs(['ning', 2], ['mood', 1])],
    ['脱下校服外套一起抱住海报冲进便利店躲雨', 'gal_poster_qte'],
  ]);
  say(
    'gal_umbrella',
    'dawn',
    '伞下的并肩约定',
    [
      narrate('雨水顺着伞骨滑落，她下意识往你肩旁靠了半步，指尖轻攥着画框。'),
      ['苏清辞', '林澈，如果下周烟火晚会放晴的话……一起站在旧书馆窗台看吧。'],
    ],
    'gal_poster_qte',
  );
  say(
    'gal_c2_bus',
    'ferry',
    '雨夜站台灯光',
    [
      narrate('赶在关门前把吉他送进公交车厢。知柠趴在后车窗冲你比了个吉他手势。'),
      ['夏知柠', '下周演出台下第一排中间位置给你占着，不许迟到！'],
    ],
    'gal_poster_qte',
  );
  ask(
    'gal_poster_qte',
    'ferry',
    '天台风吹落海报',
    '学园祭前一晚布展时狂风骤起，主视觉海报突然被掀飞出天台护栏！',
    [
      ['立刻跨步扑向前沿伸手一把捞住画筒', 'gal_fireworks_prep', eff('mood', 2)],
      ['慢了半秒没抓稳，海报吹落进楼下冬青丛（超时默认）', 'gal_c2_drop', eff('mood', -1)],
    ],
    { timeout: 8 },
  );
  say(
    'gal_c2_drop',
    'operator',
    '连夜补绘的疲惫',
    [
      narrate('虽然捡回来的海报边缘沾了泥水，大家还是勉强修补完成，不过气氛多少有些疲惫。'),
    ],
    'gal_fireworks_prep',
  );

  // ================= 第3章 · 好感度分歧点（条件节点教学模板） =================
  chapter('c3', '烟火前夜 · 个人线分歧', '标准 Galgame 核心开关：一个条件节点同时判定隐藏全员线、清辞线、知柠线与普通线。');
  say(
    'gal_fireworks_prep',
    'dawn',
    '学园祭夜幕降临',
    [
      narrate('晚上七点半，教学楼顶层的霓虹灯串次第亮起，烟火大会倒计时还有最后半小时。'),
      narrate('站在中庭十字路口的你，这段春天的点滴陪伴即将给出答案——'),
    ],
    'gal_route_check',
  );
  check(
    'gal_route_check',
    '个人线分歧判定',
    [
      '【隐藏彩蛋线】清辞≥3、知柠≥3 且 默契≥4（兼顾二人并救下海报）',
      'gal_secret_club',
      gates(['qing', 3], ['ning', 3], ['mood', 4]),
    ],
    [
      '【苏清辞个人线】清辞好感 ≥ 4 且曾触发雨伞约定',
      'gal_route_qing',
      combo(req('gal_umbrella'), gate('qing', 4)),
    ],
    ['【夏知柠个人线】知柠好感 ≥ 4', 'gal_route_ning', gate('ning', 4)],
    ['【默认共通线】好感度未达 4 分 · 止步普通友人', 'gal_route_normal'],
  );

  // ================= 第4章 · 终章：个人线与真结局 =================
  chapter('c4', '樱花树下的答案', '两条个人专属结局、一条隐藏社团全员合照结局与一条共通 Normal End。');
  say(
    'gal_secret_club',
    'dawn',
    '风止星火全员夜',
    [
      narrate('烟火炸开的瞬间，苏清辞抱着相机、夏知柠背着吉他同时笑吟吟地小跑过来。'),
      ['苏清辞', '还好海报保住了——今年新闻部与轻音部，好像比往年都更默契了呢。'],
      ['夏知柠', '别愣着啦林大记者，快站中间！三、二、一，笑！'],
    ],
    'gal_end_harem',
  );
  end(
    'gal_end_harem',
    'dawn',
    '【隐藏彩蛋结局】春天属于我们所有人',
    '快门定格了烟火与少男少女的笑容。那年学园祭的整版特刊，成了社团日后传看无数遍的青春起点。',
  );

  scene(
    'gal_route_qing',
    'ai',
    'dawn',
    '旧书馆窗边的告白',
    '烟火光芒映在旧书馆玻璃窗上，苏清辞转过身轻声问：“林澈，下学期……还愿意和我一起守着这间社团教室吗？”（可选择按钮，或自己打字对她告白）',
    [
      ['握住她的手认真告白：“不止下学期，我想一直和你在一起。”', 'gal_end_qing_true', {}, '喜欢,在一起,告白,答应,我愿意'],
      ['含糊避开视线回答“看社团安排吧”', 'gal_end_qing_be', {}, '再看,算了,只做朋友,抱歉'],
    ],
    {
      mode: 'free',
      facts: '你已经通过雨伞约定进入苏清辞个人线，旧书馆只剩你们两人。',
      goal: '回应苏清辞的心意；真诚告白达成 True End，含糊回避则遗憾错过。',
    },
  );
  end(
    'gal_end_qing_true',
    'dawn',
    '【清辞 True End】风起樱庭时',
    '她微微红着眼眶点头微笑，窗外漫天春夜烟火安静倒映在彼此瞳孔里。从这个春天起，故事才真正翻开第一页。',
  );
  end(
    'gal_end_qing_be',
    'call',
    '【遗憾 BE】风停旧书窗',
    '清辞沉默着轻声道了句“晚安”，轻轻关上书架灯开关。有些未能说出口的话，永远留在了那个五月夜晚。',
  );

  ask('gal_route_ning', 'ferry', '天台安可时刻', '演唱会在欢呼声里落幕，夏知柠喘着气递过第二枚刻着日期的吉他拨片：', [
    ['接过拨片笑道：“下一场巡演专属记者我先预订了，做我女朋友吧！”', 'gal_end_ning_true'],
    ['笑着拍拍她肩膀：“今天唱得超棒，明天见啦！”', 'gal_end_ning_be'],
  ]);
  end(
    'gal_end_ning_true',
    'dawn',
    '【知柠 True End】盛夏安可曲',
    '夏知柠愣了两秒随后灿烂笑开，一把扑进你怀里：“笨蛋，这句话我等了整整两周啦！”',
  );
  end(
    'gal_end_ning_be',
    'visitor',
    '【Normal End】后台错身而过的掌声',
    '她轻轻叹了口气收起笑意：“谢啦，明早排练见。”热闹后台人声鼎沸，心照不宣的距离却停在了朋友线内。',
  );

  say(
    'gal_route_normal',
    'visitor',
    '屋檐下的并肩远眺',
    [
      narrate('中庭挤满欢呼的人群，大家热热闹闹看完最后一束礼花，又聊着下周的随堂测验散场。'),
    ],
    'gal_end_normal',
  );
  end(
    'gal_end_normal',
    'wire',
    '【共通结局】毕业册里的蝉鸣',
    '没有惊天动地的告白，也没有遗憾撕裂。平淡温暖的春日社团生活悄然翻篇，照片夹在毕业册最干净的一页。',
  );

  return {
    project,
    stills,
    art: false,
    positions: {},
    sources: {},
    source: '',
    flow: {
      story: true,
      step: 3,
      space: 'story',
      name: project.actor,
      chat: false,
      selected: [],
      direction: [],
      board: {
        open: project.chapters.map((c) => c.id),
        fit: true,
        dagLayout: true,
        minimap: true,
        storyboard: 1,
        refsOff: true,
      },
    },
  };
}
if (typeof module !== 'undefined' && module.exports) module.exports = sakuraGal;
