'use strict';

// node --test studio.test.cjs，或 node studio.test.cjs 映场.html
// 使用隔离的离线浏览器。文件上传和导出内容在内存中检查，不使用真实用户工程。
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const validate = require('./schema.js');
const inputFile = process.argv[2] || path.resolve(__dirname, 'yingchang.html');
let browser;
before(async () => {
  assert.ok(existsSync(inputFile), '请先运行 node build.cjs 或传入已构建的工作台路径。');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
});
const cmd = (p, name) => p.locator('button[data-cmd="' + name + '"]:visible').first();
const imp = (p, name) => p.locator('button[data-imp="' + name + '"]:visible').first();
const prop = (p, field) => p.locator('#props [data-field="' + field + '"]').first();
const opening = '还有十分钟就收件了。要寄出去吗？';
const revised = '还有最后十分钟。你愿意替我把信寄出去吗？';
async function editor(t) {
  const context = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    locale: 'zh-CN',
    viewport: { width: 1440, height: 960 },
  });
  const exceptions = [],
    requests = [];
  context.on('page', (p) => p.on('pageerror', (err) => exceptions.push(err.message)));
  context.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(exceptions, [], '页面抛出未处理异常');
    assert.deepEqual(requests, [], '本地操作不应请求网络');
  });
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(pathToFileURL(path.resolve(inputFile)).href);
  await p.locator('#node0').waitFor();
  assert.equal(await p.locator('.sceneCard').count(), 6);
  return p;
}
async function waitForField(p, field, value) {
  await p.waitForFunction(
    ([k, v]) => document.querySelector('#props [data-field="' + k + '"]')?.value === v,
    [field, value],
  );
}
async function saved(p) {
  await p.locator('#autosave').filter({ hasText: '已保存' }).waitFor();
}
async function submit(p, fields) {
  for (const [k, v] of Object.entries(fields)) await p.locator('#editForm [name="' + k + '"]').fill(v);
  await p.locator('#editForm [type=submit]').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await saved(p);
}
async function change(p, field, value) {
  await prop(p, field).fill(value);
  await prop(p, field).blur();
  await waitForField(p, field, value);
}
async function sample(p) {
  await cmd(p, 'import').click();
  await imp(p, 'sample').click();
  await imp(p, 'run').click();
  await p.locator('#imp-preview').waitFor();
}
async function create(p) {
  await imp(p, 'apply').click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await waitForField(p, 'line', opening);
  assert.equal(await p.locator('.sceneCard').count(), 3);
  await saved(p);
}
async function download(p, command, ext) {
  if (!(await cmd(p, command).isVisible())) await cmd(p, 'output').click();
  const [file] = await Promise.all([p.waitForEvent('download'), cmd(p, command).click()]);
  assert.ok(file.suggestedFilename().toLowerCase().endsWith(ext));
  assert.equal(await file.failure(), null);
  const parts = [];
  for await (const chunk of await file.createReadStream()) parts.push(chunk);
  const data = Buffer.concat(parts)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  assert.ok(data.length > 100);
  return data;
}
test('导入预览可核对原文、去向和动作，保存新工程并在刷新后恢复', async (t) => {
  const p = await editor(t);
  await sample(p);
  assert.equal(await p.locator('.im-summary h3').textContent(), '未寄出的信');
  assert.match(await p.locator('.im-summary').innerText(), /3 个节点.*2 条分支.*2 个结局/);
  assert.equal(await p.locator('#imp-detail .im-branch').count(), 2);
  assert.match(await p.locator('#imp-detail').innerText(), /装入信封/);
  await p.locator('.im-reference summary').click();
  assert.match(await p.locator('.im-reference p').innerText(), /动作：合上抽屉/);
  await p.locator('[data-imp=to][data-to="2"]').click();
  assert.match(await p.locator('#imp-detail .im-quote').textContent(), /门牌号/);
  await imp(p, 'edit').click();
  assert.match(await p.locator('#imp-text').inputValue(), /未寄出的信/);
  assert.equal(await p.locator('.sceneCard').count(), 6, '预览不应改动当前工程');
  await imp(p, 'run').click();
  await create(p);
  await p.reload();
  await waitForField(p, 'line', opening);
  assert.equal(await p.locator('.sceneCard').count(), 3);
  assert.equal(await prop(p, 'name').inputValue(), '雨夜');
  await cmd(p, 'src').click();
  assert.match(await p.locator('#rawText mark').textContent(), /装入信封/);
  await p.locator('#node2').click();
  assert.match(await p.locator('#rawText mark').textContent(), /门牌号/);
  assert.doesNotMatch(await p.locator('#rawText mark').textContent(), /装入信封/);
});
test('上传错误的剧本会保留原文，纠正跳转后可预览，取消后保留原工程', async (t) => {
  const p = await editor(t);
  await cmd(p, 'import').click();
  const original = '《晨雾》\n小禾：走吗？\n选项：好的 → 码头\n小禾：走吧。\n结局 归来\n阳光照进车里。';
  await p
    .locator('#imp-file')
    .setInputFiles({ name: 'mist.md', mimeType: 'text/markdown', buffer: Buffer.from(original) });
  await p.waitForFunction((s) => document.querySelector('#imp-text')?.value === s, original);
  await imp(p, 'run').click();
  await p.locator('#imp-error').waitFor();
  assert.match(await p.locator('#imp-error').innerText(), /码头/);
  assert.equal(await p.locator('#imp-text').inputValue(), original);
  await p.locator('#imp-text').fill(original.replace('→ 码头', '→ 归来'));
  await imp(p, 'run').click();
  await p.locator('#imp-preview').waitFor();
  assert.match(await p.locator('.im-summary').innerText(), /晨雾/);
  await imp(p, 'close').click();
  assert.equal(await p.locator('.sceneCard').count(), 6);
  await p.reload();
  await p.locator('#node0').waitFor();
  assert.equal(await p.locator('.sceneCard').count(), 6);
});
test('编辑场次与开场白，撤销和重做，再按玩家输入排演至指定结局', async (t) => {
  const p = await editor(t);
  await sample(p);
  await create(p);
  await change(p, 'name', '檐下的信');
  await change(p, 'line', revised);
  await cmd(p, 'backward').click();
  await waitForField(p, 'line', opening);
  assert.equal(await prop(p, 'name').inputValue(), '檐下的信');
  await cmd(p, 'forward').click();
  await waitForField(p, 'line', revised);
  await cmd(p, 'stage').click();
  assert.equal(await p.locator('.subtitle div').innerText(), revised);
  assert.match(await p.locator('#chapter').innerText(), /檐下的信/);
  await p.locator('#say').fill('还是先收好吧');
  await p.locator('#say').press('Enter');
  await p.locator('.subtitle div').filter({ hasText: '那就留给她亲手写完。' }).waitFor();
  await p.locator('#take').filter({ hasText: '合上抽屉' }).waitFor();
  assert.equal(await p.locator('.ending').count(), 0);
  await p.locator('.ending h2').waitFor();
  assert.equal(await p.locator('.ending h2').innerText(), '暂存');
  assert.match(await p.locator('.subtitle div').innerText(), /门牌号/);
  await cmd(p, 'script').click();
  await waitForField(p, 'line', revised);
  await p.reload();
  await waitForField(p, 'line', revised);
});
test('整份工程可校验，试玩 HTML 在独立离线页运行且不带编辑器和原稿', async (t) => {
  const p = await editor(t);
  await sample(p);
  await create(p);
  await change(p, 'line', revised);
  const json = JSON.parse(await download(p, 'projectJSON', '.json'));
  const project = json.project || json;
  assert.deepEqual(validate(project), []);
  assert.equal(project.title, '未寄出的信');
  assert.equal(project.nodes.length, 3);
  assert.equal(project.nodes[0].line, revised);
  assert.match(json.source, /未寄出的信/);
  assert.match(json.sources[project.nodes[0].id], /合上抽屉/);
  assert.deepEqual(
    project.nodes[0].branches.map((b) => b.actionId),
    ['seal_tape', 'close_drawer'],
  );
  const html = await download(p, 'player', '.html');
  assert.doesNotMatch(html, /动作：合上抽屉|角色：江禾|导入剧本|数字人 ID/);
  const play = await p.context().newPage();
  await play.setContent(html);
  assert.equal(await play.locator('#title').innerText(), '未寄出的信');
  assert.equal(await play.locator('#line').innerText(), revised);
  assert.equal(await play.locator('#choices button').count(), 2);
  await play.locator('#choices button').first().click();
  await play.locator('#outro').waitFor({ timeout: 20000 });
  assert.match(await play.locator('#line').innerText(), /老邮递员/);
  assert.equal(await play.locator('#props,#imp-config').count(), 0);
  await change(p, 'line', '未导出的改动。');
  await cmd(p, 'library').click();
  await p.locator('#upload').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(json)),
  });
  await waitForField(p, 'line', revised);
  await cmd(p, 'src').click();
  assert.match(await p.locator('#rawText mark').textContent(), /装入信封/);
});
test('版本作为独立副本打开，回到项目库仍可取回原稿的最新编辑', async (t) => {
  const p = await editor(t);
  await sample(p);
  await create(p);
  await cmd(p, 'versions').click();
  await cmd(p, 'snapshot').click();
  await cmd(p, 'localVersion').waitFor();
  assert.equal(await p.locator('#localHistory button').count(), 1);
  await cmd(p, 'close').click();
  await change(p, 'line', revised);
  await saved(p);
  await cmd(p, 'versions').click();
  await cmd(p, 'localVersion').click();
  await waitForField(p, 'line', opening);
  await saved(p);
  assert.match(await p.locator('.titleMenu b').textContent(), /副本/);
  await cmd(p, 'library').click();
  const original = p
    .locator('#localList button[data-cmd=localOpen]')
    .filter({ has: p.getByText('未寄出的信', { exact: true }) });
  await original.click();
  await waitForField(p, 'line', revised);
  assert.equal(await p.locator('.titleMenu b').textContent(), '未寄出的信');
  await cmd(p, 'versions').click();
  await cmd(p, 'localVersion').waitFor();
  assert.equal(await p.locator('#localHistory button').count(), 1);
});
test('从空白项目建立新场和结局，校验剧情、切换项目库后仍能重新打开', async (t) => {
  const p = await editor(t);
  await saved(p);
  const firstTitle = await p.locator('.titleMenu b').textContent();
  await cmd(p, 'library').click();
  await cmd(p, 'new').click();
  await submit(p, {
    title: '蓝色时刻',
    actor: '阿宁',
    actorId: 'a_ning',
    setup: '天刚亮，海边的小店开了门。',
  });
  assert.equal(await p.locator('.sceneCard').count(), 1);
  await change(p, 'line', '今天想喝点什么？');
  await p.locator('#props [data-cmd=branch]').last().click();
  await p.locator('#editForm select[name=to]').selectOption('');
  await submit(p, {
    name: '点茶',
    nextName: '茶已泡好',
    nextLine: '你捧起了杯子。',
    example: '想喝茶。',
    keywords: '茶，热饮',
    line: '今天有刚到的春茶。',
  });
  await waitForField(p, 'name', '茶已泡好');
  assert.equal(await p.locator('.sceneCard').count(), 2);
  await cmd(p, 'validate').click();
  assert.match(await p.locator('#dialog').innerText(), /2 个节点 · 1 条节点连线\s+预设分支可达 · 1 \/ 1 个结局/);
  assert.equal(await p.locator('#dialog .reach details').count(), 1);
  assert.match(await p.innerText('#dialog .reach summary'), /茶已泡好.*分支可达/s);
  assert.equal(await p.locator('#dialog .reach em.ok').count(), 1);
  await cmd(p, 'close').click();
  await cmd(p, 'library').click();
  await p.locator('#localList [data-cmd=localOpen]').filter({ hasText: firstTitle }).first().click();
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  await saved(p);
  assert.equal(await p.locator('.titleMenu b').textContent(), firstTitle);
  assert.equal(await p.locator('.sceneCard').count(), 6);
  await cmd(p, 'library').click();
  await p.locator('#localList [data-cmd=localOpen]').filter({ hasText: '蓝色时刻' }).first().click();
  await waitForField(p, 'line', '今天想喝点什么？');
  assert.equal(await p.locator('.sceneCard').count(), 2);
  await cmd(p, 'stage').click();
  assert.match(await p.locator('button[data-cmd=try]').innerText(), /想喝茶/);
});
test('拖动节点后连线与草稿位置同步，刷新后保留位置', async (t) => {
  const p = await editor(t);
  await saved(p);
  const card = p.locator('#node0');
  const edge = p.locator('#wires path').first();
  const before = await card.boundingBox();
  const originalPath = await edge.getAttribute('d');
  const x = before.x + before.width / 2;
  const y = before.y + before.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 25, y + 22, { steps: 5 });
  await p.mouse.up();
  await saved(p);
  const after = await card.boundingBox();
  assert.ok(Math.abs(after.x - before.x - 25) < 2);
  assert.ok(Math.abs(after.y - before.y - 22) < 2);
  assert.notEqual(await edge.getAttribute('d'), originalPath);
  const pos = await card.evaluate((el) => [el.style.left, el.style.top]);
  await p.reload();
  await card.waitFor();
  assert.deepEqual(await card.evaluate((el) => [el.style.left, el.style.top]), pos);
  const data = JSON.parse(await download(p, 'projectJSON', '.json'));
  assert.equal(Object.keys(data.positions).length, data.project.nodes.length);
  const first = data.positions[data.project.nodes[0].id];
  assert.ok(Math.abs(first.x - parseFloat(pos[0])) < 0.1);
});
test('动作库拒绝冲突的姿态，修改动作编号后同步更新分支', async (t) => {
  const p = await editor(t);
  await sample(p);
  await create(p);
  await cmd(p, 'motion').click();
  await p.locator('.navItem').filter({ hasText: '装入信封' }).click();
  const pose = p.locator('.editorForm [data-bind$=".from"]');
  const id = p.locator('.editorForm [data-bind$=".id"]');
  assert.equal(await id.inputValue(), 'seal_tape');
  await pose.fill('站立');
  await cmd(p, 'apply').click();
  assert.match(await p.locator('#errors').innerText(), /姿态/);
  await pose.fill('桌前');
  await id.fill('letter_to_home');
  await cmd(p, 'apply').click();
  await waitForField(p, 'line', opening);
  await p.locator('#props .pathItem').first().click();
  assert.equal(await p.locator('#editForm [name=actionId]').inputValue(), 'letter_to_home');
  await p.locator('#dialog [data-cmd=close]').first().click();
  const project = JSON.parse(await download(p, 'json', '.json'));
  assert.deepEqual(validate(project), []);
  assert.equal(project.nodes[0].branches[0].actionId, 'letter_to_home');
  assert.equal(project.actions.find((a) => a.id === 'letter_to_home').label, '装入信封');
  assert.equal(Object.hasOwn(project, 'source'), false);
});
