'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const check = require('./schema.js');

let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => browser?.close());

async function dialog(t) {
  const p = await browser.newPage({ offline: true });
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => errors.push('意外请求 ' + r.url()));
  t.after(async () => {
    await p.close();
    assert.deepEqual(errors, []);
  });
  await p.setContent('<dialog id="dialog"></dialog>');
  await p.addStyleTag({ path: path.join(__dirname, 'importer.css') });
  for (const name of ['schema', 'arrange', 'model', 'importer']) {
    await p.addScriptTag({ path: path.join(__dirname, name + '.js') });
  }
  await p.evaluate(() => {
    window.icon = () => '';
    window.esc = (s) => {
      const el = document.createElement('span');
      el.textContent = s;
      return el.innerHTML;
    };
    window.Importer.open({
      apply(project, source, sources) {
        window.saved = { project, source, sources };
      },
    });
  });
  return p;
}
const click = (p, key) =>
  p
    .locator('[data-imp="' + key + '"]')
    .first()
    .click();

test('本地分章可预览，跨章跳转、窄屏导航、原文核对和确认创建保留对应关系', async (t) => {
  const p = await dialog(t);
  const text = [
    '《小院》',
    '第一章 风起',
    '本章目标：找到小禾',
    '第一场 庭院',
    '小禾：你来了！',
    '选择：回去 → 第二章',
    '小禾：再见。',
    '第二章 风停',
    '结局 回家',
    '小院一片安静。',
  ].join('\n');
  await p.fill('#imp-text', text);
  await click(p, 'run');
  await p.locator('#imp-preview').waitFor();
  assert.match(await p.innerText('.im-summary'), /2 章.*2 个节点/);
  assert.equal(await p.locator('#imp-list .im-chapter').count(), 2);
  assert.match(await p.innerText('#imp-detail'), /找到小禾/);
  await click(p, 'to');
  assert.match(await p.innerText('#imp-detail'), /风停/);
  await p.click('.im-reference summary');
  assert.equal(await p.innerText('.im-reference p'), '第二章 风停\n结局 回家\n小院一片安静。');
  await p.setViewportSize({ width: 384, height: 780 });
  await p.locator('#imp-select').waitFor();
  assert.match(await p.locator('#imp-select optgroup').first().getAttribute('label'), /风起/);
  assert.match(await p.locator('#imp-select option').first().textContent(), /01.*庭院/);
  await p.selectOption('#imp-select', '0');
  assert.match(await p.innerText('#imp-detail'), /找到小禾/);
  await click(p, 'apply');
  await p.locator('#dialog').waitFor({ state: 'hidden' });
  const saved = await p.evaluate(() => window.saved);
  assert.deepEqual(check(saved.project), []);
  assert.equal(saved.project.nodes[1].chapterId, saved.project.chapters[1].id);
  assert.equal(saved.source, text);
  assert.ok(text.includes(saved.sources[saved.project.nodes[1].id]));
});

