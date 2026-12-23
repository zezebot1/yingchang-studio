'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createServer } = require('./server.cjs');
const check = require('./schema.js');
const StoryRuntime = require('./story-runtime.js');
const StoryGraph = require('./story-graph.js');
const FilmPlayer = require('./player.js');
const guardianChronicle = require('./guardian-chronicle.js');

function dummyFrames() {
  return Object.fromEntries(
    ['operator', 'wire', 'visitor', 'ferry', 'call', 'dawn'].map((k) => [k, `data:image/jpeg;base64,${k}`]),
  );
}

let browser;
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
});
after(async () => browser?.close());

test('隐形守护者 1:1 复刻蓝图通过 Schema 校验、全路径可达性与 StoryGraph BFS 压测', () => {
  const draft = guardianChronicle(dummyFrames());
  const p = draft.project;
  assert.deepEqual(check(p), []);
  assert.equal(p.chapters.length, 12);

  const edgeCount = p.nodes.reduce((n, s) => n + s.branches.length, 0);
  const qteNodes = p.nodes.filter((s) => s.kind === 'choice' && Number.isInteger(s.timeout));
  const aiNodes = p.nodes.filter((s) => s.kind === 'ai');
  const reqEdges = p.nodes.flatMap((s) => s.branches.filter((b) => Object.hasOwn(b, 'requires')));
  const unlessEdges = p.nodes.flatMap((s) => s.branches.filter((b) => Object.hasOwn(b, 'unless')));
  const multiEffectEdges = p.nodes.flatMap((s) => s.branches.filter((b) => b.effects?.length >= 2));
  const gateEdges = p.nodes.flatMap((s) => s.branches.filter((b) => b.gate || b.gates?.length));
  const endings = p.nodes.filter((s) => s.ending);

  assert.ok(p.nodes.length >= 75, `expected >=75 nodes, got ${p.nodes.length}`);
  assert.ok(qteNodes.length >= 5, `expected >=5 QTE nodes, got ${qteNodes.length}`);
  assert.ok(aiNodes.length >= 1, `expected >=1 AI node, got ${aiNodes.length}`);
  assert.ok(reqEdges.length >= 3, `expected >=3 requires gates, got ${reqEdges.length}`);
  assert.ok(unlessEdges.length >= 1, `expected >=1 unless gate, got ${unlessEdges.length}`);
  assert.ok(multiEffectEdges.length >= 4, `expected >=4 multi-effect edges, got ${multiEffectEdges.length}`);
  assert.ok(gateEdges.length >= 5, `expected >=5 variable gates, got ${gateEdges.length}`);
  assert.ok(endings.length >= 20, `expected >=20 endings, got ${endings.length}`);

  // Exact reachability BFS with StoryRuntime semantics (tracking key requires/unless source nodes)
  const reqIds = [...new Set([...reqEdges.map((b) => b.requires), ...unlessEdges.map((b) => b.unless)])];
  const reqIndex = Object.fromEntries(reqIds.map((id, i) => [id, i]));
  const nodeById = Object.fromEntries(p.nodes.map((n, i) => [n.id, i]));
  const initWorld = Object.fromEntries(p.variables.map((v) => [v.id, v.initial]));

  const reachedNodes = new Set();
  const takenBranches = new Set();
  const seenStates = new Set();
  const queue = [{ idx: 0, world: initWorld, mask: 0 }];
  let steps = 0;

  while (queue.length && steps < 100000) {
    const cur = queue.shift();
    steps++;
    const node = p.nodes[cur.idx];
    const nextMask = Object.hasOwn(reqIndex, node.id) ? cur.mask | (1 << reqIndex[node.id]) : cur.mask;
    const stateKey = cur.idx + '|' + p.variables.map((v) => cur.world[v.id]).join(',') + '|' + nextMask;
    if (seenStates.has(stateKey)) continue;
    seenStates.add(stateKey);
    reachedNodes.add(node.id);
    if (node.ending) continue;

    const visitedSet = new Set(reqIds.filter((_, i) => (nextMask & (1 << i)) !== 0));
    const branches =
      node.kind === 'condition'
        ? (() => {
            const pick = node.branches.find((b) => StoryRuntime.allowed(b, cur.world, visitedSet));
            return pick ? [[node.branches.indexOf(pick), pick]] : [];
          })()
        : node.branches
            .map((b, bi) => [bi, b])
            .filter(([, b]) => StoryRuntime.allowed(b, cur.world, visitedSet));

    for (const [bi, branch] of branches) {
      takenBranches.add(`${node.id}#${bi}`);
      let nextWorld = cur.world;
      if (node.kind === 'variable' && node.setVariable) {
        nextWorld = StoryRuntime.next(cur.world, node.setVariable);
      } else {
        const fx = [...(branch.effect ? [branch.effect] : []), ...(branch.effects || [])];
        if (fx.length) nextWorld = StoryRuntime.next(cur.world, fx);
      }
      queue.push({ idx: nodeById[branch.to], world: nextWorld, mask: nextMask });
    }
  }

  const unreachable = p.nodes.map((n) => n.id).filter((id) => !reachedNodes.has(id));
  const missedBranches = [];
  for (const n of p.nodes) {
    for (let bi = 0; bi < n.branches.length; bi++) {
      if (!takenBranches.has(`${n.id}#${bi}`)) missedBranches.push(`${n.id}#${bi}->${n.branches[bi].to}`);
    }
  }

  assert.deepEqual(unreachable, [], `Unreachable nodes: ${unreachable.join(', ')}`);
  assert.deepEqual(missedBranches, [], `Untaken branches: ${missedBranches.join(', ')}`);
  for (const major of [
    'g_c6_end_fusang',
    'g_c8_be_beauty',
    'g_c8_end_bell',
    'g_c11_end_red',
    'g_c11_end_alone',
  ]) {
    assert.ok(reachedNodes.has(major), `Major ending missing from BFS: ${major}`);
  }

  // Verify schema negative guards on max < min, requires === unless, and standalone HTML export
  const invalidMax = structuredClone(p);
  invalidMax.nodes.find((n) => n.id === 'g_c10_final_check').branches[1].gate = {
    key: 'cover',
    min: 5,
    max: 2,
  };
  assert.ok(check(invalidMax).some((m) => /条件上限不能小于条件下限/.test(m)));

  const invalidConflict = structuredClone(p);
  invalidConflict.nodes.find((n) => n.id === 'g_c8_sign').branches[1].unless = 'g_c7_man_vow';
  assert.ok(check(invalidConflict).some((m) => /不能引用同一场景/.test(m)));

  const exportedHtml = FilmPlayer.html(p, { direction: [] });
  assert.match(exportedHtml, /<script type="application\/json" id="film">/);
  assert.match(exportedHtml, /id="pageSkip"/);

  // Benchmark platform built-in StoryGraph.routeReport on 12-chapter 6-variable DAG
  const reportDefault = StoryGraph.routeReport(p, false);
  const reportExpanded = StoryGraph.routeReport(p, true);
  assert.equal(reportDefault.full, true);
  assert.equal(reportDefault.found.size, endings.length);
  assert.equal(reportExpanded.full, true);
  assert.equal(reportExpanded.found.size, endings.length);
  console.log('[Guardian Metrics]', {
    chapters: p.chapters.length,
    nodes: p.nodes.length,
    edges: edgeCount,
    qteNodes: qteNodes.length,
    endings: endings.length,
    exactBfsStates: seenStates.size,
    exactBfsSteps: steps,
    routeReportDefaultFull: reportDefault.full,
    routeReportFoundEndings: reportDefault.found.size,
    routeReportExpandedFull: reportExpanded.full,
  });
});

