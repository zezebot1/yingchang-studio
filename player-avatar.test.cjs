'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { html } = require('./player.js');
const story = structuredClone(require('./story.json'));
story.nodes[0].branches[0].actionId = 'nod';
story.actions.push({ id: 'nod', label: '点头', shot: 'face', ms: 900 });
const avatar = {
  format: 'glb',
  bytes: 'AQID',
  clips: [
    { id: 'nod', name: 'Head Nod', metadata: 'PRIVATE_DATA' },
    { id: 'other', name: 'PRIVATE_CLIP' },
  ],
};

test('离线角色只保留已使用的轨道，拒绝外部资源或重复绑定，与普通试玩共用存档', () => {
  const key = (opts) => html(story, opts).match(/"fingerprint":"(\w+)"/)[1];
  assert.equal(key({ avatar }), key({}));
  assert.doesNotMatch(html(story, { avatar }), /PRIVATE_/);
  assert.doesNotMatch(html(story), /window\.YingViewer|worker-src|blob:/);
  for (const fields of [
    { bytes: 'data:application/octet-stream;base64,AQID' },
    { format: 'fbx' },
    { room: 'https://example.invalid/' },
    { clips: [avatar.clips[0], avatar.clips[0]] },
  ])
    assert.throws(() => html(story, { avatar: { ...avatar, ...fields } }));
  const malicious = { ...avatar, clips: [{ id: 'nod', name: '</script><script>alert(1)' }] };
  assert.doesNotMatch(html(story, { avatar: malicious }), /<script>alert/);
});

test('离线 WebGL 先等加载，打断和过期播放不提交，轨道完成才过场，剧情操作仍显示分镜', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const p = await browser.newPage({ offline: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  p.setDefaultTimeout(3000);
  const now = Date.UTC(2026, 1, 1);
  await p.clock.install({ time: new Date(now) });
  await p.clock.pauseAt(new Date(now + 60000));
  function mockViewer() {
    window.calls = [];
    window.YingViewer = {
      mount(host, options) {
        host.append(document.createElement('canvas'));
        return {
          load(bytes, format) {
            window.params = [
              host.id,
              options.stage,
              bytes instanceof ArrayBuffer,
              ...new Uint8Array(bytes),
              format,
            ];
            return new Promise((resolve) => {
              window.loaded = resolve;
            });
          },
          play(name, signal) {
            return new Promise((resolve) => {
              calls.push({ name, signal, resolve });
            });
          },
        };
      },
    };
  }
  const marker = '<script type="application/json" id="film">';
  await p.setContent(
    html(story, { avatar }).replace(
      marker,
      () => '<script>(' + mockViewer.toString() + ')()</script>' + marker,
    ),
  );
  assert.deepEqual(await p.evaluate(() => window.params), ['avatarStage', true, true, 1, 2, 3, 'glb']);
  const pick = () => p.locator('#choices button').first().click();
  const phase = () => p.getAttribute('body', 'data-phase');
  await pick();
  await p.clock.runFor(7500);
  assert.equal(await phase(), 'motion');
  assert.equal(await p.evaluate(() => calls.length), 0);
  await p.evaluate(() => window.loaded());
  assert.equal(await p.evaluate(() => calls[0].name), 'Head Nod');
  await p.click('#cancel');
  assert.equal(await p.evaluate(() => calls[0].signal.aborted), true);
  await pick();
  await p.clock.runFor(7500);
  await p.evaluate(() => calls[0].resolve(true));
  assert.equal(await phase(), 'motion');
  await p.evaluate(() => calls[1].resolve(false));
  assert.equal(await p.textContent('#chapter'), '空白磁带');
  assert.match(await p.textContent('#notice'), /未能完成/);
  await pick();
  await p.clock.runFor(7500);
  await p.evaluate(() => calls[2].resolve(true));
  assert.equal(await p.textContent('#chapter'), '别挂电话');
  assert.equal(await p.isVisible('#avatarStage canvas'), true);
  await pick();
  for (let i = 0; i < 72 && (await phase()) === 'speech'; i++) await p.clock.runFor(100);
  assert.equal(await phase(), 'motion');
  assert.equal(await p.getAttribute('#frame', 'data-shot'), 'play');
  assert.equal(await p.isVisible('#avatarStage canvas'), false);
  await p.clock.runFor(2000);
  assert.equal(await phase(), 'ending');
  assert.equal(await p.evaluate(() => calls.length), 3);
  await p.click('#last');
  assert.equal(await p.isVisible('#avatarStage canvas'), true);
  assert.deepEqual(errors, []);
});
test('离线导出按场景切换演员，只有指定的同姿态动作可供玩家替代，回退能再次加载', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const p = await browser.newPage({ offline: true });
  const data = structuredClone(story);
  const first = data.nodes[0];
  Object.assign(
    data.actions.find((x) => x.id === 'nod'),
    { use: 'gesture', from: first.pose, to: first.pose },
  );
  data.actions.push({
    id: 'hand',
    use: 'gesture',
    label: '招手',
    ms: 800,
    shot: 'face',
    from: first.pose,
    to: first.pose,
  });
  const direction = [{ id: first.id, key: 'av_guest', name: '黎晓', moves: ['hand', 'fake', 'press_play'] }];
  const guests = new Map([
    ['av_guest', { ...avatar, bytes: 'BAUG', clips: [...avatar.clips, { id: 'hand', name: 'Wave' }] }],
  ]);
  const markup = html(data, { avatar, direction, guests });
  assert.doesNotMatch(markup, /av_guest|PRIVATE_/);
  const marker = '<script type="application/json" id="film">';
  function fake() {
    window.log = [];
    window.YingViewer = {
      mount() {
        return {
          async load(buffer) {
            log.push(new Uint8Array(buffer)[0]);
          },
          async play(name) {
            log.push(name);
            return true;
          },
          dispose() {
            log.push('close');
          },
        };
      },
    };
  }
  await p.setContent(markup.replace(marker, () => '<script>(' + fake.toString() + ')()</script>' + marker));
  assert.deepEqual(await p.locator('#roundMotion option').allTextContents(), ['跟随剧情', '招手']);
  await p.selectOption('#roundMotion', { label: '招手' });
  await p.locator('#choices button').first().click();
  await p.waitForFunction(() => log.length >= 4, null, { timeout: 10500 });
  assert.deepEqual(await p.evaluate(() => log), [4, 'Wave', 'close', 1]);
  assert.equal(await p.isVisible('#roundMotion'), false);
  await p.click('#back');
  await p.waitForFunction(() => log.length >= 6);
  assert.equal(await p.evaluate(() => log.at(-1)), 4);
  assert.equal(await p.inputValue('#roundMotion'), '');
});
