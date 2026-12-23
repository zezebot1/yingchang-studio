'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {deflateRawSync, crc32} = require('node:zlib');
const {parse,readFile} = require('./arrange.js');
const checkProject = require('./schema.js');
const actions = require('./story.json').actions;
const screenplay = '《末班电车》\n角色：站长\n场次 1 候车厅\n站长：最后一班车快到了。你想怎么走？\n选择：等车 → 上车\n站长：站在黄线后面，我陪你等。\n选择：回家 → 折返\n站长：好，那我把伞借给你。\n结局 上车\n车门缓缓打开，你踏上了末班车。\n结局 折返\n你撑开伞，沿着来时的路回家。';
const linear = '# 夏天的信\n\n## 第一场 门外\n门上贴着福字。\n外婆：是你吗？\n我：是我。\n外婆（轻声）：先把伞放下来。\n玩家：信还在吗？\n外婆：你看。\n动作：合上抽屉\n\n## 结局 团圆\n炉子上响起水开的声音。';
function run(text,options) {
  const r=parse(text,options);
  assert.deepEqual(checkProject(r.project),[]);
  assert.equal(Object.keys(r.sources).length,r.project.nodes.length);
  for (const n of r.project.nodes) assert.ok(r.sources[n.id].trim());
  return r;
}
test('原稿一。两条选择分别进入命名结局，导入不虚构其他出口',()=>{
  const {project:p,warnings,sources}=run(screenplay);
  assert.deepEqual(warnings,[]);
  assert.equal(p.title,'末班电车');
  assert.equal(p.actor,'站长');
  assert.equal(p.nodes.length,3);
  const [a,b,c]=p.nodes;
  assert.equal(a.line,'最后一班车快到了。你想怎么走？');
  assert.deepEqual(a.branches.map(i=>i.example),['等车','回家']);
  assert.deepEqual(a.branches.map(i=>i.to),[b.id,c.id]);
  assert.equal(a.branches[1].line,'好，那我把伞借给你。');
  assert.equal(sources[b.id],'结局 上车\n车门缓缓打开，你踏上了末班车。');
  assert.ok(!sources[b.id].includes('折返'));
  assert.ok(b.ending && c.ending);
});
test('原稿二。线性对白顺序、情绪和动作严格匹配现有库，演员覆盖不改变说话人',()=>{
  const opts={actions,actor:'演员甲',actorId:'voice_76',title:'夏末'};
  const before=JSON.stringify(opts);
  const {project:p,warnings,sources}=run(linear.replaceAll('\n','\r\n'),opts);
  assert.equal(JSON.stringify(opts),before);
  assert.equal(p.title,'夏末');
  assert.equal(p.actor,'演员甲');
  assert.equal(p.actorId,'voice_76');
  assert.equal(p.setup,'门上贴着福字。');
  assert.deepEqual(p.nodes.map(n=>n.branches.length),[1,1,0]);
  assert.equal(p.nodes[0].branches[0].example,'是我。');
  assert.equal(p.nodes[0].branches[0].emotion,'轻声');
  assert.equal(p.nodes[1].branches[0].actionId,'close_drawer');
  assert.match(sources[p.nodes[1].id],/合上抽屉/);
  assert.match(warnings.join(''),/线性/);
  const none=run(linear);
  assert.equal(none.project.nodes[1].branches[0].actionId,'');
  assert.match(none.warnings.join(''),/合上抽屉/);
});
test('中文散文保留引语和称谓，纯景物描写不转成对白',()=>{
  const p=run('她抬头望着我。小禾说：“好久不见。”我问：“还好吗？”小禾答：“挺好的。”').project;
  assert.equal(p.actor,'小禾');
  assert.equal(p.nodes[0].line,'好久不见。');
  assert.equal(p.nodes[0].branches[0].example,'还好吗？');
  assert.equal(p.nodes[0].branches[0].line,'挺好的。');
  const r=run('夜深了。\n多年前的一封信，夹在书里。');
  assert.match(r.warnings.join(''),/未识别到角色对白/);
  assert.ok(r.project.nodes.every(n=>n.branches.every(b=>b.line==='……')));
});
test('Fountain 标题、场景、角色和括号提示',()=>{
  const {project:p}=run('Title: Rain\nAuthor: L\n\nINT. STATION - DAY\n\nLIN\nGood morning.\n\nPLAYER\nHi, is it raining?\n\nLIN\n(quietly)\nA little.');
  assert.equal(p.title,'Rain');
  assert.equal(p.actor,'LIN');
  assert.equal(p.nodes[0].branches[0].example,'Hi, is it raining?');
  assert.equal(p.nodes[0].branches[0].line,'A little.');
  assert.equal(p.nodes[0].branches[0].emotion,'quietly');
});
test('选项列表、方括号、独立跳转、别名、显式关键词、闭环出口',()=>{
  const content='【场景1】入口\n小禾：要继续吗？\n选项：\n- A. 回去 → 1\n关键词：重来，回去\n小禾：没问题。\n- B. 走吧\n小禾：好。【动作：press_play】\n跳转：结局A\n【结局A】回家\n故事结束。';
  const r=run(content,{actions});
  const [start,last]=r.project.nodes;
  assert.equal(start.branches[0].to,start.id);
  assert.equal(start.branches[0].keywords,'重来，回去');
  assert.equal(start.branches[1].to,last.id);
  assert.equal(start.branches[1].line,'好。');
  assert.equal(start.branches[1].actionId,'press_play');
  assert.ok(last.ending);
});
test('以目标场首句补足没有就地答复的选择，不重复播出',()=>{
  const p=run('# 借伞\n## 大堂\n小禾：走吗？\n- [借伞](#下一场)\n[[留下|天晴]]\n## 下一场\n小禾：伞借给你。\n结局 天晴\n云散了。').project;
  assert.equal(p.nodes[0].branches[0].line,'伞借给你。');
  assert.equal(p.nodes[0].branches[1].line,'……');
  assert.equal(p.nodes.flatMap(n=>n.branches).filter(b=>b.line==='伞借给你。').length,1);
});
test('跨姿态动作沿相邻无动作回合传递',()=>{
  const p=run(linear,{actions:[{id:'up',from:'坐',to:'站',label:'合上抽屉',shot:'face',ms:600}]}).project;
  assert.deepEqual(p.nodes.map(n=>n.pose),['坐','坐','站']);
});
test('拒绝错名、重复选项、不可达、无出口、空稿和过长输入',()=>{
  assert.throws(()=>parse(screenplay.replace('→ 上车','→ 迷路')),/找不到目标/);
  assert.throws(()=>parse(screenplay.replace('选择：回家','选择：等车')),/选项重复/);
  assert.throws(()=>parse(screenplay+'\n结局 无路'),/无法到达/);
  assert.throws(()=>parse('场景 循环\n小陈：回来。\n选择：重来 → 循环\n小陈：好的。'),/没有通往结局/);
  assert.throws(()=>parse(' '),/为空/);
  assert.throws(()=>parse('标题：没有正文'),/正文/);
  assert.throws(()=>parse('姐：'+'我'.repeat(1501)),/1500/);
  assert.throws(()=>parse('你'.repeat(200001)),/20 万/);
  assert.throws(()=>parse(linear,{actorId:'中文编号'}),/演员编号/);
  assert.throws(()=>parse(linear,{actions:[...actions,actions[0]]}),/重复/);
});
const fdx='<?xml version="1.0"?><FinalDraft><Content>'+
  '<Paragraph Type="Scene Heading"><Text>客厅</Text></Paragraph>'+
  '<Paragraph Type="Character"><Text>小白</Text></Paragraph>'+
  '<Paragraph Type="Dialogue"><Text>你</Text><Text>好吗？</Text></Paragraph>'+
  '<Paragraph Type="Character"><Text>玩家</Text></Paragraph>'+
  '<Paragraph Type="Dialogue"><Text>好。</Text></Paragraph>'+
  '<Paragraph Type="Character"><Text>小白</Text></Paragraph>'+
  '<Paragraph Type="Parenthetical"><Text>（轻声）</Text></Paragraph>'+
  '<Paragraph Type="Dialogue"><Text>我也是&#x3002;</Text></Paragraph>'+
  '</Content><TitlePage><Content><Paragraph><Text>不要导入</Text></Paragraph></Content></TitlePage></FinalDraft>';