test('离线模型替身显示变量与事实，纯文本转义，错误门槛阻止导入', async (t) => {
  const p = await dialog(t);
  await p.fill('#imp-text', '窗外站着一个人。她收起信封。');
  await click(p, 'ai');
  await p.fill('#imp-url', 'https://example.invalid/v1/chat/completions');
  await p.fill('#imp-model', 'stub');
  await p.evaluate(() => {
    const b = {
      name: '收起',
      example: '请收好',
      keywords: '收好',
      line: '好。',
      emotion: '平静',
      actionId: '',
      to: 'end',
    };
    const project = {
      title: '来信',
      actor: '江禾',
      setup: '夜里',
      chapters: [{ id: 'ch1', title: '<img src=x>', goal: '来信' }],
      variables: [{ id: 'trust', name: '信任', initial: 1 }],
      nodes: [
        {
          id: 'start',
          chapterId: 'ch1',
          name: '窗前',
          line: '窗外站着一个人。',
          source: '窗外站着一个人。',
          ending: false,
          mode: 'free',
          facts: '屋里有人。',
          pulse: 'trust',
          branches: [
            b,
            {
              ...b,
              name: '拆封',
              example: '看看信',
              keywords: '看',
              gate: { key: 'trust', min: 5 },
              effect: { key: 'trust', delta: 1 },
            },
          ],
        },
        {
          id: 'end',
          chapterId: 'ch1',
          name: '等候',
          line: '她收起信封。',
          source: '她收起信封。',
          ending: true,
          branches: [],
        },
      ],
    };
    window.fetch = async () => {
      const content = JSON.stringify(project);
      project.nodes[0].branches.shift();
      return Response.json({ choices: [{ message: { content } }] });
    };
  });
  await click(p, 'run');
  await p.locator('#imp-preview').waitFor();
  assert.match(await p.innerText('.im-summary'), /信任 1/);
  const detail = await p.innerText('#imp-detail');
  for (const s of ['开放即兴', '屋里有人。', '信任 ≥ 5', '信任 +1', '<img src=x>'])
    assert.ok(detail.includes(s), s);
  assert.equal(await p.locator('#imp-preview img').count(), 0);
  await click(p, 'edit');
  await click(p, 'run');
  await p.locator('#imp-error').waitFor();
  assert.match(await p.innerText('#imp-error'), /无条件分支/);
  assert.ok(await p.locator('[data-imp=apply]').isHidden());
  assert.equal(await p.evaluate(() => window.saved), undefined);
});

test('本地和模型编排均展示支线与到访，扩写需手动开启，窄屏可核对条件', async (t) => {
  const p = await dialog(t);
  const text = [
    '《两封信》', '第一章 风起', '第一场 书房', '支线：录音线',
    '小禾：要听吗？', '选择：出发 → 车站', '小禾：好。',
    '第二章 风停', '第一场 车站',
    '选择：听录音 → 到达', '到访：第一章·书房', '小禾：放给你听。',
    '选择：直接回家 → 到达', '小禾：我们回家。', '结局 到达', '火车进站。',
  ].join('\n');
  await p.fill('#imp-text', text);
  await click(p, 'run');
  await p.locator('#imp-preview').waitFor();
  assert.match(await p.innerText('.im-summary'), /1 条支线/);
  assert.match(await p.innerText('#imp-detail'), /支线.*录音线/);
  assert.match(await p.innerText('#imp-list'), /书房.*录音线/);
  await click(p, 'to');
  assert.match(await p.innerText('#imp-detail'), /需先到访.*风起.*书房/);
  await click(p, 'edit');
  await click(p, 'ai');
  assert.equal(await p.isChecked('#imp-expandRoutes'), false);
  await p.fill('#imp-url', 'https://example.invalid/v1/chat/completions');
  await p.fill('#imp-model', 'test-only');
  await p.evaluate(text => {
    window.expansionFlags = [];
    const response = window.Arrange.parse(text);
    window.fetch = async (_, opts) => {
      const payload = JSON.parse(opts.body);
      const sent = JSON.parse(payload.messages[1].content);
      window.expansionFlags.push(sent.expandRoutes ?? false);
      return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
    };
  }, text);
  await click(p, 'run');
  await p.locator('#imp-preview').waitFor();
  await click(p, 'edit');
  await p.setViewportSize({ width: 320, height: 640 });
  await p.check('#imp-expandRoutes');
  await click(p, 'run');
  await p.locator('#imp-preview').waitFor();
  assert.deepEqual(await p.evaluate(() => window.expansionFlags), [false, true]);
  assert.match(await p.locator('#imp-select option').first().innerText(), /录音线/);
  await p.selectOption('#imp-select', '1');
  assert.match(await p.innerText('#imp-detail'), /需先到访.*风起.*书房/);
  await click(p, 'apply');
  const saved = await p.evaluate(() => window.saved.project);
  assert.equal(saved.nodes[0].route, '录音线');
  assert.equal(saved.nodes[1].branches[0].requires, saved.nodes[0].id);
});

