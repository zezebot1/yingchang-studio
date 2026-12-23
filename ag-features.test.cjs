'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');
const check = require('./schema.js');
const pack = require('./workflow-pack.js');
const FilmPlayer = require('./player.js');
const guardianChronicle = require('./guardian-chronicle.js');

let browser;
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
});
after(async () => browser?.close());

async function openBoard(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-ag-'));
  const server = createServer({
    dataDir: dir,
    env: {},
    htmlPath: path.join(__dirname, 'yingchang.html'),
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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
    errors.push(req.method() + ' ' + req.url().slice(0, 60));
    return route.abort();
  });
  const p = await context.newPage();
  context.setDefaultTimeout(12000);
  await p.goto(url + '/?view=board');
  await p.waitForSelector('.roleTab[aria-pressed=true]');
  await p.click('[data-wf=scriptSpace]');
  await p.waitForSelector('[data-wf=routeExample]');
  return p;
}

test('跨姿态拖线自动生成合规过渡动作，且 WorkflowPack 清洗保留有向图与机位字段', () => {
  let id = 0;
  const tools = vm.runInNewContext(
    fs.readFileSync(require.resolve('./story-tools.js'), 'utf8') + '\nStoryTools',
    {
      uid: () => 'u_' + ++id,
      copy: structuredClone,
      openingStory: { words: (s) => s },
      setSeason() {},
    },
  );
  const project = {
    version: 1,
    title: '跨姿态测试',
    actor: '林岚',
    actorId: 'lead',
    setup: '测试',
    actions: [],
    nodes: [
      { id: 'a', kind: 'dialogue', name: '站着听', pose: '站立', line: '先停一下。', ending: true, branches: [] },
      { id: 'b', kind: 'ending', name: '坐下看信', pose: '桌前', line: '信封是空的。', ending: true, branches: [] },
    ],
  };
  assert.throws(() => tools.wire(project, { from: 'a', to: 'b' }), /姿态不同/);
  const wired = tools.wire(project, { from: 'a', to: 'b', bridge: true });
  assert.deepEqual(check(wired.p), []);
  assert.equal(wired.p.nodes[0].branches[0].to, 'b');
  assert.match(wired.p.actions[0].id, /^tr_/);

  const cleaned = pack.clean({
    story: true,
    board: {
      open: ['ch1'],
      dagLayout: true,
      minimap: true,
      shots: { a: 'orbit', bad: 'invalid' },
    },
  });
  assert.equal(cleaned.board.dagLayout, true);
  assert.equal(cleaned.board.minimap, true);
  assert.deepEqual(cleaned.board.shots, { a: 'orbit' });
});

test('分支独立端口、内联改写连线文案、隐形守护者横排有向图、小地图、路线溯源与画布试演', async (t) => {
  const p = await openBoard(t);
  await p.click('[data-wf=routeExample]');
  await p.waitForSelector('.graphEdge');

  // Switch to detailed cards to verify per-branch pins and inline editing without opening .ueditor
  await p.click('.compactSwitch');
  assert.ok((await p.locator('.branchPin[data-branch-from=platform_start]').count()) >= 3);
  await p.click('.branchPin[data-branch-from=platform_start][data-branch-index="0"]');
  await p.waitForSelector('.wireMenu [data-wire-text]');
  await p.fill('.wireMenu [data-wire-text]', '收起旧车票');
  await p.click('.wireMenu [data-save-wire]');
  assert.equal(await p.isVisible('#editForm'), false);
  await p.waitForFunction(
    async () => (await Vault.load(localStorage.getItem('yc-studio-last-2'))).project.nodes[0].branches[0].example === '收起旧车票',
  );

  // Switch to horizontal Hidden-Guardian DAG layout (minimap removed by design)
  await p.click('[data-unify=dagLayout]');
  assert.equal(await p.isVisible('.miniMapWrap'), false);
  const g0 = await p.locator('.ugroup').nth(0).boundingBox();
  const g1 = await p.locator('.ugroup').nth(1).boundingBox();
  assert.ok(g1.x > g0.x + g0.width - 5);
  assert.ok((await p.locator('.dagEnding').count()) >= 3);

  // Upstream path tracing on hidden ending
  await p.locator('[data-trace-node=read]').click({ force: true });
  await p.waitForSelector('.traceBanner');
  assert.match(await p.innerText('.traceBanner'), /另一张车票/);
  assert.ok((await p.locator('.graphEdge.edgeLit').count()) >= 2);
  await p.click('[data-clear-trace]');
  assert.equal(await p.isVisible('.traceBanner'), false);

  // In-canvas PiP Rehearsal drawer + live active node tracking
  await p.locator('[data-pip-node=platform_start]').click({ force: true });
  await p.waitForSelector('.pipStage');
  assert.equal(await p.locator('.uscene.pipNow[data-us=platform_start]').count(), 1);
  await p.locator('.pipChoices button').filter({ hasText: '直接上车' }).click();
  await p.waitForSelector('.uscene.pipNow[data-us=aboard]');
  assert.match(await p.innerText('.pipStage'), /已到达结局/);
  await p.click('[data-pip-close]');
  assert.equal(await p.isVisible('.pipStage'), false);

  // 3DGS camera shot preset saved on node + preserved after reload + audience co-create bar
  await p.click('[data-us=platform_start]');
  await p.selectOption('[data-node-shot]', 'orbit');
  await p.click('[data-unify=save]');
  await p.click('[data-unify=cancel]');
  await p.waitForSelector('.uscene[data-us=platform_start] .shotBadge');
  assert.match(await p.innerText('.uscene[data-us=platform_start] .shotBadge'), /环绕/);
  await p.locator('#autosave').filter({ hasText: '已保存' }).waitFor();
  await p.reload();
  await p.waitForSelector('.uscene[data-us=platform_start] .shotBadge');
  assert.equal(await p.isVisible('.miniMapWrap'), false);

  // Verify unified theater player/inspector modes + multi-page ending + co-create bar
  await p.click('[data-wf=play]');
  await p.waitForSelector('.stageModePill [data-mode="player"][aria-pressed="true"]');
  assert.equal(
    await p.locator('#rail button,#top button,[data-wf],.headtools [data-cmd=focus]').count(),
    0,
  );
  await p.locator('#console [data-cmd=try]').filter({ hasText: '直接上车' }).click();
  await p.waitForSelector('#coCreateActionBtn');
  await p.click('.stageModePill [data-mode="inspector"]');
  await p.waitForSelector('body.theaterMonitor #monitor .worldMonitor');
  await p.click('[data-cmd=flow]');
  await p.waitForSelector('.wf.dagFlow');
});

