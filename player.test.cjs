'use strict';

// node --test player.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { html } = require('./player.js');
const story = require('./story.json');
const lost = require('./lost-and-found.json');
const atlas = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'frames.png')).toString('base64');
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }); });
after(async () => { await browser?.close(); });

async function open(t, source, options = {}, withStorage = false) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 760 }, offline: true });
  if (withStorage) {
    // Give the offline test page a non-opaque origin for real browser storage.
    const url = 'https://player.invalid/offline/';
    await p.route(url, r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html></html>' }));
    await p.goto(url);
  }
  const errors = [];
  p.on('pageerror', error => errors.push(error.message));
  p.on('console', m => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  p.on('request', r => { if (/^https?:/i.test(r.url())) errors.push(r.url()); });
  t.after(async () => {
    await p.context().close();
    assert.deepEqual(errors, []);
  });
  p.setDefaultTimeout(3800);
  const when = Date.UTC(2026, 1, 1);
  await p.clock.install({ time: new Date(when) });
  await p.clock.pauseAt(new Date(when + 60000));
  await p.setContent(html(source, options));
  const phase = async value => assert.equal(await p.getAttribute('body', 'data-phase'), value);
  const say = async text => {
    await p.fill('#say', text);
    await p.press('#say', 'Enter');
  };
  const step = ms => p.clock.runFor(ms);
  const pick = i => p.locator('#choices button').nth(i).click();
  return { p, phase, say, step, pick };
}

function serial() {
  const data = structuredClone(story);
  data.chapters = [
    { id: 'a', title: '旧时光', goal: 'PRIVATE_GOAL' },
    { id: 'b', title: '此刻', goal: '' },
  ];
  data.variables = [{ id: 'trust', name: '信任', initial: 8 }];
  const branch = (example, to, min, delta, actionId = '') => ({
    id: 'b' + example.charCodeAt(0), example, keywords: example, name: example,
    line: '好。', emotion: '平静', actionId, to,
    ...(min == null ? {} : { gate: { key: 'trust', min } }),
    ...(delta == null ? {} : { effect: { key: 'trust', delta } }),
  });
  data.nodes = [
    { id: 'door', chapterId: 'a', name: '进门', mode: 'guided', goal: 'PRIVATE_DIRECTOR',
      facts: 'PRIVATE_FACTS', pulse: 'trust',
      line: '你要怎么做？', ending: false, pose: '桌前', branches: [
        branch('直达', 'finish', 10),
        branch('陪你', 'talk', 8, 4, 'press_play'),
        branch('转身', 'talk', null, -10),
      ] },
    { id: 'talk', chapterId: 'b', name: '停留', mode: 'free', line: '她看向你。', ending: false,
      pose: '桌前', branches: [
        branch('试听', 'finish', 10),
        branch('后退', 'talk', 1, -1),
        branch('继续', 'talk', null, 1),
        branch('结束', 'finish'),
      ] },
    { id: 'finish', chapterId: 'b', name: '散场', mode: 'fixed', line: '天亮了。', pose: '桌前',
      ending: true, branches: [] },
  ];
  data.modelConfig = { key: 'PRIVATE_CREDENTIAL' };
  return data;
}

test('跨章条件对输入和点选同时生效。完成动作才更新数值，上下限和退回正确，开放场景显示离线提示', async t => {
  const source = serial(), exported = html(source);
  assert.doesNotMatch(exported, /PRIVATE_/);
  const { p, step, say, pick, phase } = await open(t, source);
  const options = () => p.locator('#choices button').allTextContents();
  assert.match(await p.textContent('#chapter-title'), /旧时光/);
  assert.equal(await p.isVisible('#mode'), true);
  assert.match(await p.textContent('#mode'), /本地分支模式/);
  assert.deepEqual(await options(), ['陪你', '转身']);
  await say('直达');
  await step(3800);
  assert.match(await p.textContent('#line'), /没太听明白/);
  await pick(0);
  await step(1600);
  await phase('motion');
  assert.equal(await p.isDisabled('#save'), true);
  assert.match(await p.textContent('#chapter-title'), /旧时光/);
  await p.click('#cancel');
  await step(5000);
  assert.deepEqual(await options(), ['陪你', '转身']);
  await say('直达，同时陪你');
  await step(3500);
  assert.match(await p.textContent('#chapter-title'), /此刻/);
  assert.match(await p.textContent('#reveal'), /此刻/);
  assert.deepEqual(await options(), ['试听', '后退', '继续', '结束']);
  await pick(1);
  await step(1600);
  assert.deepEqual(await options(), ['后退', '继续', '结束']);
  await p.click('#back');
  assert.deepEqual(await options(), ['试听', '后退', '继续', '结束']);
  await p.click('#back');
  assert.deepEqual(await options(), ['陪你', '转身']);
  await pick(1);
  await step(1600);
  assert.deepEqual(await options(), ['继续', '结束']);
  await pick(0);
  await step(1600);
  assert.deepEqual(await options(), ['后退', '继续', '结束']);
  await p.click('#again');
  assert.deepEqual(await options(), ['陪你', '转身']);
});

test('本机存档只含分支序号。独立剧目隔离，恢复时重算条件并支持回退，重玩清除存档', async t => {
  const source = serial();
  const { p, step, say, phase } = await open(t, source, {}, true);
  await say('只有本次输入可见的心事，我陪你。');
  await step(3500);
  await p.click('#save');
  assert.match(await p.textContent('#notice'), /已保存/);
  const records = await p.evaluate(() => Object.entries(localStorage));
  assert.equal(records.length, 1);
  const [[key, value]] = records;
  assert.deepEqual(JSON.parse(value), [1]);
  assert.doesNotMatch(JSON.stringify(records), /心事|陪你|PRIVATE_/);
  const other = structuredClone(source);
  other.nodes[1].line = '不同版本的同名剧目。';
  await p.setContent(html(other));
  assert.equal(await p.isVisible('#resume'), false);
  await p.click('#again');
  assert.equal(await p.evaluate(() => localStorage.length), 1);
  await p.setContent(html(source));
  await p.click('#resume');
  assert.match(await p.textContent('#chapter-title'), /此刻/);
  await say('试听');
  await step(1600);
  await phase('ending');
  await p.click('#back');
  await p.click('#back');
  assert.equal(await p.inputValue('#say'), '');
  assert.deepEqual(await p.locator('#choices button').allTextContents(), ['陪你', '转身']);
  await p.click('#resume');
  await p.click('#again');
  assert.equal(await p.evaluate(() => localStorage.length), 0);
  await p.evaluate(k => localStorage.setItem(k, '[0]'), key);
  await p.setContent(html(source));
  assert.equal(await p.isVisible('#resume'), false, '不得恢复未满足条件的分支');
  await phase('idle');
});

test('旧版存档在统一剧情规则后可继续，饱和后的撤销保持原数值', async t => {
  const source = serial();
  const { p } = await open(t, source, {}, true);
  // 记录自抽取共享规则前的 serial()。两次选择让信任从 8 到 10 再到 9。
  const legacyKey = 'yingchang:player:1:38a2fb9e91f33723';
  await p.evaluate(k => localStorage.setItem(k, '[1,1]'), legacyKey);
  await p.setContent(html(source));
  await p.click('#resume');
  const options = () => p.locator('#choices button').allTextContents();
  assert.deepEqual(await options(), ['后退', '继续', '结束']);
  await p.click('#back');
  assert.deepEqual(await options(), ['试听', '后退', '继续', '结束']);
  await p.click('#back');
  assert.deepEqual(await options(), ['陪你', '转身']);
});

test('单文件只携带必要的当前作品内容，不接受外部网址或脚本', async t => {
  const evil = '</script><img src="https://invalid/" onerror="document.body.remove()"><script>';
  const data = structuredClone(lost);
  data.title = data.setup = data.actor = data.nodes[0].line = data.nodes[0].branches[0].example = evil;
  const exported = html(data);
  for (const text of [data.actorId, '第七秒', '请先应用', 'actionId', 'pose', evil])
    assert.equal(exported.includes(text), false, text);
  assert.throws(() => html(data, { atlas: 'https://invalid/' }));
  assert.throws(() => html(data, { actionClips: { press_play: 'data:video/mp4;base64,A"/><script>' } }));
  for (const src of ['https://invalid/', 'data:image/svg+xml;base64,QQ==', 'data:image/png;base64,AA">']) {
    assert.throws(() => html(data, { stills: { desk: src } }), /JPEG/);
  }
  const { p, pick } = await open(t, data);
  assert.equal(await p.locator('img').count(), 0);
  assert.equal(await p.textContent('h1'), evil);
  await pick(0);
  assert.equal(await p.textContent('#answer'), evil);
});

test('逐场分镜支持 JPEG、PNG 和 WebP。跳转、回退和重玩时，无图场次恢复已有四格图或纯文字', async t => {
  const maker = await browser.newPage({ offline: true });
  const [jpeg, png, webp] = await maker.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 36;
    const ctx = canvas.getContext('2d');
    return ['jpeg', 'png', 'webp'].map((type, i) => {
      ctx.fillStyle = ['#453a31', '#322455', '#532432'][i];
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/' + type);
    });
  });
  await maker.context().close();
  const stills = { call: jpeg, listen: png, post: webp, removed: 'unrelated' };
  assert.equal(html(story, { stills }).includes('unrelated'), false);
  for (const sheet of ['', atlas]) {
    const { p, step, phase, pick } = await open(t, story, { stills, atlas: sheet });
    const check = async src => {
      const img = p.locator('#art img');
      assert.equal(await img.getAttribute('src'), src);
      assert.equal(await img.evaluate(async i => { await i.decode(); return i.naturalWidth; }), 64);
      assert.equal(await p.getAttribute('body', 'class'), 'visual');
    };
    const fallback = async () => {
      assert.equal(await p.locator('#art img').count(), 0);
      assert.equal(await p.getAttribute('body', 'class'), sheet ? 'visual' : 'literary');
      assert.equal(await p.locator('#art').evaluate(el => getComputedStyle(el, ':before').backgroundImage !== 'none'), !!sheet);
    };
    await check(jpeg);
    await pick(0);
    await check(jpeg);
    await step(3900);
    await fallback();
    await pick(0);
    await step(4800);
    await phase('ending');
    await check(png);
    await p.click('#back');
    await fallback();
    await pick(1);
    await step(6700);
    await check(webp);
    await p.click('#restart');
    await check(jpeg);
  }
});
test('离线播放器在连续对白中允许暂停与退回，只在选择节点展示选项',async t=>{
  const p0=require('./arrange').parse('第一场 来客\n林岚：别出声。\n林岚：有人敲门。\n林岚：开门吗？\n选项：打开 → 门外\n选项：等一等 → 走廊\n结局 门外\n没人。\n结局 走廊\n远了。',{beatFlow:true}).project;
  const {p,step,pick,phase}=await open(t,p0,{},true);
  assert.equal(await p.isVisible('#options'),false);
  await step(400);
  await phase('speech');
  await p.click('#cancel');
  await step(5000);
  await phase('idle');
  await p.click('#playLine');
  await step(2500);
  assert.equal(await p.innerText('#line'),'有人敲门。');
  await step(2000);
  assert.equal(await p.innerText('#line'),'开门吗？');
  assert.equal(await p.locator('#choices button').count(),2);
  await pick(1);
  await phase('ending');
  await p.click('#back');
  await p.click('#back');
  await step(5000);
  assert.equal(await p.innerText('#line'),'有人敲门。');
  assert.equal(await p.isVisible('#options'),false);
});

