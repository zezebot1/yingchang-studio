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
const sakuraGal = require('./sakura-gal.js');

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

test('樱雨时节 Galgame 教学模板：Schema、100%全分支/全结局可达性与 BFS 校验', () => {
  const draft = sakuraGal(dummyFrames());
  const p = draft.project;
  assert.deepEqual(check(p), []);
  assert.equal(p.chapters.length, 4);
  assert.equal(p.variables.length, 3);

  const reqEdges = p.nodes.flatMap((s) => s.branches.filter((b) => Object.hasOwn(b, 'requires')));
  const reqIds = [...new Set(reqEdges.map((b) => b.requires))];
  const reqIndex = Object.fromEntries(reqIds.map((id, i) => [id, i]));
  const nodeById = Object.fromEntries(p.nodes.map((n, i) => [n.id, i]));
  const initWorld = Object.fromEntries(p.variables.map((v) => [v.id, v.initial]));

  const reachedNodes = new Set();
  const takenBranches = new Set();
  const seenStates = new Set();
  const queue = [{ idx: 0, world: initWorld, mask: 0 }];
  let steps = 0;

  while (queue.length && steps < 50000) {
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
        : node.branches.map((b, bi) => [bi, b]).filter(([, b]) => StoryRuntime.allowed(b, cur.world, visitedSet));

    for (const [bi, branch] of branches) {
      takenBranches.add(`${node.id}#${bi}`);
      const fx = [...(branch.effect ? [branch.effect] : []), ...(branch.effects || [])];
      const nextWorld = fx.length ? StoryRuntime.next(cur.world, fx) : cur.world;
      queue.push({ idx: nodeById[branch.to], world: nextWorld, mask: nextMask });
    }
  }

  const endings = p.nodes.filter((n) => n.ending);
  assert.equal(endings.length, 6);
  assert.deepEqual(p.nodes.map((n) => n.id).filter((id) => !reachedNodes.has(id)), []);
  for (const n of p.nodes) {
    for (let bi = 0; bi < n.branches.length; bi++) {
      assert.ok(takenBranches.has(`${n.id}#${bi}`), `Untaken branch: ${n.id}#${bi}->${n.branches[bi].to}`);
    }
  }

  const report = StoryGraph.routeReport(p, false);
  assert.equal(report.full, true);
  assert.equal(report.found.size, endings.length);
  console.log('[Sakura Galgame Metrics]', {
    chapters: p.chapters.length,
    nodes: p.nodes.length,
    endings: endings.length,
    exactBfsStates: seenStates.size,
    routeReportFull: report.full,
  });
});

test('小白友好节点编辑器与 Galgame 直达预览链路', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-sakura-'));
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
  await p.goto(url + '/?view=canvas&example=galgame');
  await p.waitForSelector('.wf.dagFlow .ugroup');
  assert.equal(await p.locator('.ugroup').count(), 4);

  // Open Condition node and check simplified novice guide + grouped sections
  await p.click('.dagNav [data-dag-chapter=c3]');
  await p.click('[data-us="gal_route_check"]');
  await p.waitForSelector('.ueditor .noviceBanner');
  assert.match(await p.innerText('.ueditor .noviceBanner'), /后台自动分流/);
  assert.equal(await p.isVisible('.ueditor .noviceGroup'), true);
  assert.equal(await p.isVisible('.ueditor .advGroup'), true);

  // Open branch rule modal and verify novice coach hint
  await p.click('[data-unify=rules][data-ordinal="2"]');
  await p.waitForSelector('.flowRules .ruleCoach');
  assert.match(await p.innerText('.flowRules .ruleCoach'), /满足全部条件.*自动进入/);
  assert.equal(await p.inputValue('#editForm [name=min]'), '4');
  await p.keyboard.press('Escape');
  await p.click('[data-unify=cancel]');

  // Focus chapter c2 via .dagNav, enter & exit a node verifying zoom stays focused (no snap-back to overview)
  await p.click('.dagNav [data-dag-chapter="c2"]');
  const scaleAfterJump = await p
    .locator('.wworld')
    .evaluate((el) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] || 0));
  assert.ok(scaleAfterJump >= 0.5, `Expected chapter focus scale >= 0.5, got ${scaleAfterJump}`);
  await p.click('[data-us="gal_rain_scene"]');
  await p.waitForSelector('.ueditor');
  await p.click('[data-unify=cancel]');
  await p.waitForSelector('.wf.dagFlow [data-cframe="c2"].sdCurrent .ugroup');
  assert.equal(await p.isVisible('[data-us="gal_rain_scene"]'), true);
  const scaleAfterCancel = await p
    .locator('.wworld')
    .evaluate((el) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] || 0));
  assert.ok(scaleAfterCancel >= 0.5, `Cancel jumped back to overview: ${scaleAfterCancel}`);

  // Add a condition node in focused chapter via toolbar button and verify viewport stays focused
  await p.click('.ubar [data-unify=addScene]');
  await p.waitForSelector('.quickBeat');
  await p.check('.quickBeat [name=kind][value=condition]');
  await p.fill('.quickBeat [name=nextName]', '测试保底判定');
  await p.click('.ycBox button[type=submit]');
  await p.waitForSelector('.quickBeat', { state: 'hidden' });
  const scaleAfterAdd = await p
    .locator('.wworld')
    .evaluate((el) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] || 0));
  assert.ok(scaleAfterAdd >= 0.5, `Adding node jumped back to overview: ${scaleAfterAdd}`);
  assert.equal(await p.locator('.dagNav [data-dag-chapter="c2"].dagNow').count(), 1);

  // Add a branch node directly from chapter c2 card outPort and verify zoom stays focused cleanly
  await p.click('[data-connect="gal_rain_scene"]');
  await p.waitForSelector('.quickBeat');
  await p.fill('.quickBeat [data-page-text]', '追加一段支线对白。');
  await p.click('.ycBox button[type=submit]');
  await p.waitForSelector('.quickBeat', { state: 'hidden' });
  const scaleAfterOutPort = await p
    .locator('.wworld')
    .evaluate((el) => Number(/scale\(([\d.]+)\)/.exec(el.style.transform)?.[1] || 0));
  assert.ok(scaleAfterOutPort >= 0.5, `Adding via card outPort jumped back to overview: ${scaleAfterOutPort}`);

  // Open Player direct link for Galgame sample
  const playPage = await context.newPage();
  await playPage.goto(url + '/?view=play&example=galgame');
  await playPage.waitForSelector('#console [data-cmd=skipPages]');
  assert.match(await playPage.innerText('#chapter'), /樱花坡道与社团招新.*四月樱坂初遇/);
  await playPage.close();
});
