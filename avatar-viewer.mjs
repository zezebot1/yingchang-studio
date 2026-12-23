import * as T from 'three';
import { autoGestures } from './auto-gestures.mjs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DropInViewer, SceneFormat } from '@mkkellogg/gaussian-splats-3d';

// Only self-contained files. Never follow author-supplied URIs when opening a GLB.
function inspect(bytes, format) {
  if (!bytes?.byteLength || bytes.byteLength > 64 * 1024 * 1024) throw Error('请选择 64 MB 以内的资产文件。');
  if (format === 'glb') {
    const v = new DataView(bytes);
    if (
      v.byteLength < 24 ||
      v.getUint32(0, true) !== 0x46546c67 ||
      v.getUint32(4, true) !== 2 ||
      v.getUint32(8, true) !== v.byteLength ||
      v.getUint32(16, true) !== 0x4e4f534a
    )
      throw Error('需要完整的 GLB 2.0 文件。');
    let json;
    try {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, v.getUint32(12, true))));
    } catch {
      throw Error('模型结构损坏，请重新导出。');
    }
    if ([...(json.images || []), ...(json.buffers || [])].some((x) => x.uri != null))
      throw Error('请导出已嵌入贴图、无外部引用的二进制 GLB。');
    if ((json.accessors || []).some((x) => x.count > 6000000) || json.nodes?.length > 10000)
      throw Error('模型过大，请减面后再导入。');
    return 'glb';
  }
  const start = new TextDecoder().decode(bytes.slice(0, 8192));
  if (start.startsWith('ply')) {
    if (
      !/format binary_little_endian/.test(start) ||
      !start.includes('scale_0') ||
      !start.includes('rot_0') ||
      !start.includes('opacity') ||
      !(Number(start.match(/element vertex (\d+)/)?.[1]) <= 2200000)
    )
      throw Error('需要标准二进制 3DGS PLY，含高斯尺度、旋转和透明度。');
    return 'ply';
  }
  if (format !== 'ply' && bytes.byteLength % 32 === 0) {
    const f = new Float32Array(bytes);
    for (let i = 0; i < f.length; i += 8)
      for (let j = 0; j < 6; j++)
        if (!Number.isFinite(f[i + j]) || Math.abs(f[i + j]) > 1e6 || (j >= 3 && f[i + j] <= 0))
          throw Error('无法读取 SPLAT 数据，请检查格式。');
    return 'splat';
  }
  throw Error('当前预览支持 GLB、标准 3DGS PLY 或 SPLAT。');
}
function mount(host, { stage = false, onError = () => {} } = {}) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(27, 1, 0.01, 1000);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '数字人三维视窗');
  host.append(canvas);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.autoRotateSpeed = 1.35;
  controls.enabled = !stage;
  const group = new T.Group();
  scene.add(group);
  const light = (color, intensity, x, y, z) => {
    const l = new T.DirectionalLight(color, intensity);
    l.position.set(x, y, z);
    scene.add(l);
  };
  scene.add(new T.HemisphereLight(0xfff8fa, 0xd1c1d6, stage ? 1.3 : 1.85));
  light(0xffeddc, stage ? 2.15 : 1.85, -3, 4, 4);
  light(0xdadfff, 0.8, 3, 2, 1);
  light(0xffe8ce, 2.4, 3, 4, -3);
  let stopped = false,
    model,
    gs,
    mixer,
    rest,
    motion,
    resolvePlay,
    bounds,
    frame = stage ? 'portrait' : 'body',
    last = 0,
    raf,
    activeClip,
    abortPlay;
  const clips = new Map();
  function fit(mode = frame) {
    frame = mode;
    if (!bounds) return;
    const center = bounds.getCenter(new T.Vector3()),
      size = bounds.getSize(new T.Vector3());
    const portrait = frame === 'portrait';
    const h = Math.max(size.y, size.x * 0.35, 0.0001);
    const dist =
      Math.max(
        portrait ? h * (stage ? 0.43 : 0.49) : h * 1.13,
        ((portrait ? 0.36 : 1.09) * size.x) / camera.aspect,
      ) /
      (2 * Math.tan((camera.fov * Math.PI) / 360));
    if (portrait) center.y += h * (stage ? 0.297 : 0.275);
    controls.target.copy(center);
    camera.near = dist / 250;
    camera.far = dist * 150;
    camera.position.copy(center);
    camera.position.z += dist;
    controls.minDistance = dist * 0.32;
    controls.maxDistance = dist * 4;
    camera.updateProjectionMatrix();
    controls.update();
  }
  const resize = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();
  function finish(complete) {
    if (abortPlay) {
      abortPlay();
      abortPlay = null;
    }
    if (motion) {
      motion.stop();
      motion = null;
    }
    if (rest) {
      rest.reset().play();
      // stop() restores the source GLB's bind pose immediately. Resample idle
      // before this frame is rendered so T-pose exports never flash on return.
      mixer.update(0);
    }
    const cb = resolvePlay;
    resolvePlay = null;
    activeClip = null;
    if (cb) cb(complete);
  }
  function draw(now) {
    if (stopped) return;
    raf = requestAnimationFrame(draw);
    if (now - last < 1000 / 50) return;
    const dt = Math.min(0.12, (now - last) / 1000);
    last = now;
    mixer?.update(dt);
    if (motion && motion.time >= activeClip.duration - 0.001) finish(true);
    controls.update();
    renderer.render(scene, camera);
  }
  async function load(bytes, format, customClips = []) {
    const type = inspect(bytes, format);
    let bones = 0,
      generated = false,
      compatible = false;
    if (type === 'glb') {
      const manager = new T.LoadingManager();
      manager.setURLModifier((url) => {
        if (!url.startsWith('blob:')) throw Error('已阻止外部贴图');
        return url;
      });
      const gltf = await new GLTFLoader(manager).parseAsync(bytes, '');
      model = gltf.scene;
      if (stopped) {
        freeModel();
        return [];
      }
      group.add(model);
      let meshes = 0;
      model.traverse((x) => {
        if (x.isBone) bones++;
        if (x.isMesh) {
          meshes++;
          x.frustumCulled = false;
        }
      });
      if (!meshes) throw Error('没有找到可见的人物网格。');
      mixer = new T.AnimationMixer(model);
      gltf.animations.forEach((a, i) => {
        if (a.duration > 0 && a.duration <= 24) clips.set(a.name || 'motion_' + (i + 1), a);
      });
      // Preserve embedded clips (including an existing idle). Supplement walking-only
      // Meshy exports with the same dialogue gestures as an unanimated humanoid.
      const idleName = /^(idle|rest|neutral|breath)$/i;
      const tracks = bones ? autoGestures(model, customClips) : [];
      compatible = tracks.length > 0;
      const hasIdle = [...clips.keys()].some((key) => idleName.test(key));
      for (const a of tracks) {
        if (clips.has(a.name) || (a.name === 'idle' && hasIdle)) continue;
        clips.set(a.name, a);
        if (a.name !== 'idle' && !a.name.startsWith('capture_')) generated = true;
      }
      const idle = [...clips].find(([key]) => idleName.test(key));
      if (idle) {
        rest = mixer.clipAction(idle[1]);
        rest.play();
        clips.delete(idle[0]);
        mixer.update(0.01);
      }
      model.updateMatrixWorld(true);
      bounds = new T.Box3().setFromObject(model, true);
    } else {
      gs = new DropInViewer({
        sharedMemoryForWorkers: false,
        gpuAcceleratedSort: false,
        showLoadingUI: false,
        sceneRevealMode: 2,
      });
      group.add(gs);
      const url = URL.createObjectURL(new Blob([bytes]));
      try {
        await gs.addSplatScene(url, {
          format: type === 'ply' ? SceneFormat.Ply : SceneFormat.Splat,
          showLoadingUI: false,
          splatAlphaRemovalThreshold: 5,
        });
        if (stopped) return [];
        gs.rotation.x = Math.PI;
        bounds = gs.viewer
          .getSplatMesh()
          .computeBoundingBox()
          .applyMatrix4(new T.Matrix4().makeRotationX(Math.PI));
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (bounds.isEmpty() || !Number.isFinite(bounds.max.y)) throw Error('未找到可见的人物，请检查文件。');
    fit();
    draw(performance.now());
    return {
      format: type,
      bones,
      generated,
      compatible,
      clips: [...clips].slice(0, 80).map(([name, c]) => ({ name, ms: Math.round(c.duration * 1000) })),
    };
  }
  function play(name, signal) {
    if (!clips.has(name) || stopped || signal?.aborted) return Promise.resolve(false);
    finish(false);
    rest?.stop();
    activeClip = clips.get(name);
    motion = mixer.clipAction(activeClip);
    motion.reset().setLoop(T.LoopOnce, 1);
    motion.clampWhenFinished = true;
    motion.play();
    return new Promise((ok) => {
      resolvePlay = ok;
      if (signal) {
        const onAbort = () => finish(false);
        signal.addEventListener('abort', onAbort, { once: true });
        abortPlay = () => signal.removeEventListener('abort', onAbort);
      }
    });
  }
  function freeModel() {
    const textures = new Set();
    model?.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        for (const m of [].concat(o.material)) {
          for (const x of Object.values(m)) if (x?.isTexture) textures.add(x);
          m.dispose();
        }
      }
    });
    for (const t of textures) {
      t.image?.close?.();
      t.dispose();
    }
  }
  function dispose() {
    stopped = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    controls.dispose();
    finish(false);
    mixer?.stopAllAction();
    freeModel();
    if (gs) gs.dispose().catch(onError);
    canvas.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  return {
    load,
    dispose,
    play,
    fit,
    spin(value) {
      controls.autoRotate = value;
    },
    flip() {
      group.rotation.z += Math.PI;
      bounds?.applyMatrix4(new T.Matrix4().makeRotationZ(Math.PI));
      fit();
    },
  };
}
window.YingViewer = { mount, inspect };
