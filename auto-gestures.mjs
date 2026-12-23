// Local, deterministic motion for a single Tripo / Mixamo humanoid in its exported pose.
import { AnimationClip, Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';

const V = (...a) => new Vector3(...a),
  Q = () => new Quaternion(),
  M = () => new Matrix4();
const X = V(1, 0, 0),
  Y = V(0, 1, 0),
  Z = V(0, 0, 1),
  rad = Math.PI / 180;
const mul = (...qs) => qs.reduce((a, b) => a.multiply(b), Q());
const inverse = (q) => q.clone().invert();
const rot = (axis, degrees) => Q().setFromAxisAngle(axis, rad * degrees);
const euler = (pitch = 0, yaw = 0, tilt = 0) => mul(rot(Y, yaw), rot(Z, tilt), rot(X, pitch));
const turn = (v, q) => v.clone().applyQuaternion(q);
const arc = (a, b) => Q().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
const frames = { idle: 120, nod_soft: 45, shake_soft: 60, look_down: 75, look_side: 60, wave_soft: 84 };
const fps = 30;

const sides = [
  ['Right', -1],
  ['Left', 1],
];
const torso = ['Hips', 'Spine', 'Spine1', 'Neck', 'Head'];
const hands = ['HandIndex1', 'HandMiddle3', 'HandPinky1'];
const required = [
  ...torso,
  ...sides.flatMap(([side]) => ['Shoulder', 'Arm', 'ForeArm', 'Hand'].map((k) => side + k)),
];
const optional = [
  'Spine2',
  ...sides.flatMap(([side]) => hands.map((k) => side + k)),
  'RightHandMiddle1',
  'RightHandRing1',
];
const keyOf = new Map([...required, ...optional].map((k) => [k.toLowerCase(), k]));

// GLTFLoader removes ":" from node names. Bind by UUID so punctuation, duplicate
// object names and e.g. mixamorig1:Head never change which joint gets the track.
function readRig(model) {
  if (!model?.isObject3D) return null;
  const bones = new Set();
  model.traverse((o) => {
    if (o.isSkinnedMesh && o.skeleton?.bones) for (const b of o.skeleton.bones) bones.add(b);
  });
  if (bones.size < required.length) return null;
  const rig = Object.create(null);
  const cache = new Map();
  // Compose private matrices instead of writing into matrixWorld, updating the
  // skeleton, or resetting a pose on a potentially visible, shared scene.
  function world(b) {
    if (!b) return null;
    if (cache.has(b)) return cache.get(b);
    const parent = b === model ? M() : world(b.parent);
    if (!parent) return null;
    const local = b.matrixAutoUpdate ? M().compose(b.position, b.quaternion, b.scale) : b.matrix;
    const result = M().multiplyMatrices(parent, local);
    cache.set(b, result);
    return result;
  }
  for (const b of bones) {
    if (!b?.isBone) continue;
    const canonical = b.name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .replace(/^.*(?:mixamorig|meshyrig)\d*/, '')
      .replace(/^(left|right)upperarm$/, '$1arm')
      .replace(/^(left|right)lowerarm$/, '$1forearm');
    const key = keyOf.get(canonical);
    if (!key) continue;
    if (rig[key] || !b.matrixAutoUpdate) return null;
    const transform = world(b);
    if (!transform || !transform.elements.every(Number.isFinite)) return null;
    const p = V(),
      w = Q(),
      scale = V();
    transform.decompose(p, w, scale);
    const { x, y, z } = scale;
    if (!(Math.min(x, y, z) > 0 && Math.max(x, y, z) < 1.05 * Math.min(x, y, z))) return null;
    rig[key] = { bone: b, p, w: w.normalize(), r: b.quaternion.clone().normalize() };
  }
  if (!required.every((k) => rig[k])) return null;
  function chain(...keys) {
    return keys.slice(1).every((key, i) => {
      const parent = rig[keys[i]].bone;
      for (let b = rig[key].bone.parent; b; b = b.parent) if (b === parent) return true;
      return false;
    });
  }
  if (!chain(...torso) || (rig.Spine2 && !chain('Spine1', 'Spine2', 'Neck'))) return null;
  const direction = (a, b) => rig[b].p.clone().sub(rig[a].p);
  const up = direction('Hips', 'Head');
  const across = direction('RightArm', 'LeftArm').projectOnPlane(Y);
  const height = up.length();
  if (!(height > 0 && up.y > 0.85 * height && across.length() > 0.1 * height)) return null;
  // X points to the actor's anatomical left. Reconstruct the horizontal basis
  // from the two shoulders, including any yaw on the imported armature.
  const basis = rot(Y, Math.atan2(-across.z, across.x) / rad);
  const intoBody = inverse(basis);
  for (const b of Object.values(rig)) {
    b.p.applyQuaternion(intoBody);
    b.w.premultiply(intoBody);
  }
  for (const [side] of sides) {
    const arm = side + 'Arm',
      fore = side + 'ForeArm',
      hand = side + 'Hand';
    if (!chain(rig.Spine2 ? 'Spine2' : 'Spine1', side + 'Shoulder', arm, fore, hand)) return null;
    const hum = direction(arm, fore),
      ulna = direction(fore, hand);
    if (!(Math.min(hum.length(), ulna.length()) > height * 0.001) || Math.abs(hum.normalize().dot(Z)) > 0.98)
      return null;
    // Meshy's standard Mixamo export has hands but often no individual digits.
    // When palm landmarks are absent or collapsed, move the wrist as one joint.
    if (hands.every((k) => rig[side + k] && chain(hand, side + k))) {
      const palm = direction(hand, hand + 'Middle3'),
        radial = direction(hand + 'Pinky1', hand + 'Index1');
      rig[hand].fingers =
        Math.min(palm.length(), radial.length()) > height * 0.001 &&
        Math.abs(palm.normalize().dot(radial.normalize())) < 0.98;
      if (side === 'Right')
        rig[hand].spread =
          rig[hand].fingers &&
          rig.RightHandMiddle1 &&
          rig.RightHandRing1 &&
          chain(hand, 'RightHandMiddle1', 'RightHandMiddle3') &&
          chain(hand, 'RightHandRing1');
    }
  }
  return rig;
}

function plane(primary, secondary) {
  const a = primary.clone().normalize(),
    c = V().crossVectors(a, secondary).normalize(),
    b = V().crossVectors(c, a);
  return Q().setFromRotationMatrix(M().makeBasis(a, b, c));
}

function smooth(v) {
  v = Math.min(1, Math.max(0, v));
  return v * v * v * (10 - 15 * v + 6 * v * v);
}
const ease = (t, a, b) => smooth((t - a) / (b - a));
const hold = (t, a, b, c, d) => ease(t, a, b) * (1 - ease(t, c, d));
function peak(t, points) {
  for (let i = 1; i < points.length; i++) {
    const [u, y] = points[i - 1],
      [v, z] = points[i];
    if (t <= v) return y + (z - y) * ease(t, u, v);
  }
  return points.at(-1)[1];
}

// Captures are bounded data, never author-provided property bindings or bone names.
// Times are in seconds, actor-local pitch/yaw/roll in degrees.
function validCapture(asset) {
  if (
    !asset ||
    asset.v !== 1 ||
    typeof asset.id !== 'string' ||
    !/^capture_[A-Za-z0-9_-]{1,48}$/.test(asset.id) ||
    !Number.isInteger(asset.ms) ||
    asset.ms < 500 ||
    asset.ms > 12000 ||
    !Array.isArray(asset.frames) ||
    asset.frames.length < 3 ||
    asset.frames.length > 241
  )
    return false;
  let last = -1;
  for (const row of asset.frames) {
    if (
      !Array.isArray(row) ||
      row.length !== 4 ||
      !row.every(Number.isFinite) ||
      row[0] <= last ||
      Math.abs(row[1]) > 45 ||
      Math.abs(row[2]) > 65 ||
      Math.abs(row[3]) > 35
    )
      return false;
    last = row[0];
  }
  return (
    asset.frames[0][0] === 0 &&
    Math.abs(last - asset.ms / 1000) < 0.00001 &&
    [asset.frames[0], asset.frames.at(-1)].every((row) => row.slice(1).every((x) => x === 0))
  );
}

export function autoGestures(model, customClips = []) {
  const rig = readRig(model);
  if (!rig) return [];
  const vector = (start, end) => rig[end].p.clone().sub(rig[start].p).normalize();

  // For the arms, solve world-space directions from the actual bone pivots. Distribute palm
  // rotation along the forearm instead of twisting the entire arm at the hand joint.
  function arm(side, upper, lower, palm, thumb) {
    const hum = vector(side + 'Arm', side + 'ForeArm');
    const ulna = vector(side + 'ForeArm', side + 'Hand');
    const fingers = rig[side + 'Hand'].fingers;
    const metacarpal = fingers ? vector(side + 'Hand', side + 'HandMiddle3') : ulna;
    const radial = fingers
      ? vector(side + 'HandPinky1', side + 'HandIndex1')
      : Math.abs(ulna.z) < 0.98
        ? Z
        : Y;
    const shoulderDelta = mul(plane(upper, lower), inverse(plane(hum, Z)));
    const elbowDelta = mul(arc(turn(ulna, shoulderDelta), lower), shoulderDelta);
    const handDelta = mul(plane(palm, thumb), inverse(plane(metacarpal, radial)));
    const radialA = turn(radial, elbowDelta).projectOnPlane(lower).normalize();
    const radialB = turn(radial, handDelta).projectOnPlane(lower).normalize();
    const twist = Math.atan2(lower.dot(V().crossVectors(radialA, radialB)), radialA.dot(radialB));
    const fore = mul(Q().setFromAxisAngle(lower, 0.72 * twist), elbowDelta);
    return {
      Arm: shoulderDelta,
      ForeArm: mul(inverse(shoulderDelta), fore),
      Hand: mul(inverse(fore), handDelta),
    };
  }
  const unit = (...v) => V(...v).normalize();
  const rest = {};
  for (const [side, j] of sides) {
    rest[side] = arm(
      side,
      unit(0.29 * j, -0.96, -0.068),
      unit(0.063 * j, -0.968, 0.23),
      unit(0.035 * j, -1, 0.09),
      unit(-0.18 * j, 0, 1),
    );
  }
  const mid = arm(
    'Right',
    unit(-0.504, -0.806, 0.329),
    unit(-0.203, -0.164, 0.956),
    unit(-0.16, 0.105, 0.96),
    unit(0.75, -0.58, 0.23),
  );
  // Meshy's no-digit T-pose character can have a long hand fused to the
  // forearm. Bring the elbow in and down to keep the palm beside the face.
  const fullHand = rig.RightHand.fingers;
  const wave = arm(
    'Right',
    fullHand ? unit(-0.579, -0.497, 0.648) : unit(-0.415, -0.656, 0.622),
    fullHand ? unit(-0.158, 0.949, 0.264) : unit(-0.028, 0.958, 0.282),
    unit(-0.027, 0.985, 0.159),
    unit(1, 0.01, 0.09),
  );

  function evaluate(name, time, sample) {
    const t = time === 1 || time === 0 ? 0 : time;
    const phase = Math.PI * t;
    const beat = Math.sin(phase) ** 2,
      drift = beat * Math.sin(2 * phase);
    const inh = name === 'idle' ? hold(t, 0, 0.46, 0.49, 1) : beat * 0.43;
    let pitch = 0,
      yaw = 0,
      tilt = 0,
      reach = 0,
      twist = 0;
    if (sample) {
      [, pitch, yaw, tilt] = sample;
    } else if (name === 'idle') {
      pitch = -1.17 * inh + 0.27 * drift;
      yaw = 1.19 * drift;
      tilt = -0.68 * inh;
    } else if (name === 'nod_soft') {
      pitch = peak(t, [
        [0, 0],
        [0.133, -2.1],
        [0.439, 17.6],
        [0.8, -1.45],
        [1, 0],
      ]);
      tilt = 1.6 * beat;
    } else if (name === 'shake_soft') {
      yaw = peak(t, [
        [0, 0],
        [0.222, -18.7],
        [0.497, 17.6],
        [0.765, -8.2],
        [1, 0],
      ]);
      pitch = 3.97 * beat;
      tilt = -0.15 * yaw;
    } else if (name === 'look_down') {
      pitch = 23.74 * hold(t, 0.032, 0.387, 0.597, 0.981) + 0.7 * drift;
      yaw = -7.6 * hold(t, 0.042, 0.338, 0.62, 0.936);
      tilt = -3.9 * beat;
    } else if (name === 'look_side') {
      yaw = 33.7 * hold(t, 0.038, 0.356, 0.592, 0.986) - 1.25 * drift;
      pitch = -3.65 * beat;
      tilt = -4.1 * hold(t, 0.1, 0.388, 0.603, 1);
    } else if (name === 'wave_soft') {
      reach = hold(t, 0.019, 0.36, 0.666, 0.992);
      twist = peak(t, [
        [0, 0],
        [0.292, 0],
        [0.38, -9],
        [0.475, 11],
        [0.58, -10.3],
        [0.68, 6.3],
        [0.796, 0],
      ]);
      pitch = 3.85 * hold(t, 0.16, 0.357, 0.439, 0.66);
      yaw = -4.72 * reach;
      tilt = -5.64 * reach;
    }
    const pose = {
      Spine: euler(-0.84 * inh + 0.047 * pitch, 0.071 * yaw, 0.09 * tilt + 0.27 * drift),
      Spine1: euler(-0.39 * inh + 0.047 * pitch, 0.066 * yaw, 0.091 * tilt),
      Spine2: euler(0.254 * inh + 0.064 * pitch, 0.077 * yaw, 0.08 * tilt),
      Neck: euler(0.316 * pitch + 0.67 * inh, 0.287 * yaw, 0.3 * tilt),
      Head: euler(0.523 * pitch + 0.32 * inh, 0.5 * yaw, 0.442 * tilt),
    };
    if (!rig.Spine2) {
      pose.Spine1.multiply(pose.Spine2);
      delete pose.Spine2;
    }
    for (const [side, j] of sides) {
      const raising = side === 'Right' ? reach : 0;
      pose[side + 'Shoulder'] = euler(
        0.31 * inh,
        -j * (1.43 * raising + 0.666 * inh),
        j * (1.46 * inh + 4.153 * raising),
      );
      const local = {};
      for (const k of ['Arm', 'ForeArm', 'Hand']) {
        const part = rest[side][k];
        if (side === 'Left' || name !== 'wave_soft') local[k] = part.clone();
        else {
          const lag = { Arm: 0, ForeArm: 0.015, Hand: 0.029 }[k];
          const u = hold(t, 0.006 + lag, 0.356 + lag, 0.646 + lag, 0.97 + lag);
          const between = Q().slerpQuaternions(part, mid[k], u);
          const goal = Q().slerpQuaternions(mid[k], wave[k], u);
          local[k] = between.slerp(goal, u);
        }
      }
      const upper = local.Arm;
      pose[side + 'Arm'] = mul(euler(0.62 * inh, 0.36 * drift, -j * 0.38 * inh), upper);
      const lower = mul(upper, local.ForeArm);
      const offset = side === 'Right' ? twist : 0;
      pose[side + 'ForeArm'] = mul(inverse(upper), rot(Z, offset * 0.23), lower);
      pose[side + 'Hand'] = mul(inverse(lower), rot(Z, offset * 0.79), lower, local.Hand);
      if (side === 'Right' && rig.RightHand.spread) {
        for (const [digit, a] of [
          ['Index', -4],
          ['Middle', 0],
          ['Ring', 3],
          ['Pinky', 7],
        ]) {
          const normal = turn(Z, inverse(mul(upper, local.ForeArm, local.Hand)));
          pose[side + 'Hand' + digit + '1'] = rot(normal, a * raising);
        }
      }
    }
    // A delta in the rest-world basis becomes a local quaternion in the original joint frame.
    const result = {};
    for (const [key, d] of Object.entries(pose)) {
      const { w, r } = rig[key];
      result[key] = mul(r, inverse(w), d, w).normalize();
    }
    return result;
  }

  const clips = [];
  function makeClip(name, duration, times, samples) {
    const tracks = [];
    for (const key of Object.keys(samples[0])) {
      const values = new Float32Array(4 * times.length);
      let previous;
      for (let i = 0; i < times.length; i++) {
        const q = samples[i][key];
        if (!(q.lengthSq() > 0.9999) || (previous && Math.abs(q.dot(previous)) < 0.95)) return null;
        if (previous && q.dot(previous) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        q.toArray(values, 4 * i);
        previous = q;
      }
      tracks.push(new QuaternionKeyframeTrack(rig[key].bone.uuid + '.quaternion', times, values));
    }
    return new AnimationClip(name, duration, tracks);
  }
  for (const [name, count] of Object.entries(frames)) {
    const times = Float32Array.from({ length: count + 1 }, (_, i) => i / fps);
    const samples = Array.from(times, (_, i) => evaluate(name, i / count));
    const clip = makeClip(name, count / fps, times, samples);
    if (!clip) return [];
    clips.push(clip);
  }
  if (Array.isArray(customClips))
    for (const asset of customClips.slice(0, 74)) {
      if (!validCapture(asset) || clips.some((c) => c.name === asset.id)) continue;
      const duration = asset.ms / 1000;
      const times = Float32Array.from(asset.frames, (row) => row[0]);
      const samples = asset.frames.map((row) => evaluate(asset.id, row[0] / duration, row));
      const clip = makeClip(asset.id, duration, times, samples);
      if (clip) clips.push(clip);
    }
  return clips;
}
