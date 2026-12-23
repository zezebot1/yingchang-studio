'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');
let browser;
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
});
after(async () => browser?.close());
const text =
  '写一个叫《雨夜来电》的互动故事，只要一章三场。雨夜，林岚接到陌生来电，玩家可以选接听或挂断。接听后她轻轻点头，听见未来的自己说别出门。挂断后她缓缓摇头，门外响起了同样的铃声。两条路分别结束。';
async function open(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-creator-'));
  const server = createServer({
    dataDir: dir,
    env: {},
    htmlPath: process.env.YING_FILE || path.join(__dirname, 'yingchang.html'),
  });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
  t.after(async () => {
    await context.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { force: true, recursive: true, maxRetries: 3 });
    assert.deepEqual(errors, []);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  await context.route('**/*', (route) => {
    const req = route.request();
    if (req.url().startsWith(url + '/') && req.method() === 'GET') return route.continue();
    errors.push(req.method() + ' ' + req.url().slice(0, 50));
    return route.abort();
  });
  await context.addInitScript(() => {
    window.movements = [];
    window.sevenBridge = {
      mount() {},
      async speak() {},
      async act({ action }) {
        window.movements.push(action.id);
      },
    };
  });
  const p = await context.newPage();
  context.setDefaultTimeout(11000);
  await p.goto(url + '/?view=board');
  await p.waitForSelector('.roleTab[aria-pressed=true]');
  assert.equal(await p.locator('.motionRoom,[data-player-move]').count(), 0);
  await p.click('[data-wf=scriptSpace]');
  await p.waitForSelector('[data-wf=manual]');
  assert.equal(await p.locator('[data-seed]').count(), 0);
  return p;
}
async function audience(p) {
  await p.click('[data-cmd=output]');
  await p.waitForSelector('[data-cmd=audiencePreview]');
  const [player] = await Promise.all([p.waitForEvent('popup'), p.click('[data-cmd=audiencePreview]')]);
  await player.waitForSelector('#console');
  assert.equal(
    await player
      .locator('#rail button,#top button,#monitor button,[data-wf],.headtools [data-cmd=focus]')
      .count(),
    0,
  );
  await player.keyboard.press('Escape');
  assert.equal(await player.locator('.audience').count(), 1);
  return player;
}
const draft = async (p) =>
  p.evaluate(async () => (await Vault.load(localStorage.getItem('yc-studio-last-2'))).project);
const input = async (p, value) => {
  await p.fill('#say', value);
  await p.press('#say', 'Enter');
};
test('角色和剧本并列，角色名称同步。自选动作只影响本轮，重来恢复剧本默认值', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=roleSpace]');
  await p.fill('[data-name]', '黎晓');
  await p.click('[data-wf=useCast]');
  await p.click('[data-wf=rain]');
  await p.click('[data-wf=startStory]');
  await p.click('[data-us=opening]');
  const before = await draft(p);
  assert.equal(before.actor, '黎晓');
  assert.match(await p.locator('[data-scene-role] option:checked').innerText(), /黎晓/);
  const win = await audience(p);
  await win.selectOption('#roundMotion', 'wave_soft');
  await win.click('[data-cmd=try][data-index="0"]');
  await win.waitForSelector('.ending');
  assert.equal(await win.evaluate(() => historyList.at(-1).actionSource), 'player');
  await win.click('[data-cmd=reset]');
  assert.equal(await win.inputValue('#roundMotion'), '');
  await win.click('[data-cmd=try][data-index="0"]');
  await win.waitForSelector('.ending');
  assert.deepEqual(await win.evaluate(() => window.movements), ['wave_soft', 'nod_soft']);
  assert.deepEqual(await draft(p), before);
});
test('拖动场景只改变坐标。拖线即连接，重复连接无副作用，单击加号可创建新场景', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=rain]');
  await p.click('[data-wf=startStory]');
  const before = await draft(p);
  const a = p.locator('.uscene[data-us=opening]');
  const b = p.locator('.uscene[data-us=endA]');
  const port = p.locator('[data-connect=opening]');
  const from = await a.boundingBox();
  await p.mouse.move(from.x + 60, from.y + 60);
  await p.mouse.down();
  await p.mouse.move(from.x + 13, from.y + 85, { steps: 5 });
  await p.mouse.up();
  await p.waitForSelector('[data-unify=arrange]');
  await p.waitForFunction(
    async () => !!(await Vault.load(localStorage.getItem('yc-studio-last-2'))).flow.board.places?.length,
  );
  await p.reload();
  await p.waitForSelector('[data-unify=arrange]');
  assert.ok((await a.boundingBox()).x < from.x - 20);
  assert.deepEqual(await draft(p), before);
  await p.click('[data-unify=arrange]');
  await port.dragTo(b);
  assert.equal(await p.isVisible('#editForm'), false);
  assert.deepEqual(await draft(p), before);
  await p.locator('[data-connect=endA]').dragTo(p.locator('[data-us=endB]'));
  await p.waitForSelector('.beatTalk [data-us=endA]');
  assert.equal(await p.isVisible('#editForm'), false);
  await p.waitForFunction(() => byId('endA').branches[0].to === 'endB');
  await p.click('.wundo');
  assert.deepEqual(await draft(p), before);
  await port.click();
  await p.waitForSelector('#editForm [name=nextLine]');
  assert.equal(await p.isVisible('#editForm [name=nextName]'), false);
  assert.equal(await p.inputValue('#editForm [name=from]'), 'opening');
});
test('新手原话得到两条正确路线。玩家绕路、回归、分别看完两个结局，作者原稿不变', async (t) => {
  const p = await open(t);
  await p.fill('.wcompose textarea', text);
  await p.click('[data-wf=send]');
  assert.match(await p.locator('.pitch').first().innerText(), /别出门/);
  assert.match(await p.locator('.pitch').last().innerText(), /门外/);
  await p.click('[data-wf=apply]');
  await p.click('[data-us=opening]');
  assert.equal(await p.inputValue('[data-player]'), '接听');
  assert.equal(await p.inputValue('[data-ucaction]'), 'nod_soft');
  await p.selectOption('[data-ucbranch]', '1');
  assert.equal(await p.inputValue('[data-player]'), '挂断');
  assert.equal(await p.inputValue('[data-ucaction]'), 'shake_soft');
  const win = await audience(p);
  const before = await draft(p);
  assert.equal(before.nodes.length, 3);
  assert.equal(before.chapters.length, 1);
  assert.deepEqual(await win.locator('[data-cmd=try]').allTextContents(), ['接听', '挂断']);
  await input(win, '先别接听，先查号码');
  await win.waitForSelector('#detourStatus[data-turn="1"]');
  await win.click('[data-cmd=sideChoice]');
  await win.waitForSelector('#detourStatus[data-turn="2"]');
  assert.equal(await win.evaluate(() => world.trust), 4);
  await win.click('[data-cmd=returnStory]');
  await win.waitForSelector('#detourStatus', { state: 'detached' });
  await win.click('[data-cmd=try][data-index="0"]');
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /别出门/);
  await win.click('[data-cmd=reset]');
  await win.click('[data-cmd=try][data-index="1"]');
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /门外/);
  assert.deepEqual(await win.evaluate(() => window.movements), ['nod_soft', 'shake_soft']);
  assert.deepEqual(await draft(p), before);
});
test('手机开场草稿刷新、场景修改、关闭即兴，玩家看到新的按钮和字幕', async (t) => {
  const p = await open(t);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.click('[data-wf=manual]');
  await p.check('[data-seed=split]');
  await p.fill('[data-seed=title]', '夜航');
  await p.fill('[data-seed=opening]', '能看清岸上的灯吗？');
  await p.fill('[data-seed=left]', '看得见');
  await p.fill('[data-seed=right]', '看不见');
  await p.waitForFunction(
    async () => (await Vault.load(localStorage.getItem('yc-studio-last-2')))?.flow?.seed?.right === '看不见',
  );
  await p.reload();
  await p.click('[data-wf=manual]');
  assert.equal(await p.inputValue('[data-seed=left]'), '看得见');
  await p.click('[data-wf=startStory]');
  const card = p.locator('[data-us=opening]');
  assert.ok((await card.boundingBox()).width > 300);
  await p.locator('.readend summary').first().click();
  assert.ok(await p.locator('.readend p').first().isVisible());
  await p.click('.switchgraph');
  await p.click('.switchgraph');
  await card.click();
  await p.fill('[data-player]', '有一盏灯');
  await p.fill('[data-finish]', '她驶向灯塔。');
  await p.selectOption('[data-freedom]', 'fixed');
  await p.selectOption('[data-ucbranch]', '1');
  await p.fill('[data-player]', '看不清');
  await p.selectOption('[data-ucbranch]', '0');
  const autoEnd = (await draft(p)).nodes.find((n) => n.id === 'endB');
  assert.equal(autoEnd.name, '看不清之后');
  assert.equal(autoEnd.line, '你选择了「看不清」。');
  assert.equal(await p.inputValue('[data-finish]'), '她驶向灯塔。');
  assert.equal(await p.inputValue('[data-player]'), '有一盏灯');
  const win = await audience(p);
  assert.equal(await win.locator('#say').isVisible(), false);
  await win.getByText('有一盏灯', { exact: true }).click();
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /灯塔/);
});
test('自定义演出接口在创作页代发请求。玩家收到新的临时支线、复用动作及回归句，密钥未写入草稿', async (t) => {
  const p = await open(t);
  const log = [];
  await p.route('https://example.invalid/v1/chat/completions', (route) => {
    const request = route.request().postDataJSON();
    const data = JSON.parse(request.messages.at(-1).content);
    log.push(data);
    const opening = data.detour.phase === 'available';
    const result = {
      line: opening ? '一只纸船漂到了我的窗沿。' : '我收起纸船，手机还在响。',
      emotion: '好奇',
      delta: 0,
      reason: '纸船',
      branchId: null,
      gestureId: opening ? 'nod_soft' : null,
      detour: {
        step: opening ? 'open' : 'return',
        title: '窗外的纸船',
        aim: '读纸船上的字',
        beat: opening ? '窗外来了纸船。' : '纸船被收好。',
      },
    };
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) } }] } });
  });
  await p.click('[data-wf=rain]');
  await p.click('[data-wf=startStory]');
  await p.click('[data-cmd=liveConfig]');
  await p.fill('[name=url]', 'https://example.invalid/v1/chat/completions');
  await p.fill('[name=model]', 'fixture');
  await p.fill('[name=token]', 'fixture-secret');
  await p.click('#editForm [type=submit]');
  const win = await audience(p);
  assert.match(await win.innerText('#take'), /即兴演出/);
  await input(win, '折一只纸船放到窗外');
  await win.waitForSelector('#detourStatus[data-turn="1"]');
  assert.match(await win.innerText('#detourStatus'), /窗外的纸船/);
  await win.click('[data-cmd=returnStory]');
  await win.waitForSelector('#detourStatus', { state: 'detached' });
  assert.deepEqual(
    log.map((r) => r.detour.phase),
    ['available', 'closing'],
  );
  assert.match(await win.innerText('.subtitle'), /手机还在响/);
  assert.deepEqual(await win.evaluate(() => window.movements), ['nod_soft']);
  assert.ok(
    !JSON.stringify(
      await p.evaluate(async () => await Vault.load(localStorage.getItem('yc-studio-last-2'))),
    ).includes('fixture-secret'),
  );
});
test('从创意进入剧本，保留同一句里明确给出的两个结局', async (t) => {
  const p = await open(t);
  await p.click('[data-desk=ideas]');
  await p.fill(
    '[data-idea]',
    '写一章三场《海边的灯塔》。林岚听见灯塔里有人求救，玩家能选爬上楼梯或留在岸边。爬上楼梯会发现被困的海鸥，留在岸边会遇见守塔人，两条路线分别结束。',
  );
  await p.click('[data-wf=useIdea]');
  await p.click('[data-wf=apply]');
  await p.waitForSelector('[data-us=opening]');
  const d = await draft(p);
  assert.deepEqual(
    d.nodes.slice(1).map((n) => n.line),
    ['发现被困的海鸥', '遇见守塔人'],
  );
  assert.equal(d.title, '海边的灯塔');
});
test('空白画布双击新建单场，保留单场并从该场连接第二章', async (t) => {
  const p = await open(t);
  await p.dblclick('.warea', { position: { x: 124, y: 158 } });
  await p.fill('[data-seed=opening]', '往海边走吗？');
  await p.click('[data-wf=startStory]');
  await p.click('[data-unify=addChapter]');
  assert.equal(await p.isVisible('#editForm'), false);
  assert.equal(await p.evaluate(() => project.nodes.length), 1);
  await p.locator('.chRename').nth(1).click();
  await p.fill('.chapterTitleInput', '放晴');
  await p.press('.chapterTitleInput', 'Enter');
  await p.click('.chapterEmpty');
  await p.fill('#editForm [name=nextLine]', '天上有海鸥。');
  await p.click('#editForm button[type=submit]');
  await p.waitForSelector('#editForm', { state: 'hidden' });
  await p.locator('.chapOut').first().dragTo(p.locator('.chapIn').nth(1));
  const d = await draft(p);
  assert.equal(d.nodes.length, 2);
  assert.equal(d.chapters[1].title, '放晴');
  assert.equal(d.chapters[0].routes[0].to, d.chapters[1].id);
  assert.equal(d.nodes[0].branches.length, 0);
  assert.equal(await p.locator('.chapterLink').count(), 1);
});
test('导入未署名剧本用文件名做标题，在连线上设置状态门槛影响玩家选项', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=importBoard]');
  await p.setInputFiles('#imp-file', {
    name: '海边的灯塔.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      '第一章 雾起\n第一场 灯塔门口\n林岚：灯塔里有人求救，要上去吗？\n选项：爬上楼梯 → 海鸥\n林岚：被困的是一只海鸥！\n动作：轻轻点头\n选项：留在岸边 → 守塔人\n林岚：船上有人向我招手。\n动作：轻轻招手\n\n结局 海鸥\n海鸥飞离钟楼。\n\n结局 守塔人\n守塔人递给我钥匙。',
    ),
  });
  await p.waitForFunction(() => document.querySelector('#imp-text').value.includes('林岚'));
  await p.click('[data-imp=run]');
  await p.click('[data-imp=apply]');
  await p.click('[data-edge="0"]');
  const d = await draft(p);
  assert.equal(d.title, '海边的灯塔');
  assert.equal(d.nodes.length, 3);
  assert.equal(await p.isVisible('#editForm [name=min]'), false);
  await p.selectOption('#editForm [name=gateKey]', '+new');
  await p.fill('#editForm [name=stateName]', '亲密度');
  await p.fill('#editForm [name=stateInitial]', '3');
  await p.fill('#editForm [name=min]', '5');
  await p.click('#editForm button[type=submit]');
  await p.waitForSelector('#editForm', { state: 'hidden' });
  const player = await audience(p);
  assert.deepEqual(await player.locator('[data-cmd=try]').allTextContents(), ['留在岸边']);
});
test('手动对话串接到独立选择，角色说完后才等待输入，点击分支不说占位回应，退回暂停', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=manual]');
  await p.fill('[data-seed=opening]', '别出声。');
  await p.click('[data-wf=startStory]');
  const add = async (i, type, text, choice = '') => {
    await p.locator('[data-connect]').nth(i).click();
    await p.click('.beatTypes input[value=' + type + ']+span');
    await p.fill('#editForm [name=nextLine]', text);
    if (choice) await p.fill('#editForm [name=example]', choice);
    await p.click('#editForm button[type=submit]');
    await p.waitForSelector('#editForm', { state: 'hidden' });
  };
  await add(0, 'dialogue', '门外有人。');
  await add(1, 'choice', '开门吗？');
  await add(2, 'end', '谁也没有。', '开门');
  await add(2, 'end', '脚步声远了。', '等一等');
  await p.click('[data-us=opening]');
  await p.selectOption('[data-ucaction]', 'nod_soft');
  await p.click('[data-unify=save]');
  await p.click('[data-unify=cancel]');
  const win = await audience(p);
  await win.waitForSelector('[data-cmd=try]');
  assert.equal(await win.isVisible('#say'), false);
  assert.deepEqual(await win.locator('[data-cmd=try]').allTextContents(), ['开门', '等一等']);
  assert.deepEqual(await win.evaluate(() => historyList.map((r) => r.line)), ['别出声。', '门外有人。']);
  assert.deepEqual(await win.evaluate(() => window.movements), ['nod_soft']);
  assert.match(await win.innerText('.subtitle'), /开门吗/);
  await win.click('[data-cmd=try][data-index="1"]');
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /脚步声远了/);
  assert.equal(await win.evaluate(() => historyList.at(-1).line), '');
  await win.click('[data-cmd=undo]');
  await win.click('[data-cmd=undo]');
  await win.waitForSelector('[data-cmd=toggleDialogue]');
  await win.waitForTimeout(450);
  assert.equal(await win.locator('#say,[data-cmd=try]').count(), 0);
  await win.click('[data-cmd=toggleDialogue]');
  await win.waitForSelector('[data-cmd=try]');
});
test('选择中点插入，只改该线。语音只填入草稿，玩家确认后才走到对白及原结局', async (t) => {
  const p = await open(t);
  await p.context().addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        this.onresult({ results: [[{ transcript: '敲两下' }]] });
        this.onend();
      }
      stop() {}
      abort() {}
    };
  });
  await p.click('[data-wf=importBoard]');
  await p.fill(
    '#imp-text',
    '第一场 敲墙\n林岚：别出声。\n林岚：有人在敲墙。\n林岚：要敲回去吗？\n选项：敲两下 → 回声\n选项：别回应 → 安静\n结局 回声\n两声轻响。\n结局 安静\n没声音了。',
  );
  await p.click('[data-imp=run]');
  await p.click('[data-imp=apply]');
  await p.click('.beatAsk .uscene');
  await p.click('[data-unify=insert][data-ordinal="0"]');
  assert.equal(await p.isVisible('[name=example]'), false);
  await p.fill('#editForm [name=nextLine]', '回我了。');
  await p.click('#editForm button[type=submit]');
  await p.waitForSelector('.beatAsk .uscene');
  const win = await audience(p);
  await win.waitForSelector('.listenBeat');
  win.once('dialog', (d) => d.accept());
  await win.click('.listenBeat');
  assert.equal(await win.inputValue('#say'), '敲两下');
  assert.equal(await win.evaluate(() => nowNode().kind), 'choice');
  await win.press('#say', 'Enter');
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /两声轻响/);
  assert.deepEqual(await win.evaluate(() => historyList.filter((r) => r.auto).map((r) => r.line)), [
    '别出声。',
    '有人在敲墙。',
    '回我了。',
  ]);
});

