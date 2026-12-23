'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { chromium } = require('playwright-core');
const esbuild = require('esbuild');

// 28 joints matching Meshy's documented default humanoid layout. This is a local
// structural fixture, independent of the proprietary Meshy API and its outputs.
function makeSkeleton(T) {
  const scene = new T.Group(),
    bones = {};
  function bone(parent, name, x, y, z) {
    const node = new T.Bone();
    node.name = name === 'headfront' ? name : 'mixamorig:' + name;
    node.position.set(x, y, z);
    (bones[parent] || scene).add(node);
    bones[name] = node;
  }
  bone(null, 'Hips', 0, 0.93, 0);
  bone('Hips', 'Spine', 0, 0.1, 0);
  bone('Spine', 'Spine1', 0, 0.12, 0);
  bone('Spine1', 'Spine2', 0, 0.13, 0);
  bone('Spine2', 'Neck', 0, 0.21, 0);
  bone('Neck', 'Head', 0, 0.1, 0);
  bone('Head', 'HeadTop_End', 0, 0.21, 0);
  bone('Head', 'headfront', 0, 0.06, 0.1);
  for (const [side, s] of [
    ['Right', -1],
    ['Left', 1],
  ]) {
    bone('Spine2', side + 'Shoulder', s * 0.05, 0.14, 0);
    bone(side + 'Shoulder', side + 'Arm', s * 0.13, 0, 0);
    bone(side + 'Arm', side + 'ForeArm', s * 0.28, 0, 0);
    bone(side + 'ForeArm', side + 'Hand', s * 0.24, 0, 0);
    bone(side + 'Hand', side + 'Hand_End', s * 0.14, 0, 0);
    bone('Hips', side + 'UpLeg', s * 0.1, -0.05, 0);
    bone(side + 'UpLeg', side + 'Leg', 0, -0.4, 0);
    bone(side + 'Leg', side + 'Foot', 0, -0.4, 0);
    bone(side + 'Foot', side + 'ToeBase', 0, -0.06, 0.12);
    bone(side + 'ToeBase', side + 'Toe_End', 0, 0, 0.07);
  }
  assert.equal(Object.keys(bones).length, 28);
  const mesh = new T.SkinnedMesh();
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton(Object.values(bones)));
  return { scene, bones };
}
test('无指骨的 Meshy 标准 28 关节结构支持挥手和可移植头部动作，异常轨道安全跳过', async () => {
  const [T, { autoGestures }] = await Promise.all([import('three'), import('./auto-gestures.mjs')]);
  const { scene, bones } = makeSkeleton(T);
  const good = {
    v: 1,
    id: 'capture_sha',
    ms: 1000,
    method: 'face',
    frames: [
      [0, 0, 0, 0],
      [0.5, 18, -10, 2],
      [1, 0, 0, 0],
    ],
  };
  const bad = [
    { id: 'idle' },
    { id: 'capture_x.position' },
    { v: 2 },
    { ms: -4 },
    {
      frames: [
        [0, 0, 0, 0],
        [0.3, NaN, 1, 1],
        [1, 0, 0, 0],
      ],
    },
    {
      frames: [
        [0, 0, 0, 0],
        [0.5, 80, 1, 1],
        [1, 0, 0, 0],
      ],
    },
    {
      frames: [
        [0, 0, 0, 0],
        [1, 0.2, 0, 0],
        [1, 0, 0, 0],
      ],
    },
    { frames: Array(5000).fill([0, 0, 0, 0]) },
  ].map((v, i) => ({ ...good, id: 'capture_bad' + i, ...v }));
  const clips = autoGestures(scene, [null, ...bad, good, good]);
  assert.deepEqual(
    clips.map((x) => x.name),
    ['idle', 'nod_soft', 'shake_soft', 'look_down', 'look_side', 'wave_soft', good.id],
  );
  assert.ok(clips.every((c) => c.validate() && c.tracks.length === 13));
  const mixer = new T.AnimationMixer(scene);
  function sample(clip, t) {
    mixer.stopAllAction();
    mixer.clipAction(clip).play();
    mixer.update(t * clip.duration);
    scene.updateMatrixWorld(true);
    return new T.Vector3(0, 0, 1).applyQuaternion(bones.Head.getWorldQuaternion(new T.Quaternion()));
  }
  const hand = () => bones.RightHand.getWorldPosition(new T.Vector3()).y;
  sample(clips[0], 0);
  assert.ok(hand() < 1);
  sample(clips[5], 0.45);
  assert.ok(hand() > 1.45);
  const heading = sample(clips[6], 0.5);
  assert.ok(heading.x < -0.1 && heading.y < -0.25);
  assert.ok(hand() < 1);
});
const samples = ['lan', '../lan', 'samples']
  .map((x) => path.resolve(__dirname, x))
  .find((p) => fs.existsSync(path.join(p, 'nod_soft.mp4')) && fs.existsSync(path.join(p, 'shake_soft.mp4')));
const origin = 'http://localhost:49291';
const allowed = [
  '/motion/vision_bundle.mjs',
  '/motion/wasm/vision_wasm_internal.js',
  '/motion/wasm/vision_wasm_internal.wasm',
  '/motion/face_landmarker.task',
  '/lan.glb',
];
async function pageWithTracker(t, missing = false) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  t.after(() => browser.close());
  const p = await browser.newPage();
  const unexpected = [];
  p.on('pageerror', (e) => unexpected.push(e.message));
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET') {
      unexpected.push(url.href);
      return route.abort();
    }
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><input type="file"><div id="preview" style="width:300px;height:260px"></div>',
      });
    if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
    if (!allowed.includes(url.pathname)) {
      unexpected.push(url.pathname);
      return route.abort();
    }
    if (missing && url.pathname.startsWith('/motion/')) return route.fulfill({ status: 404 });
    const contentType = {
      '.js': 'text/javascript',
      '.mjs': 'text/javascript',
      '.wasm': 'application/wasm',
      '.task': 'application/octet-stream',
      '.glb': 'model/gltf-binary',
    }[path.extname(url.pathname)];
    return route.fulfill({ contentType, path: path.join(__dirname, url.pathname) });
  });
  await p.goto(origin);
  await p.addScriptTag({ path: path.join(__dirname, 'motion-assets.js') });
  return { p, unexpected };
}