async function guardianWorkspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-guardian-'));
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

  return { context, url };
}

test('隐形守护者 UI 端到端：12章全剧连线与单章聚焦、章节目录、QTE 倒计时、故事线进度图谱与回溯', async (t) => {
  const { context, url } = await guardianWorkspace(t);
  const p = await context.newPage();
  context.setDefaultTimeout(12000);
  await p.goto(url + '/?view=board');
  await p.waitForSelector('.roleTab[aria-pressed=true]');
  await p.click('[data-wf=scriptSpace]');
  await p.waitForSelector('[data-wf=guardianExample]');

  // Launch 隐形守护者 · 12章谍战
  await p.click('[data-wf=guardianExample]');
  await p.waitForSelector('.wf.dagFlow .ugroup');
  assert.equal(await p.locator('.ugroup').count(), 12);
  assert.equal(await p.locator('.dagNav [data-dag-chapter]').count(), 12);
  assert.ok((await p.locator('.qteBadge').count()) >= 5);
  assert.equal(await p.isVisible('.miniMapWrap'), false);

  // Readable chapter first. The entire graph remains one click away in View.
  const stageTransform = await p.locator('.wworld').evaluate((el) => el.style.transform);
  const scaleMatch = /scale\(([\d.]+)\)/.exec(stageTransform);
  const initialScale = scaleMatch ? Number(scaleMatch[1]) : 1;
  console.log('[Guardian Canvas Zoom]', { stageTransform, initialScale });
  assert.ok(
    initialScale > 0.6 && initialScale <= 1.1,
    `Expected readable chapter scale, got ${initialScale}`,
  );
  assert.equal(await p.locator('.uscene:visible').count(), 7);
  assert.equal(await p.locator('.sdCurrent .sceneWrap .uscene').count(), 7);
  await p.click('.ubar [data-sd=view]');
  await p.click('.ubar [data-dag-fit]');
  assert.equal(await p.locator('.uscene:visible').count(), 94);
  assert.equal(await p.locator('.sdAtlasTitle:visible').count(), 12);
  const boxes = await p
    .locator('.ugroup')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
  assert.ok(boxes.every((box) => box.x >= 0 && box.right <= 1441 && box.bottom <= 900));
  assert.ok(boxes[3].top > boxes[0].bottom);
  await p.click('[data-sd-chapter="0"]');

  // Click chapter 8 pill then chapter 0 pill in .dagNav and verify viewport pans back & forth
  await p.click('.dagNav [data-dag-chapter="c8"]');
  await p.waitForFunction(
    (prev) => document.querySelector('.wworld')?.style.transform !== prev,
    stageTransform,
  );
  const c8Transform = await p.locator('.wworld').evaluate((el) => el.style.transform);
  await p.click('.dagNav [data-dag-chapter="c0"]');
  await p.waitForFunction((prev) => document.querySelector('.wworld')?.style.transform !== prev, c8Transform);
  const c0Transform = await p.locator('.wworld').evaluate((el) => el.style.transform);
  console.log('[Guardian Chapter Jump]', { c8Transform, c0Transform });

  // Verify zoomed chapter lane clears .dagNav cleanly without top clipping
  const navBox = await p.locator('.dagNav').boundingBox();
  const c0Box = await p.locator('.ugroup').first().boundingBox();
  const toolbar = await p.locator('.ubar').boundingBox();
  assert.ok(c0Box.x >= navBox.x + navBox.width);
  assert.ok(c0Box.y >= toolbar.y + toolbar.height);
  assert.ok(c0Box.x + c0Box.width <= 1440);
  assert.ok(c0Box.y + c0Box.height <= (await p.locator('.wzoom').boundingBox()).y);

  // Open QTE node in in-canvas PiP, verify countdown bar + zero overlap with dagNav or miniMapWrap
  await p.locator('[data-us="g_p0_lib"]').hover();
  await p.locator('[data-pip-node="g_p0_lib"]').click();
  await p.waitForSelector('.pipStage .pipQteBar');
  assert.match(await p.innerText('.pipQteBar'), /限时.*抉择/);
  const pipBox = await p.locator('.pipStage').boundingBox();
  assert.ok(pipBox.y >= toolbar.y + toolbar.height);
  const visibleCards = await p
    .locator('.sdCurrent .uscene')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
  assert.ok(visibleCards.every((right) => right < pipBox.x));
  assert.equal(await p.isVisible('.miniMapWrap'), false);
  await p.click('[data-pip-pause]');
  const paused = await p.textContent('[data-pip-sec]');
  await p.click('.pipHead [data-sd-go]');
  await p.waitForTimeout(320);
  assert.equal(await p.textContent('[data-pip-sec]'), paused);
  await p.click('[data-pip-pause]');
  await p.waitForFunction((sec) => document.querySelector('[data-pip-sec]').textContent !== sec, paused);
  await p.click('[data-pip-close]');
  assert.equal(await p.locator('.wworld').evaluate((el) => el.style.transform), c0Transform);

  // Open merged Theater directly from canvas, test multi-page ending + QTE + Storyline + Inspector Drawer + 返回画布
  await p.click('[data-wf=play]');
  await p.waitForSelector('.stageModePill [data-mode="player"][aria-pressed="true"]');
  await p.waitForSelector('#console [data-cmd=skipPages]');
  await p.click('#console [data-cmd=skipPages]');
  await p.waitForSelector('.chip[data-shortcut="2"]');
  // Option 2 leads to 3-page ending g_p0_be_border; play every beat sequentially before revealing ending card
  await p.keyboard.press('2');
  await p.waitForSelector('#console [data-cmd=nextPage]');
  assert.match(await p.innerText('#console [data-cmd=nextPage]'), /下一幕/);
  await p.click('#console [data-cmd=nextPage]');
  await p.waitForSelector('#console [data-cmd=nextPage]');
  await p.click('#console [data-cmd=nextPage]');
  await p.waitForSelector('#console .ending');
  assert.match(await p.innerText('#console .ending'), /已解锁 1 \/ 30 结局/);
  // Retry choice -> pick option 1 to reach QTE bar cleanly
  await p.click('#console [data-cmd=retryChoice]');
  await p.waitForSelector('.chip[data-shortcut="1"]');
  await p.keyboard.press('1');
  await p.waitForSelector('#console .qteBar');
  assert.match(await p.innerText('#console .qteBar'), /限时.*抉择/);

  // Open 故事线 modal and verify 12 chapters + exploration % + jumpStoryline back to g_p0_intro
  await p.click('[data-cmd=storyline]');
  await p.waitForSelector('.storylineModal');
  assert.equal(await p.locator('.slChapter').count(), 12);
  assert.match(await p.innerText('.slStats'), /探索度\s+\d+%.*节点\s+4\s*\/\s*94.*结局\s+1\s*\/\s*30/s);
  const remaining = await p.textContent('[data-qte-sec]');
  await p.waitForTimeout(420);
  assert.equal(await p.textContent('[data-qte-sec]'), remaining);
  await p.click('.slReturn');
  await p.waitForFunction(
    (previous) => document.querySelector('[data-qte-sec]').textContent !== previous,
    remaining,
  );
  await p.click('[data-cmd=storyline]');
  await p.click('.slNode[data-node="g_p0_intro"]');
  await p.waitForSelector('.storylineModal', { state: 'hidden' });
  assert.match(await p.innerText('#chapter'), /序章 · 学子.*归沪之夜/);
  // Switch between 玩家视角 & 导演监看 inside the same theater, then return straight to g_p0_intro editor
  await p.click('.stageModePill [data-mode="inspector"]');
  await p.waitForSelector('body.theaterMonitor #monitor .worldMonitor');
  await p.click('#monitor [data-cmd=here]');
  await p.waitForSelector('[data-edit-node="g_p0_intro"]');
  await p.click('[data-unify=cancel]');
  await p.waitForSelector('.wf.dagFlow .ugroup');

  // Verify bulk screenplay splitting into long multi-page dialogue node & project switcher modal
  await p.click('[data-us="g_p0_intro"]');
  await p.waitForSelector('[data-page-op=bulkToggle]');
  await p.click('[data-page-op=bulkToggle]');
  await p.fill(
    '[data-bulk-script]',
    '旁白：黄包车碾过雨夜石板路。\n肖途：先生让我看清黑暗后的微光。\n方汉州：记住今晚的暗号。',
  );
  await p.click('[data-page-op=bulkApply]');
  // Bulk split appends to existing 4 pages instead of replacing (4 + 3 = 7)
  assert.equal(await p.locator('.pageRow').count(), 7);
  await p.click('[data-unify=save]');
  await p.click('[data-unify=cancel]');
  await p.waitForSelector('.wf.dagFlow .ugroup');

  await p.click('[data-wf=project]');
  await p.waitForSelector('[data-wf=guardianSwitch]');
  await p.click('[data-wf=close]');

  // Verify direct URL entry links (?view=canvas&example=guardian and ?view=play&example=guardian)
  const canvasPreview = await context.newPage();
  await canvasPreview.goto(url + '/?view=canvas&example=guardian');
  await canvasPreview.waitForSelector('.wf.dagFlow .ugroup');
  assert.equal(await canvasPreview.locator('.ugroup').count(), 12);
  await canvasPreview.close();

  const playPreview = await context.newPage();
  await playPreview.goto(url + '/?view=play&example=guardian');
  await playPreview.waitForSelector('#console [data-cmd=skipPages]');
  assert.match(await playPreview.innerText('#chapter'), /序章 · 学子.*归沪之夜/);
  await playPreview.close();
});