test('有图版。先说完再按播放键，打断保留输入并隔离旧回调，结局可回退重玩', async t => {
  const { p, phase, say, step, pick } = await open(t, story, { atlas });
  const shot = () => p.getAttribute('#frame', 'data-shot');
  const position = () => p.locator('#art').evaluate(el => getComputedStyle(el, ':before').backgroundPosition);
  assert.ok(await p.locator('#art').evaluate(el => getComputedStyle(el, ':before').backgroundImage.length > 100000));
  assert.equal(await position(), '0% 0%');
  await pick(0);
  await phase('speech');
  await step(3500);
  assert.equal(await p.textContent('#chapter'), '别挂电话');
  await say('我不挂，你按播放吧。');
  await phase('speech');
  assert.equal(await shot(), 'face');
  await step(1800);
  await phase('motion');
  assert.equal(await position(), '100% 0%');
  assert.equal(await p.textContent('#chapter'), '别挂电话');
  await p.click('#cancel');
  await step(10000);
  await phase('idle');
  assert.match(await p.inputValue('#say'), /我不挂/);
  assert.equal(await shot(), 'face');
  await p.press('#say', 'Enter');
  await step(3900);
  await phase('ending');
  assert.match(await p.textContent('#line'), /你姐呢/);
  await p.click('#last');
  assert.equal(await p.textContent('#chapter'), '别挂电话');
  await pick(1);
  await step(6600);
  await phase('ending');
  assert.equal(await position(), '0% 100%');
  await p.click('#restart');
  assert.equal(await p.textContent('#chapter'), '空白磁带');
  await pick(2);
  await step(4700);
  assert.equal(await position(), '100% 100%');
});