test('未分章的旧稿沿用原列表，不添加虚拟章标题', async (t) => {
  const p = await dialog(t);
  await p.addScriptTag({ path: path.join(__dirname, 'story-graph.js') });
  await click(p, 'sample');
  await click(p, 'run');
  await p.locator('#imp-preview').waitFor();
  assert.equal(await p.locator('#imp-list .im-chapter, #imp-select optgroup').count(), 0);
  assert.deepEqual(await p.locator('#imp-select option').evaluateAll((els) => els.map((el) => el.value)), [
    '0',
    '1',
    '2',
  ]);
});

for (const useGraph of [true, false]) {
  test(
    (useGraph ? '加载 StoryGraph 后' : '独立运行时') + '交错两章各显示一次，目录、跳转及下拉沿用全局场号',
    async (t) => {
      const p = await dialog(t);
      if (useGraph) {
        await p.addScriptTag({ path: path.join(__dirname, 'story-graph.js') });
        await p.evaluate(() => {
          const build = window.StoryGraph.build;
          window.buildCalls = 0;
          window.StoryGraph.build = (project) => {
            window.buildCalls++;
            return build(project);
          };
        });
      }
      const lines = ['有人吗？', '灯亮了。', '门开了。', '你走进屋里。'];
      await p.fill('#imp-text', lines.join('\n'));
      await click(p, 'ai');
      await p.fill('#imp-url', 'https://example.invalid/v1/chat/completions');
      await p.fill('#imp-model', 'stub');
      await p.evaluate((source) => {
        const project = {
          title: '夜归',
          actor: '江禾',
          setup: '门口下着雨。',
          chapters: [
            { id: 'in', title: '门里', goal: '' },
            { id: 'out', title: '门外', goal: '' },
          ],
          nodes: source.map((line, i) => ({
            id: 's' + i,
            chapterId: i % 2 ? 'in' : 'out',
            name: ['敲门', '开灯', '推门', '到家'][i],
            line,
            source: line,
            ending: i === 3,
            branches:
              i === 3
                ? []
                : [{ name: '招呼', example: '是我。', keywords: '是我', line: '好。', to: 's' + (i + 1) }],
          })),
        };
        window.fetch = async () =>
          Response.json({ choices: [{ message: { content: JSON.stringify(project) } }] });
      }, lines);

      await click(p, 'run');
      await p.locator('#imp-preview').waitFor();
      if (useGraph) assert.equal(await p.evaluate(() => window.buildCalls), 1);
      const headings = ['第 01 章 · 门里', '第 02 章 · 门外'];
      assert.deepEqual(await p.locator('#imp-list .im-chapter').allTextContents(), headings);
      assert.deepEqual(
        await p.locator('#imp-select optgroup').evaluateAll((els) => els.map((el) => el.label)),
        headings,
      );
      const expected = ['1', '3', '0', '2'];
      assert.deepEqual(
        await p.locator('#imp-list button').evaluateAll((els) => els.map((el) => el.dataset.scene)),
        expected,
      );
      assert.deepEqual(
        await p.locator('#imp-select option').evaluateAll((els) => els.map((el) => el.value)),
        expected,
      );
      const current = async (i) => {
        assert.equal(await p.inputValue('#imp-select'), String(i));
        assert.equal(await p.locator('#imp-list [aria-current=true]').getAttribute('data-scene'), String(i));
        assert.match(await p.innerText('#imp-detail h3'), new RegExp('0' + (i + 1)));
        assert.equal(await p.innerText('#imp-detail .im-quote'), lines[i]);
      };
      await current(0);
      await click(p, 'to');
      await current(1);
      await p.click('#imp-list [data-scene="2"]');
      await current(2);
      await p.setViewportSize({ width: 384, height: 780 });
      await p.selectOption('#imp-select', '3');
      await current(3);
      await click(p, 'apply');
      await p.locator('#dialog').waitFor({ state: 'hidden' });
      const saved = await p.evaluate(() => window.saved);
      assert.deepEqual(
        saved.project.nodes.map((n) => n.id),
        ['s0', 's1', 's2', 's3'],
      );
      assert.deepEqual(
        saved.project.nodes.map((n) => saved.sources[n.id]),
        lines,
      );
    },
  );
}
