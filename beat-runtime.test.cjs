'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { html } = require('./player.js');
const runtime = require('./story-runtime.js');
const chapters = require('./chapter-flow.js');
const checkProject = require('./schema.js');

const clip = fs.readFileSync(path.join(__dirname, 'clip-fixture.webm')).toString('base64');
const videoId = 'vid_' + 'e'.repeat(64);
const videos = { [videoId]: 'data:video/webm;base64,' + clip };
let browser;
before(async () => { browser = await chromium.launch({channel: 'chrome', headless: true}); });
after(async () => { await browser?.close(); });

function edge(id, to, extra) {
  return {id, name:id, example:id, keywords:id, to, direct:true, actionId:'', line:'', emotion:'平静', ...extra};
}
function scene(id, kind, name, chapterId, branches=[], extra) {
  return {id, kind, chapterId, name, line:name+'。', pose:'站立', mode:'fixed',
    branches, ending: !branches.length, ...extra};
}
function script() {
  return {
    version:1, title:'出发那晚', actor:'小雨', actorId:'rain', setup:'回忆那一夜。',
    actions:[{id:'nod',label:'点头',from:'站立',to:'站立',shot:'face',use:'gesture',ms:800}],
    variables:[{id:'trust',name:'信任',initial:2}],
    chapters:[
      {id:'a', title:'登船', goal:'', routes:[
        {id:'fallback',to:'c'},
        {id:'ticket',to:'b',requires:'clue',gate:{key:'trust',min:7}},
      ]},
      {id:'b',title:'抵达',goal:''},
      {id:'c',title:'离岸',goal:''},
    ],
    nodes:[
      scene('door','choice','走哪条路','a',[edge('take','clue'),edge('skip','set')]),
      scene('clue','variable','拾起船票','a',[edge('found','set')],{setVariable:{key:'trust',value:6}}),
      scene('set','variable','检票','a',[],{setVariable:{key:'trust',delta:1}}),
      scene('land','ending','靠岸','b',[],{pose:'就座'}),
      scene('sea','ending','错过','c'),
    ],
  };
}
function one(beat) {
  const p = script();
  p.chapters = [{id:'a',title:'登船',goal:''}];
  p.nodes = [beat];
  return p;
}
async function page(t) {
  const p = await browser.newPage({offline:true,viewport:{width:1440,height:960}});
  p.setDefaultTimeout(5200);
  const errors=[];
  p.on('pageerror',e => errors.push(e.message));
  p.on('request',r => {if(/^https?:/i.test(r.url())) errors.push(r.url())});
  p.on('console',m => {if(/Content Security Policy/i.test(m.text()))errors.push(m.text())});
  t.after(async () => {await p.context().close(); assert.deepEqual(errors,[])});
  return p;
}
async function studio(t, source, bridge = false) {
  const p = await page(t);
  if(bridge)await p.addInitScript(()=>{
    window.trace = {lines:[],calls:[]};
    window.sevenBridge={
      mount(){},
      async speak({line}){trace.lines.push(line)},
      async act(){},
      async perform(data){
        trace.calls.push(data);
        return {line:'不急，我陪你。',emotion:'平静',reason:'安慰',branchId:null,delta:0,
          ...(data.gestures?{gestureId:null}:{})};
      }
    };
  });
  const file = process.env.YING_FILE || path.join(__dirname,'yingchang.html');
  await p.goto(pathToFileURL(path.resolve(file)).href);
  await p.locator('#node0').waitFor();
  if(source.nodes[0].kind==='video'){
    Object.assign(source.nodes[0],await p.evaluate(async bytes=>{
      const blob = new File([Uint8Array.from(atob(bytes), x=>x.charCodeAt(0))],'片段.webm',{type:'video/webm'});
      return VideoLibrary.save(blob);
    },clip));
  }
  assert.deepEqual(checkProject(source),[]);
  const cmd = id => p.locator('[data-cmd="'+id+'"]:visible').first().click();
  await cmd('library');
  await p.setInputFiles('#upload',{name:'chapter.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(source))});
  await p.locator('#dialog').waitFor({state:'hidden'});
  if(bridge){
    await cmd('liveConfig');
    await p.click('#editForm button[type=submit]');
    await p.locator('#dialog').waitFor({state:'hidden'});
  }
  if(source.nodes[0].kind==='video')await p.evaluate(()=>{
    window.rate=0.25;
    document.addEventListener('play',e=>{
      if(e.target.matches('.stage > video'))e.target.playbackRate=window.rate;
    },true);
  });
  await cmd('stage');
  return {p,cmd};
}

test('章出口按到访和变量判定，跨章切镜不污染作者项目', () => {
  const source = script(), copy = structuredClone(source);
  assert.deepEqual(checkProject(source),[]);
  const p = runtime.prepare(source,chapters);
  const control = runtime.transport();
  const run = (state, seen) => {
    const router=p.nodes[5];
    const selected=control.select(router.branches,b=>runtime.allowed(b,state,seen));
    return runtime.plan(p,5,state,router.branches[selected].id,null,null,seen).dest;
  };
  assert.equal(run({trust:7},new Set(['clue'])),3);
  assert.equal(run({trust:6},new Set(['clue'])),4);
  assert.equal(run({trust:7},new Set()),4);
  assert.deepEqual(source,copy);
});

test('离线版条件优先于默认去向，撤销跳过连续变量与章路由并恢复到访',async t=>{
  const p=await page(t), source=script();
  await p.setContent(html(source));
  assert.equal(await p.isVisible('#input'),false);
  await p.locator('#choices button').first().click();
  await p.locator('#outro').waitFor();
  assert.equal(await p.innerText('#chapter'),'靠岸');
  await p.click('#back');
  assert.equal(await p.innerText('#chapter'),'走哪条路');
  await p.locator('#choices button').last().click();
  assert.equal(await p.innerText('#chapter'),'错过');
});

test('离线版自动循环暂停，AI 对话保留本地输入与退出',async t=>{
  const p=await page(t);
  const loop=one(scene('loop','condition','循环','a',[edge('stop','end'),edge('repeat','loop',{gate:{key:'trust',min:2}})]));
  loop.nodes.push(scene('end','ending','结束','a'));
  await p.setContent(html(loop));
  assert.match(await p.innerText('#notice'),/循环/);
  const chat=one(scene('talk','ai','想说什么','a',[],{mode:'free'}));
  await p.setContent(html(chat));
  assert.ok(await p.isVisible('#say'));
  await p.fill('#say','结束交谈');
  await p.press('#say','Enter');
  await p.locator('#outro').waitFor();
});

test('离线版视频等待 ended，暂停保留原场景，不接受外链素材',async t=>{
  const source=one(scene('clip','video','回忆','a',[],{videoId}));
  assert.throws(()=>html(source,{videos:{[videoId]:'https://invalid.test/movie'}}),/视频/);
  const p=await page(t);
  await p.setContent(html(source,{videos}));
  await p.evaluate(()=>document.addEventListener('play',e=>{
    if(e.target.tagName==='VIDEO')e.target.playbackRate=window.resumeVideo?3:0.25;
  },true));
  await p.locator('#art video').waitFor();
  assert.ok(await p.locator('video').evaluate(v=>v.muted && !v.controls && v.volume===0));
  await p.click('#cancel');
  assert.equal(await p.isVisible('#outro'),false);
  assert.equal(await p.locator('video').count(),0);
  await p.evaluate(()=>{window.resumeVideo=true});
  await p.click('#playLine');
  await p.locator('#outro').waitFor();
  assert.equal(await p.locator('video').count(),0);
});

test('视频解码失败留在原节点，允许重试',async t=>{
  const source=one(scene('clip','video','回忆','a',[],{videoId}));
  const p=await page(t);
  await p.setContent(html(source,{videos:{[videoId]:'data:video/webm;base64,AA=='}}));
  await p.locator('#notice').filter({hasText:'无法播放'}).waitFor();
  assert.equal(await p.isVisible('#outro'),false);
  assert.equal(await p.locator('video').count(),0);
  assert.equal(await p.innerText('#playLine'),'继续播放');
});

test('试演 AI 对话能自由输入，模型留场后可选择结束交谈',async t=>{
  const {p}=await studio(t,one(scene('talk','ai','能聊聊吗','a',[],{mode:'free'})),true);
  await p.fill('#say','我还不想离开');
  await p.press('#say','Enter');
  await p.waitForFunction(()=>window.trace.lines.length===1);
  const {lines,calls}=await p.evaluate(()=>window.trace);
  assert.deepEqual(lines,['不急，我陪你。']);
  assert.equal(calls[0].input,'我还不想离开');
  assert.equal(calls[0].mode,'free');
  await p.locator('#console .suggest button').filter({hasText:'结束交谈'}).click();
  await p.locator('#console .ending').waitFor();
});

test('试演跨章应用变量，撤销到选择后再次走默认出口',async t=>{
  const {p,cmd}=await studio(t,script());
  await p.locator('#console .suggest button').first().click();
  await p.locator('#console .ending h2').filter({hasText:'靠岸'}).waitFor();
  const trust=()=>p.getAttribute('.worldMonitor progress','value');
  assert.equal(await trust(),'7');
  await cmd('undo');
  assert.equal(await trust(),'2');
  await p.locator('#console .suggest button').last().click();
  await p.locator('#console .ending h2').filter({hasText:'错过'}).waitFor();
  assert.equal(await trust(),'3');
});

test('试演视频暂停续播，重来后能将本机素材打包为离线页面',async t=>{
  const {p,cmd}=await studio(t,one(scene('start','video','回忆','a',[],{videoId})));
  await p.waitForFunction(()=>document.querySelector('.stage > video')?.currentTime>0.10);
  await cmd('cancel');
  assert.equal(await p.isVisible('#console .ending'),false);
  assert.equal(await p.locator('.stage > video').count(),0);
  await p.evaluate(()=>{window.rate=2});
  await cmd('toggleDialogue');
  await p.locator('#console .ending').waitFor();
  await cmd('reset');
  await p.locator('.stage > video').waitFor();
  await p.locator('#console .ending').waitFor();
  await cmd('output');
  const [download]=await Promise.all([p.waitForEvent('download'),cmd('player')]);
  const output=fs.readFileSync(await download.path(),'utf8');
  assert.ok(output.includes(videos[videoId]));
  assert.ok(!output.includes('片段.webm'));
  const portable=await page(t);
  await portable.setContent(output);
  await portable.locator('#outro').waitFor();
});