test('无图版与工作台使用相同的示例、关键词、否定与多意图规则。手机无横向滚动', async t => {
  const { p, phase, say, step } = await open(t, story);
  assert.equal(await p.getAttribute('body', 'class'), 'literary');
  assert.equal(await p.locator('#art').evaluate(el => getComputedStyle(el, ':before').backgroundImage), 'none');
  for (const width of [320, 390, 768, 940, 1440]) {
    await p.setViewportSize({ width, height: 750 });
    assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true);
  }
  for (const s of ['不要播放', '我也怕，为什么又骗我？', '你没骗我', '外面下雨了']) {
    await say(s);
    await step(4000);
    await phase('idle');
    assert.equal(await p.textContent('#chapter'), '空白磁带');
    assert.match(await p.textContent('#line'), /没太听明白/);
  }
  await say('你为什么又停了呢');
  await step(4200);
  assert.equal(await p.textContent('#chapter'), '没说完的话');
  await say('姐，我想和你一起听。');
  await step(6000);
  await phase('ending');
  assert.equal(await p.textContent('#chapter'), '一起听');
  await p.click('#back');
  await phase('idle');
});

test('只有本地中文语音可以朗读。无语音时留在字幕模式，完成信号前不能执行动作', async t => {
  const { p, phase, pick, step } = await open(t, story);
  await p.evaluate(() => {
    window.voices = [{ lang: 'zh-CN', localService: false }];
    window.speechSynthesis.getVoices = () => window.voices;
    window.speechSynthesis.speak = u => { window.spoken = u; };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  });
  await p.click('#voice');
  assert.equal(await p.getAttribute('#voice', 'aria-pressed'), 'false');
  await p.evaluate(() => window.voices.push({ lang: 'zh-CN', localService: true }));
  await p.click('#voice');
  await pick(2);
  await step(5000);
  await phase('speech');
  assert.ok(await p.evaluate(() => window.spoken.voice.localService));
  await p.evaluate(() => window.spoken.onend());
  await phase('motion');
  await step(1650);
  await phase('ending');
});