test('融合特性：雾港末班电分页试演、剧情检查、角色资料不换行与体验多支线不跳出深色画布', async (t) => {
  const p = await openBoard(t);

  // Open 雾港末班电 in unified canvas
  await p.click('[data-wf=mistExample]');
  await p.waitForSelector('.wf.uhas .uboard .uscene');
  assert.equal(await p.isVisible('.castStatusPill'), true);

  // Switch to horizontal layout in the view menu and open the first page in PiP.
  await p.click('.ubar [data-sd=view]');
  await p.click('[data-unify=dagLayout]');
  await p.waitForSelector('.wf.dagFlow');
  const firstNodeId = await p.locator('.uscene[data-us]').first().getAttribute('data-us');
  await p.locator(`[data-pip-node="${firstNodeId}"]`).click({ force: true });
  await p.waitForSelector('.pipStage');
  if (await p.locator('[data-pip-page="1"]').count()) {
    await p.click('[data-pip-page="1"]');
    assert.match(await p.innerText('.pipHead'), /2\//);
  }
  await p.click('[data-pip-close]');

  // Confirm duplicate 全剧总览 and 剧情检查 entries are removed from canvas toolbar
  assert.equal(await p.locator('.ubar [data-cmd=validate]').count(), 0);
  assert.equal(await p.locator('.dagNav .sdAll').count(), 0);

  // Verify standalone FilmPlayer supports multi-page endings sequentially
  const multiEndDoc = guardianChronicle(
    Object.fromEntries(['operator', 'wire', 'visitor', 'ferry', 'call', 'dawn'].map((k) => [k, `data:image/jpeg;base64,${k}`])),
  );
  assert.ok(multiEndDoc.project.nodes.some((n) => n.kind === 'ending' && n.pages?.length >= 3));
  assert.match(FilmPlayer.html(multiEndDoc.project), /readingEnding|下一幕/);

  // Verify 体验多支线 inside 章节管理 (opened via ⋯ 剧本工具) keeps user inside dark unified canvas (not light legacy workbench!)
  await p.click('[data-sd=more]');
  await p.click('.sdPanel [data-cmd=chapters]');
  await p.waitForSelector('#dialog [data-cmd=routeSample]');
  await p.click('#dialog [data-cmd=routeSample]');
  await p.waitForSelector('.wf.uhas .uboard .uscene');
  assert.equal(await p.locator('body.flow').count(), 1);
  assert.match(await p.innerText('.wtitle b'), /第七秒/);

  // Verify 角色 3DGS metadata has zero mid-phrase wrapping and primary CTA is visible in viewport
  await p.click('.workspaceTabs [data-wf=roleSpace]');
  await p.waitForSelector('.roleInspector dl dd');
  const ddMetrics = await p.evaluate(() =>
    Array.from(document.querySelectorAll('.roleInspector dl dd')).map((el) => ({
      text: el.textContent,
      height: el.getBoundingClientRect().height,
    })),
  );
  for (const m of ddMetrics) assert.ok(m.height <= 30, `dd wrapped unexpectedly: ${m.text} (${m.height}px)`);
  const ctaBox = await p.locator('.roleCTA .wprimary').first().boundingBox();
  assert.ok(ctaBox && ctaBox.y + ctaBox.height <= 900, 'roleCTA primary button should stay above fold');
});

test('Apple 分组布局、呼吸背景点阵、全节点编辑器优化与多幕结局导出试玩页闭环', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-ag3-'));
  const server = createServer({
    dataDir: dir,
    env: {},
    htmlPath: path.join(__dirname, 'yingchang.html'),
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(12000);
  t.after(async () => {
    await context.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { force: true, recursive: true, maxRetries: 3 });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const p = await context.newPage();

  await p.goto(url + '/?view=canvas&example=guardian');
  await p.waitForSelector('.wf.dagFlow .ugroup');

  // 1. Grouped Apple toolbar & breathing dot grid + unified Theater trigger
  assert.equal(await p.isVisible('.wtop .docActionGroup'), true);
  assert.equal(await p.isVisible('.wtop .fileActions'), true);
  assert.equal(await p.isVisible('.ubar .sdChapterCapsule'), true);
  assert.equal(await p.locator('[data-wf=audience]').count(), 0);
  assert.equal(await p.locator('.wtop .waudience').count(), 1);
  const dotAnim = await p.evaluate(() => getComputedStyle(document.querySelector('.warea'), '::before').animationName);
  assert.equal(dotAnim, 'ycDotBreathe');

  // 2. Choice timeout fallback badge
  await p.click('[data-us=g_p0_lib]');
  await p.waitForSelector('.sdTimeoutBadge');
  assert.match(await p.innerText('.sdTimeoutBadge'), /超时默认/);
  await p.click('[data-unify=cancel]');

  // 3. Variable editor shows live variable pills strip
  await p.click('.dagNav [data-dag-chapter="c2"]');
  await p.click('[data-us=g_c2_faith_node]');
  await p.waitForSelector('.sdVarStrip');
  assert.match(await p.innerText('.sdVarStrip'), /组织信任/);
  await p.click('[data-unify=cancel]');

  // 4. AI editor exposes & saves inline facts
  await p.click('.dagNav [data-dag-chapter="c4"]');
  await p.click('[data-us=g_c4_asano]');
  await p.waitForSelector('[data-ai-facts]');
  await p.fill('[data-ai-facts]', '浅野暗中怀疑董望之，绝不承认自己经手电报底稿。');
  await p.click('[data-unify=save]');
  await p.click('[data-unify=cancel]');

  // 5. Condition editor shows 优先 rankings (not send icon)
  await p.click('.dagNav [data-dag-chapter="c10"]');
  await p.click('[data-us=g_c10_final_check]');
  await p.waitForSelector('.beatRule .ruleDest');
  assert.match(await p.innerText('.beatRule .ruleDest'), /优先 1/);
  await p.click('[data-unify=cancel]');

  // 6. Multi-page ending editor (5 pages on 红与白 g_c11_end_red)
  await p.click('.dagNav [data-dag-chapter="c11"]');
  await p.click('[data-us=g_c11_end_red]');
  await p.waitForSelector('.pageBook');
  assert.match(await p.innerText('.pageTitle'), /尾声与结局字幕/);
  assert.equal(await p.locator('.pageRow').count(), 5);
  await p.click('[data-unify=cancel]');

  // 7. Exported standalone HTML plays multi-page ending sequentially
  const html = FilmPlayer.html(
    guardianChronicle(
      Object.fromEntries(['operator', 'wire', 'visitor', 'ferry', 'call', 'dawn'].map((k) => [k, `data:image/jpeg;base64,${k}`])),
    ).project,
  );
  const exportPage = await context.newPage();
  await exportPage.setContent(html);
  await exportPage.waitForSelector('#pageSkip');
  await exportPage.click('#pageSkip');
  await exportPage.locator('#options button').nth(1).click();
  await exportPage.waitForSelector('#playLine:not([hidden])');
  assert.match(await exportPage.innerText('#count'), /1 \/ 3 幕/);
  assert.equal(await exportPage.isHidden('#outro'), true);
  await exportPage.click('#pageSkip');
  await exportPage.waitForSelector('#outro:not([hidden])');
  await exportPage.close();

  // 8. Merged giant flowchart view (合并视图): all 12 chapters expanded together (94 nodes) + click chapter below shows ONLY that chapter with generous framing
  await p.click('.sdSwitch [data-sd="merge"]');
  await p.waitForFunction(() => [...document.querySelectorAll('.uscene')].filter((el) => el.offsetWidth > 0).length === 94);
  assert.equal(await p.locator('.sdSwitch [data-sd="merge"][aria-pressed="true"]').count(), 1);
  assert.equal(await p.locator('.ugroup:visible').count(), 12);
  assert.ok((await p.locator('.graphEdge .edgeStroke[stroke="#84b2ff"]').count()) >= 8);
  // Click 总览全图 to confirm zoom-out fits whole 94-node giant flowchart
  await p.click('.sdMergeFit');
  await p.waitForFunction(() => {
    const m = /scale\(([\d.]+)\)/.exec(document.querySelector('.wworld')?.style.transform || '');
    return m && Number(m[1]) < 0.3;
  });
  // Clicking a chapter in left sidebar after 全剧总览 / 合并视图 switches to ONLY that chapter with breathing margin
  await p.click('.dagNav [data-dag-chapter="c3"]');
  await p.waitForSelector('.wf.storyDesk.sdLocal');
  assert.equal(await p.locator('.sdWide').count(), 0);
  assert.equal(await p.locator('.sdSwitch [data-sd="draw"][aria-pressed="true"]').count(), 1);
  assert.equal(await p.locator('.dagNav .sdAll.dagNow').count(), 0);
  assert.equal(await p.locator('.chapterFrame.sdCurrent[data-cframe="c3"]').count(), 1);
  assert.equal(await p.locator('.uscene:visible').count(), 10);
  const navRect = await p.locator('.dagNav').boundingBox();
  const c3Rect = await p.locator('.chapterFrame.sdCurrent .ugroup').boundingBox();
  const barRect = await p.locator('.ubar').boundingBox();
  const zoomRect = await p.locator('.wzoom').boundingBox();
  assert.ok(c3Rect.x - (navRect.x + navRect.width) >= 40, `Expected >=40px left margin, got ${c3Rect.x - (navRect.x + navRect.width)}`);
  assert.ok(1440 - (c3Rect.x + c3Rect.width) >= 40, `Expected >=40px right margin, got ${1440 - (c3Rect.x + c3Rect.width)}`);
  assert.ok(c3Rect.y - (barRect.y + barRect.height) >= 24, `Expected >=24px top margin, got ${c3Rect.y - (barRect.y + barRect.height)}`);
  assert.ok(zoomRect.y - (c3Rect.y + c3Rect.height) >= 24, `Expected >=24px bottom margin above zoom bar, got ${zoomRect.y - (c3Rect.y + c3Rect.height)}`);

  // 9. Duplicate 全剧总览 / 剧情检查 entries removed; 合并视图 is the sole panoramic entry; 节点清单 renders ALL pages with 旁白：
  assert.equal(await p.locator('.dagNav .sdAll').count(), 0);
  assert.equal(await p.locator('.ubar .sdVerify').count(), 0);
  assert.equal(await p.locator('.sdPanel [data-sd="overview"]').count(), 0);
  await p.click('.sdSwitch [data-sd="merge"]');
  await p.waitForFunction(() => [...document.querySelectorAll('.uscene')].filter((el) => el.offsetWidth > 0).length === 94);
  assert.equal(await p.isVisible('.sdOverview'), false);
  assert.equal(await p.locator('.sdWide').count(), 1);
  assert.equal(await p.locator('.ugroup:visible').count(), 12);
  await p.click('.dagNav [data-dag-chapter="c0"]');
  await p.waitForSelector('.wf.storyDesk.sdLocal');
  assert.equal(await p.locator('.uscene:visible').count(), 7);
  // Check 节点清单: full screenplay pages, zero +N 页 badge, explicit 旁白： prefix, sticky structure rail
  // Confirm topbar switched to 添加章节, sliding switch thumb exists, and minimap/bottom-left chapter mgmt removed
  assert.equal(await p.locator('.ubar [data-unify="addChapter"]').count(), 1);
  assert.equal(await p.locator('.ubar [data-unify="addScene"]').count(), 0);
  assert.equal(await p.locator('.chapterFrame.sdCurrent .chapterBar .chAdd:visible').count(), 1);
  assert.equal(await p.locator('.sdNavEnd [data-cmd="chapters"]').count(), 0);
  assert.equal(await p.locator('.sdPanel [data-unify="minimap"]').count(), 0);
  assert.equal(await p.locator('.sdSwitch .sdSwitchThumb').count(), 1);
  await p.click('.sdSwitch [data-sd="read"]');
  await p.waitForSelector('.sdReader .sdStructRail');
  assert.equal(await p.locator('.sdPageMore').count(), 0);
  assert.equal(await p.locator('[data-sd-row="g_p0_intro"] .sdPageRow').count(), 4);
  assert.match(await p.innerText('[data-sd-row="g_p0_intro"] .sdPageRow >> nth=0'), /^旁白：/);
});