test('空章不生成场景，反向端口拖动连线，断开和撤销不丢卡片', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=emptyChapter]');
  assert.equal(await p.locator('.uscene').count(), 0);
  assert.equal(await p.isVisible('#editForm'), false);
  await p.waitForFunction(
    async () => (await Vault.load(localStorage.getItem('yc-studio-last-2')))?.project.nodes.length === 0,
  );
  await p.reload();
  for (const line of ['晚班车停了。', '车上没有人。']) {
    await p.click('.chAdd');
    await p.fill('#editForm [name=nextLine]', line);
    await p.click('#editForm button[type=submit]');
  }
  assert.equal((await draft(p)).nodes[0].branches.length, 0);
  assert.equal(await p.locator('.inPort').count(), 2);
  assert.equal(await p.locator('.outPort').count(), 2);
  await p.locator('.inPort').nth(1).dragTo(p.locator('.outPort').first());
  const linked = await draft(p);
  assert.equal(linked.nodes[0].branches[0].to, linked.nodes[1].id);
  assert.equal(await p.locator('.ulinks path[data-kind]').count(), 1);
  await p.click('.wireSwitch');
  assert.equal(await p.locator('.ulinks path[data-kind]').count(), 0);
  await p.locator('.inPort').nth(1).dragTo(p.locator('.outPort').first());
  assert.equal(await p.locator('.graphEdge.edgeLit').count(), 1);
  assert.equal(await p.locator('.ulinks path[data-kind]').count(), 1);
  assert.deepEqual(await draft(p), linked);
  await p.reload();
  await p.waitForSelector('.graphEdge .edgeStroke', { state: 'attached' });
  // Horizontal SVG paths have zero geometric height. Hit-test their painted midpoint.
  assert.ok(
    await p
      .locator('.edgeStroke')
      .first()
      .evaluate((el) => {
        const pt = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM());
        return document.elementFromPoint(pt.x, pt.y)?.classList.contains('edgeHit');
      }),
  );
  await p.locator('.inPort').nth(1).click();
  await p.click('[data-cut]');
  assert.equal((await draft(p)).flowDraft, true);
  assert.equal(await p.locator('.uscene').count(), 2);
  await p.click('.wundo');
  assert.deepEqual(await draft(p), linked);
});
test('整组移动后新增章节避开已有卡片，跨章拖动可叠加历史与变量，刷新后保留', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=emptyChapter]');
  const at = (s, i = 0) => p.locator(s).nth(i);
  for (const line of ['我找到了车票。', '末班车停了下来。']) {
    if (await p.locator('.uscene').count()) await p.click('.newChapter');
    await p.click('.chapterEmpty');
    await p.fill('#editForm [name=nextLine]', line);
    await p.click('#editForm [type=submit]');
  }
  await at('.titleGrip b', 1).dblclick();
  await p.fill('.chapterTitleInput', '末班车');
  await p.press('.chapterTitleInput', 'Enter');
  const a = await at('.titleGrip', 1).boundingBox(),
    old = await at('.uscene', 1).boundingBox();
  await p.mouse.move(a.x + 5, a.y + 12);
  await p.mouse.down();
  await p.mouse.move(a.x - 58, a.y + 138, { steps: 8 });
  await p.mouse.up();
  const moved = await at('.uscene', 1).boundingBox();
  assert.ok(moved.y > old.y + 100 && moved.x < old.x - 50);
  await at('.chapIn', 1).dragTo(at('.chapOut'));
  await p.click('.newChapter');
  await at('.chapOut').dragTo(at('.chapIn', 2));
  await p.selectOption('#editForm [name=gateKey]', 'trust');
  await p.fill('#editForm [name=min]', '4');
  await p.selectOption('#editForm [name=requires]', { index: 1 });
  await p.click('#editForm button[type=submit]');
  await p.waitForSelector('.chRule');
  await p.keyboard.press('Escape');
  const saved = await draft(p),
    routes = saved.chapters[0].routes;
  assert.deepEqual(routes[0].gate, { key: 'trust', min: 4 });
  assert.equal(routes[0].requires, saved.nodes[0].id);
  assert.equal(routes[0].to, saved.chapters[2].id);
  assert.equal(routes[1].to, saved.chapters[1].id);
  await p.reload();
  await p.waitForSelector('.chapterLink');
  assert.equal(await p.locator('.chapterLink').count(), 2);
  const prev = await at('.ugroup', 1).boundingBox(),
    last = await at('.ugroup', 2).boundingBox();
  assert.ok(last.y > prev.y + prev.height);
  assert.equal(await at('.titleGrip b', 1).innerText(), '末班车');
  assert.deepEqual(await draft(p), saved);
});
test('零点站台的分流、合流、AI 自环、缺票返回、跨章与结局都可直接追踪', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=routeExample]');
  const count = async () => p.locator('.graphEdge').count();
  assert.equal(await count(), 12);
  assert.equal(await p.locator('.graphEdge[data-dst=counter]').count(), 4);
  assert.equal(await p.locator('.graphEdge[data-src=counter][data-dst=counter]').count(), 1);
  assert.equal(await p.locator('.graphEdge[data-src=check][data-dst=safe]').count(), 1);
  await p.click('.graphLabel[data-src=platform_start][data-dst=ticket]');
  assert.match(await p.innerText('.wireMenu'), /车票/);
  await p.click('.wireMenu [data-disconnect]');
  assert.equal(await count(), 11);
  await p.click('.wundo');
  assert.equal(await count(), 12);
  await p.click('.compactSwitch');
  assert.equal(await count(), 12);
  await p.click('[data-fold="1"]');
  assert.equal(await count(), 9);
  assert.equal(await p.locator('.chapterLink').count(), 1);
  await p.click('.allChapters');
  assert.equal(await count(), 12);
  const win = await audience(p);
  const choose = async (name) => win.locator('[data-cmd=try]').filter({ hasText: name }).first().click();
  await choose('捡起旧车票');
  await choose('认领遗失物');
  await win.locator('[data-cmd=try]').filter({ hasText: '当场拆信' }).waitFor();
  assert.equal(await win.evaluate(() => world.proof), 1);
  await choose('当场拆信');
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /返程票/);
  for (
    let i = 0;
    i < 8 && !(await win.locator('[data-cmd=try]').filter({ hasText: '捡起旧车票' }).count());
    i++
  )
    await win.click('[data-cmd=undo]');
  await win.locator('[data-cmd=try]').filter({ hasText: '捡起旧车票' }).waitFor();
  assert.equal(await win.evaluate(() => world.proof), 0);
  await choose('去问站务员');
  await choose('再聊一会儿');
  await choose('认领遗失物');
  await win.locator('[data-cmd=try]').filter({ hasText: '告辞离开' }).waitFor();
  assert.equal(await win.evaluate(() => world.proof), 0);
  await choose('告辞离开');
  await win.waitForSelector('.ending');
  assert.match(await win.innerText('.subtitle'), /信封/);
});
test('拖动端口跨章直接相连，无须打开节点，Shift 允许两条选项同目标', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=routeExample]');
  const drag = async () => p.locator('[data-connect=platform_start]').dragTo(p.locator('[data-before=read]'));
  await drag();
  const connected = p.locator('.graphEdge[data-src=platform_start][data-dst=read]');
  assert.equal(await connected.count(), 1);
  assert.equal(await p.isVisible('#editForm'), false);
  await drag();
  assert.equal(await connected.count(), 1);
  await p.keyboard.down('Shift');
  await drag();
  await p.keyboard.up('Shift');
  assert.equal(await connected.count(), 2);
  const paths = await connected
    .locator('.edgeStroke')
    .evaluateAll((els) => els.map((n) => n.getAttribute('d')));
  assert.notEqual(paths[0], paths[1]);
  await p.waitForFunction(() => document.querySelector('#autosave')?.textContent.includes('已保存到本机'));
  assert.equal((await draft(p)).nodes[0].branches.filter((b) => b.to === 'read').length, 2);
  await p.reload();
  await p.waitForSelector('.chapterFrame', { state: 'attached' });
  assert.equal(await connected.count(), 2);
});
test('示例链接创建独立工程，刷新沿用同一份副本，原剧本不变', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=rain]');
  await p.click('[data-wf=startStory]');
  const before = await draft(p);
  const key = await p.evaluate(() => localStorage.getItem('yc-studio-last-2'));
  await p.goto(new URL('/?view=create&space=story&example=platform', p.url()).href);
  await p.waitForSelector('.miniCard');
  await p.waitForFunction(() => document.querySelector('#autosave')?.textContent.includes('已保存到本机'));
  const created = await p.evaluate(() => localStorage.getItem('yc-studio-last-2'));
  assert.notEqual(created, key);
  assert.deepEqual(await p.evaluate(async (k) => (await Vault.load(k)).project, key), before);
  assert.equal((await draft(p)).title, '零点站台');
  await p.reload();
  await p.waitForSelector('.miniCard');
  assert.equal(await p.locator('.graphEdge').count(), 12);
  assert.equal(await p.evaluate(() => localStorage.getItem('yc-studio-last-2')), created);
});
async function readUntilDecision(win) {
  for (let page = 0; page < 100; page++) {
    await win.waitForSelector('[data-cmd=nextPage], [data-cmd=try], .ending');
    if (!await win.locator('[data-cmd=nextPage]').count()) return;
    assert.equal(await win.locator('[data-cmd=try],#say').count(), 0);
    await win.click('[data-cmd=nextPage]');
  }
  throw Error('unexpected dialogue loop');
}
test('雾港末班电 · 在画布创建，重选跳过自动对白，问话回环与跨章证词通往隐藏结局', async (t) => {
  const p = await open(t);
  await p.click('[data-wf=mistExample]');
  await p.waitForSelector('.miniCard');
  const win = await audience(p);
  const choose = async (...choices) => {
    await readUntilDecision(win);
    for (const name of choices) {
      await win.locator('[data-cmd=try]').filter({ hasText: name }).first().click();
      await readUntilDecision(win);
    }
  };
  const ending = async (name) => {
    await win.waitForSelector('.ending');
    assert.equal(await win.innerText('.ending h2'), name);
  };
  await choose('把原件留好', '把囚车的事', '交出原件');
  await ending('查无此电');
  await win.click('[data-cmd=retryChoice]');
  await choose('打开录音', '给他一个名字', '你和我爹', '再问一件', '还有别的地方', '决定航向');
  assert.equal(await win.locator('[data-cmd=try]').count(), 4);
  await choose('打白灯', '再看看原件', '把我名字');
  await ending('第八把椅子');
  await win.click('[data-cmd=reset]');
  await choose('接通报社', '别打给他', '先叫他报', '让他先把', '让他把刚才', '时间到了', '用公共频道', '把播过两遍');
  await ending('重播');
});
test('雾港末班电 · 从画布检查路线，按提示实际走完全部结局，识别过高的门槛', async (t) => {
  const p = await open(t);
  await p.goto(new URL('/?view=create&space=story&example=mist', p.url()).href);
  await p.waitForSelector('.miniCard');
  assert.equal(await p.locator('.ubar [data-cmd=validate]').count(), 0);
  await p.evaluate(() => {
    const b = document.createElement('button');
    b.dataset.cmd = 'validate';
    b.style.cssText = 'position:fixed;top:0;left:0;z-index:9999;width:4px;height:4px';
    document.body.append(b);
    b.click();
    b.remove();
  });
  await p.waitForSelector('.reach');
  assert.match(await p.innerText('.reach h3'), /11 \/ 11/);
  const routes = await p.locator('.reach details').evaluateAll(items => items.map(item => ({
    end: item.querySelector('summary').firstChild.textContent,
    choices: item.querySelector('p').firstChild.textContent.split(' → '),
  })));
  assert.equal(routes.length, 11);
  await p.click('#dialog [data-cmd=close]');
  const win = await audience(p);
  for (const route of routes) {
    await readUntilDecision(win);
    for (const text of route.choices) {
      await win.getByText(text, {exact:true}).filter({visible:true}).first().click();
      await readUntilDecision(win);
    }
    await win.waitForSelector('.ending');
    assert.equal(await win.innerText('.ending h2'), route.end);
    await win.click('[data-cmd=reset]');
  }
  await win.close();
  await p.evaluate(() => { project.nodes.find(n => n.id === 'willing').branches[0].gate.min = 10; });
  assert.equal(await p.locator('.ubar [data-cmd=validate]').count(), 0);
  await p.evaluate(() => {
    const b = document.createElement('button');
    b.dataset.cmd = 'validate';
    b.style.cssText = 'position:fixed;top:0;left:0;z-index:9999;width:4px;height:4px';
    document.body.append(b);
    b.click();
    b.remove();
  });
  await p.waitForSelector('.reach');
  assert.match(await p.innerText('.reach'), /10 \/ 11/);
  const missing = p.locator('.reach details').filter({hasText:'沈萤是否愿意作证'});
  await missing.locator('summary').click();
  await missing.locator('[data-cmd=inspectRoute]').click();
  await p.waitForSelector('.ueditor');
});
test('同一节点多角色翻页，插入、删除和排序可保存，旁白不发给数字人，选项只在末页后出现', async (t) => {
  const p = await open(t);
  await p.goto(new URL('/?view=create&space=story&example=mist', p.url()).href);
  await p.click('[data-us=midnight]');
  const root = p.locator('.ueditor');
  await root.locator('[data-page-op=insert]').first().click();
  const added = root.locator('.pageRow').nth(1);
  await added.locator('select').selectOption('+');
  await added.locator('input').fill('值班长');
  await added.locator('textarea').fill('接线员，有人找你。');
  await added.locator('[data-page-op=down]').click();
  await root.locator('.pageRow').nth(3).locator('[data-page-op=remove]').click();
  await root.locator('[data-unify=save]').click();
  await p.waitForFunction(() => project?.nodes[0]?.pages?.[2]?.name==='值班长');
  await p.waitForFunction(() => document.querySelector('#autosave')?.textContent.includes('已保存到本机'));
  await p.reload();
  await p.waitForFunction(() => project?.nodes[0]?.pages?.[2]?.name==='值班长');
  await p.context().addInitScript(() => {
    window.voices=[];
    window.addEventListener('DOMContentLoaded',()=>{ window.sevenBridge.speak=async cue=>window.voices.push(cue.line); });
  });
  const win=await audience(p);
  assert.equal(await win.innerText('.subtitle span'),'旁白');
  await win.keyboard.press('Space');
  assert.equal(await win.innerText('.subtitle span'),'沈萤');
  await win.click('.stage');
  assert.equal(await win.innerText('.subtitle span'),'值班长');
  assert.deepEqual(await win.evaluate(()=>window.voices),['引航台，听得见吗？']);
  await win.keyboard.press('ArrowLeft');
  assert.equal(await win.innerText('.subtitle span'),'沈萤');
  assert.equal(await win.evaluate(()=>historyList.length),0);
  await readUntilDecision(win);
  assert.equal(await win.locator('[data-cmd=try]').count(),3);
  assert.equal(await win.evaluate(()=>historyList.length),1);
});