test(
  '离线 Chrome 从两个真实 MP4 分别提取俯仰和左右转动，序列化后在自带动画的林岚 GLB 上播放',
  { skip: !samples, timeout: 60000 },
  async (t) => {
    const { p, unexpected } = await pageWithTracker(t);
    const assets = [];
    for (const [key, ms] of [
      ['nod_soft', 1500],
      ['shake_soft', 2000],
    ]) {
      const filename = path.join(samples, key + '.mp4');
      await p.setInputFiles('input', filename);
      const { asset, progress } = await p.evaluate(async () => {
        const progress = [];
        const asset = await MotionAssets.fromVideo(document.querySelector('input').files[0], {
          onProgress: (x) => progress.push(x),
        });
        return { asset: JSON.parse(JSON.stringify(asset)), progress };
      });
      const expected =
        'capture_' + crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex').slice(0, 20);
      assert.equal(asset.id, expected);
      assert.equal(asset.ms, ms);
      assert.equal(asset.method, 'face');
      assert.ok(asset.coverage > 0.9);
      assert.equal(progress[0], 0);
      assert.equal(progress.at(-1), 1);
      assert.ok(progress.every((x, i) => !i || x >= progress[i - 1]));
      assert.deepEqual(asset.frames[0], [0, 0, 0, 0]);
      assert.deepEqual(asset.frames.at(-1), [ms / 1000, 0, 0, 0]);
      assert.ok(
        asset.frames.every(
          (row, i) =>
            row.length === 4 && row.every(Number.isFinite) && (!i || row[0] > asset.frames[i - 1][0]),
        ),
      );
      assets.push(asset);
    }
    assert.ok(Math.max(...assets[0].frames.map((row) => row[1])) > 10);
    assert.ok(Math.max(...assets[1].frames.map((row) => row[2])) > 6);
    assert.ok(Math.min(...assets[1].frames.map((row) => row[2])) < -6);
    const built = esbuild.buildSync({
      entryPoints: [path.join(__dirname, 'avatar-viewer.mjs')],
      bundle: true,
      format: 'iife',
      target: 'es2021',
      write: false,
      minify: true,
    });
    await p.addScriptTag({ content: built.outputFiles[0].text });
    const result = await p.evaluate(async (captures) => {
      const actor = YingViewer.mount(document.querySelector('#preview'));
      try {
        const info = await actor.load(await (await fetch('/lan.glb')).arrayBuffer(), 'glb', captures);
        const played = await actor.play(captures[0].id);
        return { info, played };
      } finally {
        actor.dispose();
      }
    }, assets);
    assert.equal(result.info.generated, false);
    assert.equal(result.info.compatible, true);
    assert.equal(result.info.clips.length, 7);
    for (const asset of assets)
      assert.deepEqual(
        result.info.clips.find((c) => c.name === asset.id),
        { name: asset.id, ms: asset.ms },
      );
    assert.equal(result.played, true);
    // Keep the real decoder, timestamps and MediaPipe. Occlude every frame so
    // the same MP4 cannot produce a gesture based on its file name or length.
    const errors = await p.evaluate(async () => {
      const file = document.querySelector('input').files[0];
      const controller = new AbortController();
      const result = [];
      try {
        await MotionAssets.fromVideo(file, {
          signal: controller.signal,
          onProgress(x) {
            if (x > 0.2) controller.abort();
          },
        });
      } catch (e) {
        result.push(e.name);
      }
      const ctx = CanvasRenderingContext2D.prototype;
      const original = ctx.drawImage;
      ctx.drawImage = function (source, ...args) {
        original.call(this, source, ...args);
        if (source instanceof HTMLVideoElement) {
          this.fillStyle = '#000';
          this.fillRect(0, 0, this.canvas.width, this.canvas.height);
        }
      };
      try {
        await MotionAssets.fromVideo(file);
      } catch (e) {
        result.push(e.message);
      } finally {
        ctx.drawImage = original;
      }
      return result;
    });
    assert.equal(errors[0], 'AbortError');
    assert.match(errors[1], /脸部.*样片/);
    assert.deepEqual(unexpected, []);
  },
);
test('取消、空视频、缺失本机识别资源时不返回伪造动作', { timeout: 20000 }, async (t) => {
  const { p, unexpected } = await pageWithTracker(t, true);
  const errors = await p.evaluate(async () => {
    const controller = new AbortController();
    controller.abort();
    const result = [];
    for (const opts of [{ signal: controller.signal }, {}]) {
      try {
        await MotionAssets.fromVideo(new Blob(), opts);
      } catch (e) {
        result.push([e.name, e.message]);
      }
    }
    return result;
  });
  assert.equal(errors[0][0], 'AbortError');
  assert.match(errors[1][1], /64 MB/);
  if (samples) {
    await p.setInputFiles('input', path.join(samples, 'nod_soft.mp4'));
    const error = await p.evaluate(async () => {
      try {
        await MotionAssets.fromVideo(document.querySelector('input').files[0]);
      } catch (e) {
        return e.message;
      }
    });
    assert.match(error, /本机.*样片/);
  }
  assert.deepEqual(unexpected, []);
});