test('本机 TXT、Markdown、Fountain、FDX 及 XML 保护',async ()=>{
  const file=(name,s)=>new File([s],name);
  assert.equal(await readFile(file('a.TXT','\uFEFF'+linear)),linear);
  assert.equal(await readFile(file('a.md',Buffer.from('\uFEFF'+linear,'utf16le'))),linear);
  assert.equal(await readFile(file('a.fountain',linear)),linear);
  const s=await readFile(file('a.FDX',fdx));
  assert.doesNotMatch(s,/不要导入/);
  assert.deepEqual(run(s),run(fdx));
  assert.equal(run(s).project.nodes[0].branches[0].emotion,'轻声');
  assert.equal(run(s).project.nodes[0].branches[0].line,'我也是。');
  await assert.rejects(readFile(file('a.fdx','<!DOCTYPE FinalDraft [<!ENTITY x "foo">]>'+fdx)),/实体/);
  await assert.rejects(readFile(file('a.fdx',fdx.slice(0,-3))),/FDX/);
  await assert.rejects(readFile(file('a.pdf',linear)),/DOCX/);
  await assert.rejects(readFile({name:'a.docx',size:21*1024*1024}),/20 MB/);
});
// 无第三方依赖。测试文件在内存中构造，模拟标准 ZIP 的 store 与 raw deflate。
function docx(xml,{packed=true,id='word/document.xml',length,badCrc=false}={}) {
  const name=Buffer.from(id), body=Buffer.from(xml), data=packed?deflateRawSync(body):body;
  const local=Buffer.alloc(30), central=Buffer.alloc(46), end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20,4);
  local.writeUInt16LE(packed?8:0,8);
  local.writeUInt32LE(badCrc?0:crc32(body),14);
  local.writeUInt32LE(data.length,18);
  local.writeUInt32LE(length??body.length,22);
  local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50);
  local.copy(central,6,4);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+name.length,12);
  end.writeUInt32LE(local.length+name.length+data.length,16);
  return new File([local,name,data,central,name,end],'稿件.docx');
}
const xml='<w:document xmlns:w="urn:demo"><w:body><w:p><w:r><w:t>小禾：</w:t><w:t>Tom &amp; Jerry</w:t></w:r></w:p><w:p><w:r><w:t>玩家：是吗？</w:t><w:br/><w:t>小禾：是的。</w:t></w:r><w:del><w:r><w:t>已删除</w:t></w:r></w:del></w:p></w:body></w:document>';
test('DOCX 解压、拼接跨样式文字、软换行，忽略已删除的正文',async()=>{
  for (const packed of [false,true]) {
    const str=await readFile(docx(xml,{packed}));
    assert.equal(str,'小禾：Tom & Jerry\n玩家：是吗？\n小禾：是的。');
    assert.equal(run(str).project.nodes[0].branches[0].line,'是的。');
  }
});
test('DOCX 防截断、缺正文、伪造长度和校验失败',async()=>{
  await assert.rejects(readFile(new File(['abcd'],'a.docx')),/DOCX/);
  for (const opts of [{badCrc:true},{id:'bad.xml'},{length:1},{length:9*1024*1024}]) {
    await assert.rejects(readFile(docx(xml,opts)),/DOCX|8 MB/);
  }
});