test('嵌入视频实际播完才写入结果，解码失败或中断均停在原场景', async t => {
  const maker = await browser.newPage({ offline: true });
  const clip = await maker.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(24);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const chunks = [];
    rec.ondataavailable = e => chunks.push(e.data);
    const url = new Promise(resolve => {
      rec.onstop = () => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.readAsDataURL(new Blob(chunks, { type: 'video/webm' }));
      };
    });
    rec.start();
    for (let i = 0; i < 15; i++) {
      ctx.fillStyle = 'rgb(45,' + 12 * i + ',90)';
      ctx.fillRect(0, 0, 160, 90);
      await new Promise(r => setTimeout(r, 48));
    }
    rec.stop();
    return url;
  });
  await maker.context().close();
  for (const valid of [false, true]) {
    const { p, pick, step, phase } = await open(t, story, {
      actionClips: { close_drawer: valid ? clip : 'data:video/webm;base64,AA==' }
    });
    await pick(2);
    await step(2200);
    if (!valid) {
      await p.locator('#notice').filter({ hasText: '无法播放' }).waitFor();
      await phase('idle');
      continue;
    }
    await phase('motion');
    assert.equal(await p.locator('video').evaluate(v => v.muted), true);
    await p.keyboard.press('Escape');
    await step(35000);
    await phase('idle');
    await pick(2);
    await step(2200);
    await p.locator('#outro').waitFor();
    await phase('ending');
    assert.ok(await p.locator('video').evaluate(v => v.muted && v.ended));
    await p.click('#restart');
    assert.equal(await p.locator('video').count(), 0);
  }
});