test('长剧创作可查找、预览和保存对白，跨章编辑复杂条件不丢规则，窄屏清单能回原处', async (t) => {
  const { context, url } = await guardianWorkspace(t);
  context.setDefaultTimeout(12000);
  const p = await context.newPage();
  await p.goto(url + '/?view=canvas&example=guardian');
  await p.waitForSelector('.wf.dagFlow .ugroup');
  const openChapter = async (id) => {
    if (!(await p.isVisible('.dagNav'))) await p.click('[data-sd=outline]');
    await p.click('.dagNav [data-dag-chapter="' + id + '"]');
  };
  const current = () => p.locator('.chapterFrame.sdCurrent').getAttribute('data-cframe');
  // Minimap removed; verify panoramic 合并视图 and chapter add-node button in top-right of chapter frame
  assert.equal(await p.locator('.sdPanel [data-unify=minimap]').count(), 0);
  assert.equal(await p.isVisible('.miniMapWrap'), false);
  assert.equal(await p.locator('.chapterFrame.sdCurrent .chapterBar .chAdd:visible').count(), 1);
  assert.equal(await p.locator('.sdNavEnd [data-cmd=chapters]').count(), 0);
  await p.click('.sdSwitch [data-sd=merge]');
  assert.equal(await p.locator('.sdAtlasTitle:visible').count(), 12);
  await p.click('[data-sd-chapter="1"]');
  await p.setViewportSize({ width: 900, height: 720 });
  await p.waitForSelector('.sdOutline[aria-expanded=false]');
  assert.equal(await p.locator('.graphLabel:visible').count(), 8);
  await p.locator('.graphLabel[data-src="g_c1_wuteng"]').first().hover();
  await p.waitForSelector('.sdRouteTip');
  assert.match(await p.innerText('.sdRouteTip'), /组织信任.*潜伏安全度/);
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForSelector('.wf.sdDock .dagNav');
  await p.keyboard.press('Control+k');
  await p.keyboard.insertText('半枚密匙的归属');
  await p.keyboard.press('Enter');
  assert.equal(await current(), 'c6');
  assert.match(await p.textContent('#wfile .wcontext'), /半枚密匙的归属/);
  assert.equal(await p.isVisible('[data-us=g_c6_man_q].sdFound'), true);
  await p.click('[data-sd=more]');
  await p.click('.sdPanel [data-cmd=chapters]');
  await p.click('#chapterList .chOpen[data-index="8"]');
  await p.waitForSelector('.sdCurrent[data-cframe=c8] .ugroup');
  // Two of these choices lead to the same destination. Both need clickable text.
  const labels = p.locator('.graphLabel[data-src=g_c8_sign]');
  assert.equal(await labels.count(), 4);
  assert.ok(
    await labels.evaluateAll((items) =>
      items.every((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    ),
  );
  assert.match(await p.textContent('#wfile .wcontext'), /美丽世界.*专员许诺/);
  assert.equal(await p.locator('.sdVerify').count(), 0);
  assert.equal(await p.locator('.dagNav .sdAll').count(), 0);
  await p.keyboard.press('/');
  await p.keyboard.insertText('1939 年深秋');
  await p.keyboard.press('Enter');
  assert.equal(await current(), 'c0');
  await p.click('[data-us=g_p0_intro]');
  const last = p.locator('.pageRow [data-page-text]').last();
  await last.fill('替换本页内容，其他页保持原样。');
  await last.press('End');
  assert.equal(await p.textContent('.sdSubtitles p'), '替换本页内容，其他页保持原样。');
  await p.keyboard.press('Control+s');
  await p.waitForSelector('.sdScreenLine small');
  assert.equal(await p.textContent('.sdScreenLine small'), '4 / 4');
  assert.ok(
    await last.evaluate((el) => document.activeElement === el && el.selectionStart === el.value.length),
  );
  assert.equal(await p.isVisible('.advGroup [data-ucaction]'), true);
  await p.click('[data-unify=cancel]');
  await p.click('[data-wf=note]');
  const memo = p.locator('.wnote:visible textarea').first();
  const rect = await memo.boundingBox();
  assert.ok(rect && rect.x > 225 && rect.y > 100 && rect.y + rect.height < p.viewportSize().height - 28);
  await memo.fill('导演便签');
  await p.click('[data-sd=read]');
  await p.click('.sdNotes summary');
  assert.equal(await p.inputValue('.sdNotes textarea'), '导演便签');
  await p.fill('.sdNotes textarea', '在节点清单中修改便签');
  assert.equal(await p.inputValue('.wnote textarea'), '在节点清单中修改便签');
  await openChapter('c1');
  assert.equal(await p.isVisible('.sdNotes'), false);

  // The form can represent an array on its own, a single range, or a visit exclusion.
  const cases = [
    ['c10', 'g_c10_final_check', 0, { gateKey: 'faith', min: '6', 'gateKey-1': 'cover', 'min-1': '8' }],
    ['c10', 'g_c10_final_check', 1, { gateKey: 'cover', min: '0', max: '7' }],
    ['c8', 'g_c8_sign', 2, { unless: 'g_c7_man_vow', effectKey: 'cover', delta: '-1' }],
    ['c1', 'g_c1_wuteng', 0, { effectKey: 'faith', delta: '1', 'effectKey-1': 'cover', 'delta-1': '1' }],
  ];
  for (const [ch, id, ord, expected] of cases) {
    await openChapter(ch);
    await p.click(`.sdReader [data-rule="${id}"][data-edge="${ord}"]`);
    for (const [name, val] of Object.entries(expected))
      assert.equal(await p.inputValue(`.sdRules [name="${name}"]`), val);
    await p.click('#editForm button[type=submit]');
    await p.waitForSelector('.sdRules', { state: 'hidden' });
  }
  await p.waitForFunction(() => document.querySelector('#autosave')?.textContent.includes('已保存到本机'));
  const saved = await p.evaluate(
    async (ids) => {
      const doc = await Vault.load(localStorage.getItem('yc-studio-last-2'));
      return ids.map((id) => doc.project.nodes.find((n) => n.id === id).branches);
    },
    cases.map((row) => row[1]),
  );
  const template = guardianChronicle(dummyFrames()).project;
  const keys = ['requires', 'unless', 'gate', 'gates', 'effect', 'effects', 'to'];
  const rules = (branch) => Object.fromEntries(keys.map((key) => [key, branch[key]]));
  cases.forEach(([, id, idx], j) => {
    assert.deepEqual(rules(saved[j][idx]), rules(template.nodes.find((n) => n.id === id).branches[idx]));
  });

  await p.setViewportSize({ width: 390, height: 844 });
  // Resize is asynchronous. Wait for the mobile drawer before deciding how to open it.
  await p.waitForSelector('.wf.storyDesk.sdReading:not(.sdDock) .sdOutline[aria-expanded=false]');
  await openChapter('c6');
  const row = p.locator('.sdReader .sdOpenNode[data-sd-edit=g_c6_man_q]');
  await row.scrollIntoViewIfNeeded();
  const scroll = () => p.locator('.sdReader').evaluate((el) => el.scrollTop);
  const offset = await scroll();
  assert.ok(offset > 100);
  await row.click();
  await p.click('[data-unify=cancel]');
  assert.ok(Math.abs((await scroll()) - offset) < 3);
  assert.equal(await current(), 'c6');
  assert.ok(await p.locator('.sdReader').evaluate((el) => el.scrollWidth <= el.clientWidth));
});

test('跨章改线可搜索并预告影响，回车保存后可撤销，触屏缩放不会误移节点', async (t) => {
  const { context, url } = await guardianWorkspace(t);
  context.setDefaultTimeout(12000);
  const p = await context.newPage();
  await p.goto(url + '/?view=canvas&example=guardian');
  await p.waitForSelector('.wf.dagFlow .ugroup');
  const choice = p.locator('[data-us=g_p0_lib]');
  await choice.waitFor();
  const start = await choice.boundingBox();
  await p.keyboard.press('h');
  await p.mouse.move(start.x + 80, start.y + 65);
  await p.mouse.down();
  await p.mouse.move(start.x + 140, start.y + 40, { steps: 6 });
  await p.mouse.up();
  assert.ok(Math.abs((await choice.boundingBox()).x - start.x - 60) < 1);
  await p.keyboard.press('v');
  await p.keyboard.press('f');
  await choice.click();
  // Verify drag-and-wire only: no retarget dropdowns or 自动进入 pickers inside node editors
  assert.equal(await p.locator('[data-retarget]').count(), 0);
  assert.equal(await p.locator('.sdAutoNext').count(), 0);
  assert.equal(await p.locator('.beatOption .sdDestLabel').count(), 3);
  await p.click('[data-unify=cancel]');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForSelector('.sdReader');
  await p.click('[data-sd=more]');
  await p.click('[data-sd=addNote]');
  const memo = p.locator('.sdNotes textarea');
  assert.ok(await memo.evaluate((el) => document.activeElement === el));
  await memo.fill('本章备忘');
  await p.click('[data-sd=draw]');
  await p.waitForSelector('.wnote:visible');
  await p.click('.wnote:visible [data-wf=deleteNote]');
  assert.equal(await p.locator('.wnote').count(), 0);
  await p.keyboard.press('Control+z');
  assert.equal(await p.inputValue('.wnote textarea'), '本章备忘');

  const cd = await context.newCDPSession(p);
  await cd.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const touch = (type, ...points) =>
    cd.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const bb = await choice.boundingBox();
  const x = Math.round(bb.x + bb.width / 2),
    y = Math.round(bb.y + bb.height / 3);
  const pct = async () => parseInt(await p.innerText('.wpct'));
  const scale = await pct();
  // Start on a scene, move slightly, then put down a second finger.
  await touch('touchStart', [x - 16, y]);
  await touch('touchMove', [x - 16, y + 10]);
  await touch('touchStart', [x - 16, y + 10], [x + 16, y + 10]);
  await touch('touchMove', [x - 32, y + 10], [x + 32, y + 10]);
  await touch('touchEnd');
  assert.ok(Math.abs((await pct()) - scale * 2) <= 2);
  assert.equal(await p.isVisible('.movingGroup,.beatEditor,.dragWire'), false);
  await p.keyboard.press('f');
  const end = await choice.boundingBox();
  assert.ok(Math.abs(end.x - bb.x) < 2 && Math.abs(end.y - bb.y) < 2);
});
