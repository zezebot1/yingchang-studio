'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const modules = Promise.all([
  import('three'),
  import('three/examples/jsm/loaders/GLTFLoader.js'),
  import('./auto-gestures.mjs'),
]);
const expected = {
  idle: 4,
  nod_soft: 1.5,
  shake_soft: 2,
  look_down: 2.5,
  look_side: 2,
  wave_soft: 2.8,
};

// Strip animations and image decoding only in memory. Keep real meshes, joint transforms,
// weights and inverse bind matrices. No GPU, request or browser required.
async function loadRig(file = 'lan.glb') {
  const [T, { GLTFLoader }, { autoGestures }] = await modules;
  const bytes = fs.readFileSync(path.join(__dirname, file));
  const end = 20 + bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, end));
  for (const k of ['animations', 'materials', 'images', 'textures', 'samplers']) delete doc[k];
  for (const m of doc.meshes) for (const p of m.primitives) delete p.material;
  const encoded = Buffer.from(JSON.stringify(doc));
  assert.ok(encoded.length <= end - 20);
  bytes.fill(32, 20, end);
  encoded.copy(bytes, 20);
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
  assert.equal(animations.length, 0);
  const bones = new Map();
  let mesh;
  scene.traverse((o) => {
    if (o.isSkinnedMesh) mesh = o;
    if (o.isBone) bones.set(o.name.replace(/^mixamorig[0-9]*[:_]?/i, ''), o);
  });
  assert.ok(mesh && bones.size >= 50);
  return { T, scene, mesh, bones, autoGestures };
}

function snapshot(scene) {
  const result = [];
  scene.traverse((b) =>
    result.push([
      b.uuid,
      b.name,
      b.position.toArray(),
      b.quaternion.toArray(),
      b.scale.toArray(),
      b.matrix.toArray(),
      b.matrixWorld.toArray(),
      b.matrixWorldNeedsUpdate,
    ]),
  );
  return result;
}

function checkMotion({ T, scene, bones, mesh, autoGestures }) {
  const before = snapshot(scene);
  const position = mesh.geometry.getAttribute('position');
  const vertices = position.array.slice();
  const clips = autoGestures(scene);
  assert.deepEqual(snapshot(scene), before);
  assert.equal(position, mesh.geometry.getAttribute('position'));
  assert.deepEqual(position.array, vertices);

  assert.deepEqual(
    clips.map((c) => [c.name, c.duration]),
    Object.entries(expected),
  );
  const mixer = new T.AnimationMixer(scene);
  const at = (name, fraction) => {
    mixer.stopAllAction();
    const clip = clips.find((c) => c.name === name);
    const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    mixer.update(clip.duration * fraction);
    scene.updateMatrixWorld(true);
  };
  const point = (k) => scene.worldToLocal(bones.get(k).getWorldPosition(new T.Vector3()));
  const quat = (k) =>
    bones
      .get(k)
      .getWorldQuaternion(new T.Quaternion())
      .premultiply(scene.quaternion.clone().invert())
      .normalize();
  for (const c of clips) {
    assert.ok(c instanceof T.AnimationClip);
    assert.ok(c.validate());
    assert.equal(c.tracks.length, 17);
    for (const track of c.tracks) {
      assert.ok(track instanceof T.QuaternionKeyframeTrack);
      assert.ok(track.values.every(Number.isFinite));
      assert.ok(scene.getObjectByProperty('uuid', track.name.split('.')[0])?.isBone);
      const zero = clips[0].tracks.find((t) => t.name === track.name).values.slice(0, 4);
      assert.deepEqual(track.values.slice(0, 4), zero);
      assert.deepEqual(track.values.slice(-4), zero);
      let prev;
      for (let i = 0; i < track.values.length; i += 4) {
        const q = new T.Quaternion().fromArray(track.values, i);
        assert.ok(Math.abs(q.length() - 1) < 1e-5);
        if (prev) assert.ok(prev.dot(q) > 0.95, c.name + ' abrupt change');
        prev = q;
      }
    }
  }
  at('idle', 0);
  const neutral = quat('Head');
  const face = (name, t) => {
    at(name, t);
    return new T.Vector3(0, 0, 1).applyQuaternion(quat('Head').multiply(neutral.clone().invert()));
  };
  for (const side of ['Right', 'Left']) assert.ok(point(side + 'Hand').y < point('Hips').y + 0.03);
  at('idle', 0.47);
  assert.ok(quat('Head').angleTo(neutral) > 0.008);
  assert.ok(face('nod_soft', 0.44).y < -0.25);
  assert.ok(face('shake_soft', 0.22).x < -0.25);
  assert.ok(face('shake_soft', 0.5).x > 0.25);
  assert.ok(face('look_down', 0.5).y < -0.36);
  assert.ok(face('look_side', 0.5).x > 0.45);
  at('wave_soft', 0.38);
  const finger = point('RightHandMiddle3');
  assert.ok(finger.y > point('Head').y);
  assert.ok(point('LeftHand').y < point('Hips').y + 0.03);
  at('wave_soft', 0.475);
  assert.ok(point('RightHandMiddle3').distanceTo(finger) > 0.02);
  mixer.stopAllAction();
  for (const joint of before) {
    const bone = scene.getObjectByProperty('uuid', joint[0]);
    assert.ok(
      bone.quaternion.clone().normalize().angleTo(new T.Quaternion().fromArray(joint[3]).normalize()) < 1e-5,
    );
  }
}

