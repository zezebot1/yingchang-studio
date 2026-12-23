'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const fixture = fs.readFileSync(path.join(__dirname, 'clip-fixture.webm'));
const origin = 'http://127.0.0.1:4173/';
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => browser?.close());

async function open(t) {
  const context = await browser.newContext({ offline: true });
  const errors = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  await context.route('**/*', (route) => {
    if (route.request().url() === origin)
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><video></video>' });
    errors.push(route.request().url());
    return route.abort();
  });
  await Promise.all(
    ['vault.js', 'video-library.js'].map((file) => context.addInitScript({ path: path.join(__dirname, file) })),
  );
  await context.addInitScript((bytes) => {
    const clip = Uint8Array.from(atob(bytes), (s) => s.charCodeAt(0));
    window.clip = (name = '序幕.webm') => new File([clip], name, { type: 'video/webm;codecs=vp8' });
  }, fixture.toString('base64'));
  const page = await context.newPage();
  await page.goto(origin);
  return page;
}

test('本机素材按内容去重，草稿和版本仅存编号，刷新或在另一个玩家窗口仍可读取', async (t) => {
  const p = await open(t);
  const [one, two] = await p.evaluate(async () => {
    const a = await VideoLibrary.save(clip());
    const b = await VideoLibrary.save(clip('重用.webm'));
    const doc = { key: 'test', project: { title: '影游', nodes: [{ kind: 'video', ...a }] } };
    await Vault.save(doc);
    await Vault.checkpoint(doc);
    return [a, b];
  });
  assert.deepEqual(Object.keys(one).sort(), ['videoId', 'videoName']);
  assert.match(one.videoId, /^vid_[0-9a-f]{64}$/);
  assert.equal(one.videoId, two.videoId);
  assert.equal(one.videoName, '序幕.webm');
  assert.equal(two.videoName, '重用.webm');
  const player = await p.context().newPage();
  await Promise.all([p.reload(), player.goto(origin)]);
  const [draft, revision, video] = await Promise.all([
    p.evaluate(async () => (await Vault.load('test')).project.nodes[0]),
    p.evaluate(async () => (await Vault.version('test', 1)).project.nodes[0]),
    player.evaluate(async (id) => {
      const blob = await VideoLibrary.get(id);
      return [blob.type, blob.size];
    }, two.videoId),
  ]);
  assert.deepEqual(draft, { kind: 'video', ...one });
  assert.deepEqual(revision, draft);
  assert.deepEqual(video, ['video/webm', fixture.length]);
});

test('视频静音播放到真实结束，取消和切换节点均释放临时 URL', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const urls = new Set();
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
    const { videoId } = await VideoLibrary.save(clip());
    const video = document.querySelector('video');
    const old = await VideoLibrary.attach(video, videoId);
    const controller = new AbortController();
    const release = await VideoLibrary.attach(video, videoId, controller.signal);
    old();
    const attached = urls.size;
    const silent = video.muted && video.defaultMuted && !video.controls && video.volume === 0;
    const finished = new Promise((resolve, reject) => {
      video.onended = () => resolve(true);
      video.onerror = () => reject(Error('视频解码失败'));
      setTimeout(() => reject(Error('视频未结束')), 10000);
    });
    await video.play();
    const ended = await finished;
    controller.abort();
    release();
    return { attached, silent, ended, urls: urls.size, src: video.getAttribute('src') };
  });
  assert.deepEqual(result, { attached: 1, silent: true, ended: true, urls: 0, src: null });
});

test('无效容器、损坏视频和中止导入不生成引用，缺失视频提示重新绑定', async (t) => {
  const p = await open(t);
  const result = await p.evaluate(async () => {
    const controller = new AbortController();
    controller.abort();
    const bad = new File([Uint8Array.from([26, 69, 223, 163, 0, 1, 2, 3])], '坏.webm');
    const probe = (promise) => promise.then(() => '', (error) => error.name + ' ' + error.message);
    return Promise.all([
      probe(VideoLibrary.save(new File([], '空.webm'))),
      probe(VideoLibrary.save(new File(['非视频'], '假.mp4', { type: 'video/mp4' }))),
      probe(VideoLibrary.save(bad)),
      probe(VideoLibrary.save(clip(), controller.signal)),
      probe(VideoLibrary.get('vid_' + 'a'.repeat(64))),
      probe(VideoLibrary.exportVideos({ nodes: [{ name: '夜景', kind: 'video', videoId: 'https://invalid/' }] })),
    ]);
  });
  assert.match(result[0], /非空/);
  assert.match(result[1], /无法解码/);
  assert.match(result[2], /无法解码/);
  assert.match(result[3], /AbortError/);
  assert.match(result[4], /重新选择/);
  assert.match(result[5], /夜景.*重新选择/);
});

test('仅独立试玩导出时嵌入去重视频，累计限制包含其他动作片段', async (t) => {
  const p = await open(t);
  const [id, videos, limit] = await p.evaluate(async () => {
    const source = clip();
    const node = { kind: 'video', ...(await VideoLibrary.save(source)) };
    const data = { nodes: [node, { ...node }, { kind: 'dialogue' }] };
    const max = 80000000 - source.size;
    const packed = await VideoLibrary.exportVideos(data, max);
    const error = await VideoLibrary.exportVideos(data, max + 1).then(() => '', (e) => e.message);
    return [node.videoId, packed, error];
  });
  assert.deepEqual(videos, { [id]: 'data:video/webm;base64,' + fixture.toString('base64') });
  assert.match(limit, /80 MB/);
});
