'use strict';
// This story is authored through the same project fields and verified by the same
// schema as manual drafts. No runtime dispatch depends on the sample or its IDs.
function mistHarbor(art) {
  const project = {
    version: 1,
    title: '雾港末班电',
    actor: '沈萤',
    actorId: 'shen_ying',
    setup: '海棠港封航前夜。你值守引航台，旧搭档沈萤在对岸的报房。夜渡号上，有七个等着出庭的船厂女工。',
    chapters: [],
    variables: [
      { id: 'trust', name: '沈萤的信任', initial: 1 },
      { id: 'witness', name: '报社留底', initial: 0 },
    ],
    nodes: [],
    actions: [],
  };
  const stills = {};
  const trust = (delta) => ({ effect: { key: 'trust', delta } });
  const press = { effect: { key: 'witness', delta: 1 } };
  const requires = (id) => ({ requires: id });
  const min = (n, key = 'trust') => ({ gate: { key, min: n } });
  let chapterId;
  function chapter(id, title, goal) {
    chapterId = id;
    project.chapters.push({ id, title, goal });
  }
  function scene(id, kind, shot, name, line, exits = [], extra = {}) {
    const branches = exits.map(([example, to, rule = {}, keywords], i) => ({
      id: id + '_' + i,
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
      pose: '桌前',
      branches,
      ending: kind === 'ending',
      ...(kind === 'choice' ? { mode: 'fixed' } : {}),
      ...extra,
    });
    if (!art[shot]) throw Error('缺少分镜 ' + shot);
    stills[id] = art[shot];
  }
  const say = (id, shot, name, lines, next) => {
    const pages = lines.map((x) => (typeof x === 'string' ? { line: x } : { name: x[0], line: x[1] }));
    scene(id, 'dialogue', shot, name, pages[0].line, [['继续', next]], { pages });
  };
  const narrate = (line) => ['旁白', line];
  const end = (id, shot, name, line) => scene(id, 'ending', shot, name, line);
  const ask = (id, shot, name, line, ...routes) => scene(id, 'choice', shot, name, line, routes);
  const check = (id, name, ...routes) =>
    scene(id, 'condition', 'wire', name, '按已有线索和经历判断下一步', routes);
  chapter('ghost', '死人来电', '在夜渡号进港前查明靠港令的来历。');
  say(
    'midnight',
    'operator',
    '凌晨两点十七分',
    [
      narrate('海棠港，凌晨两点十七分。你刚把引航台的灯调暗，身后的电话响了。'),
      '引航台，听得见吗？',
      ['你', '沈萤？怎么打到这条线上来了？'],
      '夜渡号要靠北堤。靠港令刚送到我手上，章也盖了。',
      narrate('听筒里一阵窸窣。她像是把那张纸翻了个面，又翻回去。'),
      ['你', '谁签的字？'],
      '你爹。',
      ['你', '……你再看一遍。'],
      '我看了三遍。上礼拜下葬的时候，还是我陪你去的。',
    ],
    'signature',
  );
  ask(
    'signature',
    'operator',
    '落款',
    '船上催第三遍了。这封电报，我发不发？',
    ['把原件留好，先别回电', 'ring', trust(1)],
    ['接通报社，叫他们抄一份', 'press', press],
    ['船等不起了，照单发出去', 'send'],
  );
  say(
    'ring',
    'wire',
    '半个茶圈',
    [
      '等会儿，纸角上有个茶圈。',
      ['你', '整圈的？'],
      '只有半个。边上缺了一块。',
      narrate('你低头看了一眼桌上的旧瓷杯。父亲用它喝了二十年浓茶，杯脚正缺着那么一小块。'),
      '别挂。我听见北堤那头有汽车声。',
    ],
    'crew',
  );
  say(
    'press',
    'wire',
    '隔墙有耳',
    [
      narrate('沈萤拔下插头，把你的线也接进了报馆。'),
      ['小何', '等一下，最后两个字是「照发」？'],
      '对。小何，把抄件藏好。',
      ['小何', '那明早船厂大火的官司，还开不开？'],
    ],
    'crew',
  );
  say(
    'send',
    'ferry',
    '北堤亮灯',
    [
      ['船长', '夜渡号收到。正对北堤。'],
      narrate('雾里次第亮起三盏接船灯。车灯也跟着亮了。'),
      '等一下。那些车后头，怎么都装着铁栏杆？',
      '是囚车。全是空的。',
    ],
    'recall',
  );
  ask(
    'recall',
    'call',
    '改口的代价',
    '船长还在等你报工号。报完，他就靠了。',
    ['撤回命令，错算我的', 'crew', trust(1)],
    ['报出工号', 'van'],
  );
  end(
    'van',
    'ferry',
    '准点靠岸',
    '夜渡号准点进港。第二天庭上，法官把七个名字各念了三遍。旁听席上只有你答了一声「到」。',
  );
  ask(
    'crew',
    'ferry',
    '七个空位',
    '北堤停着囚车，冲船上那七个女工来的。她们看见过谁锁的厂门。我弟也在那儿等船。',
    ['把囚车的事告诉你弟弟', 'brother', trust(1)],
    ['别打给他，电话有人听', 'quiet'],
    ['你弟弟是厂里的人，我信不过他', 'doubt', trust(-1)],
  );
  say(
    'brother',
    'call',
    '一声短铃',
    [
      narrate('一声短铃，电话就接通了。'),
      '小满，北堤有囚车。你听清楚了？',
      ['小满', '姐。'],
      '别叫我。快去找船上的人！',
      ['小满', '你那儿要来人了。'],
    ],
    'visitor',
  );
  say(
    'quiet',
    'operator',
    '把手收回去',
    [
      '好。我不拨。',
      narrate('听筒里传来金属划过木头的轻响。响了三次。'),
      ['你', '你在找什么？'],
      '不是我。有人在外头试钥匙。',
    ],
    'visitor',
  );
  say(
    'doubt',
    'operator',
    '铁门里面',
    [
      '我弟弟是厂里的人。',
      narrate('电话那头忽然安静下来。'),
      '起火那晚，他也在铁门里面。',
      '你要是看过他那双手，就说不出这话。',
    ],
    'visitor',
  );

  chapter('door', '玻璃门后', '分清来人要找的是电报，还是签字的人。');
  ask(
    'visitor',
    'visitor',
    '稽查科的客人',
    '陆科长站在门口，叫我把签过字的那张纸交给他。你别挂，替我听着。',
    ['打开录音，别挂电话', 'listen'],
    ['交出原件，让他走', 'surrender', requires('ring')],
    ['先叫他报出电文最后两个字', 'phrase'],
  );
  say(
    'surrender',
    'visitor',
    '一只空手',
    [
      narrate('纸张折了两次。你听见衣料摩擦的声音。'),
      ['陆科长', '辛苦沈小姐了。'],
      '电报给你了。现在能走了吧？',
      ['陆科长', '去，跟车上说一声。引航台那个也带走。'],
    ],
    'black',
  );
  end(
    'black',
    'wire',
    '查无此电',
    '口供录了三遍。每回问到那封电报，书记员都在纸上画一条横线。后来，连横线也没了。',
  );
  say(
    'listen',
    'visitor',
    '错了一声称呼',
    [
      narrate('你按下录音键。磁带转起来，玻璃门也开了。'),
      ['陆科长', '沈小姐，船一靠，令弟就能回家。'],
      '我弟弟？',
      narrate('沈萤把手拢在话筒边，声音压得极低。'),
      '我没跟他说过我弟弟还没回去。',
    ],
    'bargain',
  );
  say(
    'phrase',
    'wire',
    '落款之上',
    [
      ['陆科长', '最后两个字？照发。'],
      '劳您稍等，我得对一下。',
      narrate('她把电报举到台灯前。纸上有一条细细的阴影。'),
      '我透着光看见底下还压着两个字。作废。',
    ],
    'bargain',
  );
  ask(
    'bargain',
    'call',
    '一条交换',
    '他说只要我报出证人里领头的那一个，剩下六个，还有我弟弟，都能走。',
    ['给他一个名字，就说是我', 'own', trust(1)],
    ['让他先把人带到电话旁', 'voice'],
    ['照他的意思，念第一个名字', 'one', trust(-1)],
  );
  say(
    'own',
    'operator',
    '临时证人',
    [
      '领头的人在引航台。你想要名字，听好了。',
      narrate('沈萤一字一顿，报了你的名字。'),
      ['陆科长', '有意思。他爹当年也是这么答的。'],
      narrate('门关上了。走廊里的脚步声渐渐听不见了。'),
    ],
    'ask',
  );
  ask(
    'voice',
    'call',
    '借来的声音',
    '我把录音开了。他喊了声「姐」，后头是旧船厂的下工笛。那东西早烧坏了呀。',
    ['让他把刚才那句话再说一遍', 'echo', trust(1)],
    ['别赌了，答应交换', 'one', trust(-1)],
  );
  say(
    'echo',
    'wire',
    '第二遍',
    [
      ['小满', '姐……咳。'],
      narrate('咳嗽之前，又是那一声茶杯碰上碟子的脆响。分毫不差。'),
      '这两遍……是一盘带子！',
      narrate('一声闷响。陆科长扯断了电话线。'),
    ],
    'ask',
  );
  end('one', 'ferry', '第一排靠窗', '你念了第一个名字。押车的人让她指认第二个。天快亮时，车里恰好坐了七个人。');

  chapter('tide', '白灯与红灯', '在电话被切断前决定引航方向。');
  scene(
    'ask',
    'ai',
    'operator',
    '备用线',
    '我换了条线。还有几句话的工夫，你要问什么？',
    [
      ['你弟弟在哪儿？', 'where', {}, '弟弟,你弟,小沈,弟弟在哪'],
      ['你和我爹瞒了什么？', 'father', {}, '父亲,我爹,我爸,瞒,签名,茶圈'],
      ['还有别的地方可以靠吗？', 'bay', {}, '别的地方,水道,浅滩,别的港口,哪里靠,能靠,航道'],
      ['时间到了，给船打灯', 'horn', {}, '打灯,信号,发信号,引航,时间到了,结束交谈'],
    ],
    {
      mode: 'free',
      facts: '两人正在用备用电话交谈。北堤有人等着扣下证人。',
      goal: '先弄清对方想问什么。只谈已经公开的事，不提前透露证物或结局。',
    },
  );
  say(
    'where',
    'call',
    '一双手',
    [
      '他说去北堤接船。',
      ['你', '他那双手，能帮上忙吗？'],
      '笔是握不住了。',
      '可码头那把大电闸，他一只手就能拉下来。',
    ],
    'more',
  );
  say(
    'father',
    'wire',
    '父亲的杯子',
    [
      '去年验收厂门那天，你爹让我拿了张单子进去。',
      narrate('她拉开抽屉。纸页擦过话筒。'),
      '签完字他才发现，门是从外头锁的。他当场把单子撕了。',
      ['你', '两半都还在吗？'],
      '签了字的半张留在厂里。有半个茶圈的那张，在我这儿。',
    ],
    'more',
  );
  say(
    'bay',
    'ferry',
    '盐仓后面',
    [
      '旧盐仓后面有条水道。小时候咱们在那儿捞过虾。',
      ['你', '潮这么低，夜渡号能进去？'],
      '得有人站进水里，给船量深浅。',
      narrate('你听见她弯下腰，把两只鞋踢到了桌底。'),
    ],
    'more',
  );
  ask(
    'more',
    'operator',
    '杂音渐响',
    '线里开始串音了。还有件事要问？',
    ['再问一件', 'ask'],
    ['决定航向', 'horn'],
  );
  say(
    'horn',
    'ferry',
    '雾中一声长笛',
    [
      narrate('一声长笛划过水面。你推开引航台的窗，雾里隐约浮出一排舷窗。'),
      ['船长', '引航台，我看得见你的灯了。'],
      ['船长', '再往前三十丈，我就掉不了头了。'],
    ],
    'signal',
  );
  ask(
    'signal',
    'ferry',
    '最后一次引航',
    '白灯靠北堤，红灯退回外海。你来定。',
    ['打红灯，让船退回外海', 'sea'],
    ['打白灯，请北堤接船', 'white'],
    ['熄掉引航灯，走盐仓水道', 'sound', requires('bay')],
    ['用公共频道播出假电报', 'air'],
  );
  check('white', '北堤有没有接应', ['先前提醒过弟弟', 'relay', requires('brother')], ['无人接船', 'van']);
  say(
    'relay',
    'ferry',
    '灯灭了一盏',
    [
      narrate('白灯亮起。下一秒，北堤所有的灯一齐灭了。'),
      ['小满', '姐，接到了。七个，一个不少。'],
      '他把电闸拉了，带人从货梯下了船。',
      '现在轮到咱们了。',
    ],
    'proof',
  );
  check('sound', '谁愿意下水', ['彼此信任', 'wade', min(3)], ['孤身一人', 'stranded']);
  say(
    'wade',
    'call',
    '水到腰了',
    [
      '我把话筒搁在岸上。听不见水声了，就把灯往左移一点。',
      narrate('水声越来越远。你把灯往左移了半尺。'),
      ['船长', '停机！放跳板！'],
      '……七个。都上岸了。',
    ],
    'proof',
  );
  end(
    'stranded',
    'ferry',
    '一丈浅滩',
    '你举着熄灭的灯等到退潮。没有人下水。船底陷进泥里，岸上的脚步声却越来越近。',
  );
  ask(
    'sea',
    'ferry',
    '雾外',
    '船长问，明早开庭，谁替这七个人说话？',
    ['我去，先保住她们的命', 'shore'],
    ['接晚报，让记者登船', 'paperBoat', min(1, 'witness')],
  );
  end(
    'shore',
    'dawn',
    '缓期',
    '船平安驶出港口。你出庭那天，律师只问了一句话，「火起的时候，你在门里，还是门外？」',
  );
  say(
    'paperBoat',
    'ferry',
    '记者的小艇',
    [
      narrate('雾里钻出一艘小艇，船头有人拿报纸裹着一叠东西。'),
      ['小何', '抄件我带来了。她们七位都肯签名。'],
      '他说还有件事要问你。',
      ['小何', '靠港令上，你父亲那一笔怎么解释？'],
    ],
    'proof',
  );
  check('air', '有没有第二份记录', ['报社能核对', 'onair', min(1, 'witness')], ['没人能核对', 'silence']);
  end(
    'silence',
    'wire',
    '一段杂音',
    '陆科长说你冒用亡父的签名。报社翻遍了昨夜的抄件，没找到第二份。你的话，被人当成了一段杂音。',
  );
  say(
    'onair',
    'operator',
    '两家同时播报',
    [
      ['小何', '这里是海棠晚报。我们手中也有一份抄件。'],
      narrate('两个频道同时读到了末尾。车上的人收起铁链，匆匆开走了。'),
      '北堤挤满了人。谁也带不走她们了。',
      '可他们都在问，你爹为什么签字？',
    ],
    'proof',
  );

  chapter('morning', '证物袋', '决定把什么交到法庭。');
  ask(
    'proof',
    'operator',
    '天亮之前',
    '七个人都安全了。可明天上庭，他们会拿着那封电报，把锁厂门的罪也扣在你爹身上。',
    ['再看看原件上的茶印', 'match', requires('ring')],
    ['先让七个女工开口', 'testify'],
    ['把播过两遍的那段录音交给记者', 'record', requires('echo')],
    ['我替他认，别再查了', 'burden'],
  );
  check('match', '是否听过撕纸的缘由', ['听过父亲的事', 'join', requires('father')], ['缺少另一半', 'torn']);
  say(
    'join',
    'wire',
    '对上的茶圈',
    [
      narrate('沈萤把半张验收单贴在电报下沿。两道褐色的弧线，恰好拼成一个圆。'),
      '你看这儿。纸边还沾着浆糊。',
      ['你', '有人把他签过字的那半张裁了下来。'],
      '对。你爹签的是验收单，根本没见过这封电报。',
    ],
    'willing',
  );
  check('willing', '沈萤是否愿意作证', ['信任足够', 'stand', min(4)], ['只留下物证', 'torn']);
  ask(
    'stand',
    'call',
    '最后一个签名',
    '验收单是我偷出来的。递上去，我也得坐牢。你还愿意陪我进去吗？',
    ['把我名字写在你上面', 'dawn'],
    ['别签了，把纸匿名送去', 'torn'],
  );
  end(
    'dawn',
    'dawn',
    '第八把椅子',
    '法庭给七个女工摆了七把椅子。沈萤站着说完最后一句。散庭后，你把父亲那把旧藤椅搬到了她家门口。',
  );
  end('torn', 'wire', '无名的证物', '案子重审了。装着残页的信封在证物室躺了许多年。寄件人那一栏始终空着。');
  end(
    'testify',
    'dawn',
    '七人联名',
    '七份证词里，锁门的人都叫陆鸣。你爹的名字从案卷里划掉了。沈萤说，别擦，留着那道划痕。',
  );
  end(
    'record',
    'visitor',
    '重播',
    '记者让陆科长听了两遍那声咳嗽。第三遍还没放，陆科长就伸手去拔一台根本没有通电的机器。',
  );
  end(
    'burden',
    'call',
    '父子同名',
    '你替父亲认下了伪造电报的罪。多年后儿子填家属表，写完你的名字，笔尖停在了职业那一格。',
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
      board: { open: ['ghost'], fit: true, compact: true, storyboard: 1, refsOff: true },
    },
  };
}
if (typeof module !== 'undefined' && module.exports) module.exports = mistHarbor;