test('章节映射到首场原文，选项可跨章落到同名场次并保留章目标',()=>{
 const text=['《小院》','## 第一章 风起','本章目标：找到小禾','第一场 庭院','小禾：你来了！','选择：回去 → 第二章·庭院','小禾：再见。','选择：等等 → 留下','小禾：等一会儿。','【第二章】风停','第一场 庭院','小禾：慢走。','结局 留下','再会。'].join('\n');
 const {project:p,sources}=run(text);
 assert.deepEqual(p.chapters,[{id:'chapter_1',title:'风起',goal:'找到小禾'},{id:'chapter_2',title:'风停',goal:''}]);
 assert.deepEqual(p.nodes.map(n=>n.chapterId),['chapter_1','chapter_2','chapter_2']);
 assert.deepEqual(p.nodes[0].branches.map(b=>b.to),p.nodes.slice(1).map(n=>n.id));
 assert.match(sources[p.nodes[0].id],/^## 第一章 风起\n本章目标/);
 assert.match(sources[p.nodes[1].id],/^【第二章】风停/);
 for(const raw of Object.values(sources)) assert.ok(text.includes(raw));
 const jump=run(text.replace('第二章·庭院','第二章')).project;
 assert.equal(jump.nodes[0].branches[0].to,jump.nodes[1].id);
});
test('无章旧稿保持原样，首章之前保留序章，隐式终场留在最后一章',()=>{
 const old=run(screenplay).project;
 assert.equal('chapters' in old,false);
 assert.ok(old.nodes.every(n=>!('chapterId' in n)));
 const {project:p}=run('甲：你好。\n# 第一章 接客\n甲：今天多云。\nChapter 2 天晴\n甲：明天还来吗？');
 assert.deepEqual(p.chapters.map(c=>c.title),['序章','接客','天晴']);
 assert.deepEqual(p.nodes.map(n=>n.chapterId),['chapter_0','chapter_1','chapter_2','chapter_2']);
 assert.ok(p.nodes.at(-1).ending);
});
test('空章不产生伪场景，拒绝超限章节和空正文',()=>{
 const {project:p}=run('第一章 风\n第二章 月\n结局 消失\n树叶落下。');
 assert.equal(p.chapters.length,2);
 assert.equal(p.nodes.length,1);
 assert.equal(p.nodes[0].chapterId,'chapter_2');
 assert.throws(()=>parse('第一章 风\n第二章 月'),/正文/);
 assert.throws(()=>parse('第一章 '+'清'.repeat(301)+'\n山间。'),/300/);
 assert.throws(()=>parse('第一章 风\n本章目标：'+'云'.repeat(1501)+'\n山间。'),/1500/);
 assert.throws(()=>parse(Array.from({length:101},(_,i)=>'第'+(i+1)+'章 段落').join('\n')+'\n山间。'),/100 个/);
});

const routes = [
  '《离站前》', '第一章 风', '第一场 门厅', '小北：你想去哪？',
  '选择：找录音 → 书房', '选择：找信 → 客厅',
  '第二场 书房', '支线：录音线', '小北：找到了。', '跳转：第二章',
  '第三场 客厅', '支线：信件线', '小北：只有一封信。',
  '第二章 雨', '第一场 站台',
  '选择：放录音 → 回家', '到访：第一章·书房', '小北：一起听吧。',
  '选择：赶车 → 回家', '小北：好。', '结局 回家', '天晴了。',
].join('\n');
test('支线各有独立场景，跨章到访条件保留第一回合入口和原文', () => {
  const { project, sources } = run(routes);
  const [start, tape, letter, station, end] = project.nodes;
  assert.deepEqual(project.nodes.map(n => n.route), [undefined, '录音线', '信件线', undefined, undefined]);
  assert.deepEqual(start.branches.map(b => b.to), [tape.id, letter.id]);
  assert.equal(station.branches[0].requires, tape.id);
  assert.equal('requires' in station.branches[1], false);
  assert.equal(station.branches[0].to, end.id);
  assert.equal(station.branches[0].line, '一起听吧。');
  assert.match(sources[tape.id], /支线：录音线/);
  assert.match(sources[station.id], /到访：第一章·书房/);
  const extra = run(routes.replace('找到了。', '找到了。\n小北：快听。')).project.nodes;
  assert.equal(extra[2].route, '录音线');
  assert.equal(extra.at(-2).branches[0].requires, extra[1].id);
  // 即使没有写支线名，被到访引用的节点也不得折叠进前一场的选择。
  const bare = run(routes.replace('支线：录音线\n','').replace('第一章·书房','书房')).project.nodes;
  assert.equal(bare[1].name, '书房');
  assert.equal(bare.at(-2).branches[0].requires, bare[1].id);
});
test('重名到访必须写明章节，拒绝不存在、当前场、指定结局或所有分支都被锁定', () => {
  const duplicate = routes.replace('第一场 站台', '第一场 书房');
  const story = run(duplicate).project;
  assert.equal(story.nodes.at(-2).branches[0].requires, story.nodes[1].id);
  assert.throws(() => parse(duplicate.replace('第一章·书房', '书房')), /重名/);
  for (const [ref, issue] of [['不存在', /找不到/], ['站台', /当前场景/], ['回家', /结局/], ['', /缺少场景/]])
    assert.throws(() => parse(routes.replace('第一章·书房', ref)), issue);
  assert.throws(() => parse(routes.replace('小北：好。', '到访：客厅')), /无条件分支/);
  assert.throws(() => parse(routes.replace('小北：一起听吧。', '到访：客厅')), /到访条件重复/);
  assert.throws(() => parse(routes.replace('支线：录音线', '到访：客厅')), /选择下方/);
  assert.throws(() => parse(routes.replace('支线：录音线', '支线：' + '风'.repeat(61))), /60/);
  assert.throws(() => parse(routes.replace('支线：录音线', '支线：')), /支线名称/);
  assert.throws(() => parse(routes.replace('支线：录音线', '支线：一\n支线：二')), /支线重复/);
  assert.throws(() => parse(routes.replace('小北：好。', '支线：一')), /选项之前/);
});