test('GLB 去掉所有动作后，六条片段可用 AnimationMixer 播放，动作首尾与待机对齐，生成过程不改原模型', async () => {
  checkMotion(await loadRig());
});
test('Mixamo 不同命名前缀、方向与尺寸仍按角色自身坐标转头和挥手', async () => {
  const data = await loadRig();
  const { scene, bones } = data;
  for (const [key, b] of bones) b.name = 'mixamorig1:' + key;
  scene.rotation.y = Math.PI * 0.63;
  scene.scale.setScalar(100);
  scene.position.set(8, 4, -10);
  checkMotion(data);
  for (const [key, b] of bones) b.name = key;
  assert.equal(data.autoGestures(scene).length, 6);
});
test('静态资产、缺骨骼、退化肘部、错误层级、重复骨名和不兼容的上轴均不生成动作', async () => {
  const { scene, T, mesh, autoGestures, bones } = await loadRig();
  for (const model of [null, {}, new T.Group(), new T.Mesh()]) assert.deepEqual(autoGestures(model), []);
  const head = bones.get('Head');
  const oldName = head.name;
  head.name = 'Unknown';
  assert.deepEqual(autoGestures(scene), []);
  head.name = oldName;
  const forearm = bones.get('RightForeArm');
  const elbow = forearm.position.clone();
  forearm.position.set(0, 0, 0);
  assert.deepEqual(autoGestures(scene), []);
  forearm.position.copy(elbow);
  const parent = forearm.parent;
  scene.add(forearm);
  assert.deepEqual(autoGestures(scene), []);
  parent.add(forearm);
  const duplicate = new T.Bone();
  duplicate.name = 'Head';
  scene.add(duplicate);
  mesh.skeleton.bones.push(duplicate);
  assert.deepEqual(autoGestures(scene), []);
  mesh.skeleton.bones.pop();
  scene.remove(duplicate);
  scene.rotation.x = Math.PI * 0.5;
  assert.deepEqual(autoGestures(scene), []);
  scene.rotation.x = 0;
  assert.equal(autoGestures(scene).length, 6);
});

const artDir = fs.existsSync(path.join(__dirname,'lan/LinLan_Color.glb')) ? 'lan' : '../lan';
for (const filename of [artDir+'/LinLan_Color.glb', artDir+'/LinLan_Rig.glb']) {
  if (fs.existsSync(path.join(__dirname, filename)))
    test('Tripo 原始无动画资产 ' + path.basename(filename), async () => {
      checkMotion(await loadRig(filename));
    });
}
