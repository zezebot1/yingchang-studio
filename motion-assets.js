// Browser-only local tracking. A capture contains time and relative head angles,
// never face landmarks, video frames, audio, URLs or rig-specific bindings.
(function (root) {
  'use strict';
  const missing =
    '本机动作识别组件未就绪。请从本机服务打开工作台并检查 motion 资源，也可以将视频保存为动作样片。';
  const unclear = '没有持续识别到清晰的单人脸部。请用固定机位拍摄正面近景，或将视频保存为动作样片。';
  const invalid = '无法解码视频。请选择浏览器能播放的 MP4 等视频文件。';
  const fps = 15;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (x) => x * x * (3 - 2 * x);
  const round = (n) => Math.round(n * 100) / 100;
  function check(signal) {
    if (signal?.aborted) throw new DOMException('已取消动作提取。', 'AbortError');
  }

  // Median filtering catches single-frame jumps. Only interpolate short gaps;
  // longer occlusions could link two different people or camera angles.
  function capture(samples, ms, id) {
    const n = samples.length;
    let last = -1,
      valid = 0;
    for (let i = 0; i < n; i++)
      if (samples[i]) {
        if (i - last - 1 > (last < 0 ? 2 : 5)) throw Error(unclear);
        valid++;
        for (let j = last + 1; j < i; j++) {
          const a = (j - last) / (i - last);
          samples[j] = last < 0 ? samples[i] : samples[last].map((v, k) => v + (samples[i][k] - v) * a);
        }
        last = i;
      }
    if (valid < Math.max(6, n * 0.75) || n - last - 1 > 3) throw Error(unclear);
    for (let i = last + 1; i < n; i++) samples[i] = samples[last];
    const adjacent = (array, i) => array[clamp(i, 0, n - 1)];
    const median = samples.map((row, i) =>
      row.map((b, k) => {
        const a = adjacent(samples, i - 1)[k],
          c = adjacent(samples, i + 1)[k];
        return a + b + c - Math.max(a, b, c) - Math.min(a, b, c);
      }),
    );
    const filtered = median.map((row, i) =>
      row.map((v, k) => (adjacent(median, i - 1)[k] + v * 2 + adjacent(median, i + 1)[k]) / 4),
    );
    const neutral = filtered[0].map((v, k) => (2 * v + filtered[1][k]) / 3);
    const limits = [40, 58, 30];
    const duration = ms / 1000;
    const fade = Math.min(0.22, duration * 0.22);
    const frames = filtered.map((row, i) => {
      const t = Math.round((ms * i) / (n - 1)) / 1000;
      // Ease in/out relative to the initial orientation so every motion can
      // return to the character's resting pose without a one-frame jump.
      const blend = smooth(clamp(Math.min(t, duration - t) / fade, 0, 1));
      const angles = row.map((v, k) => round(clamp(v - neutral[k], -limits[k], limits[k]) * blend) || 0);
      return [t, ...angles];
    });
    if (!frames.some(([, x, y, z]) => Math.hypot(x, y, z) >= 2.5))
      throw Error('未测到明显的头部转动。请录制幅度更清楚的点头、摇头或侧看，也可保存为样片。');
    return { v: 1, id, ms, frames, method: 'face', coverage: round(valid / n) };
  }

  function orientation(result) {
    const detections = result.faceLandmarks;
    if (detections?.length > 1) throw Error('画面中有多张脸。请裁剪为单人近景后重试。');
    const m = result.facialTransformationMatrixes?.[0]?.data;
    if (!detections?.length || !m || m.length !== 16 || !m.every(Number.isFinite)) return null;
    // MediaPipe supplies a column-major rigid transform in right-handed camera
    // coordinates. Decompose Y-X-Z and remove the initial camera offset later.
    const pitch = Math.asin(clamp(-m[9], -1, 1));
    const yaw = Math.atan2(m[8], m[10]);
    const roll = Math.atan2(m[1], m[5]);
    const angles = [pitch, yaw, roll].map((x) => (x * 180) / Math.PI);
    if (Math.abs(angles[0]) > 70 || Math.abs(angles[1]) > 76 || Math.abs(angles[2]) > 60) return null;
    return angles;
  }

  function event(video, type, signal, begin) {
    check(signal);
    return new Promise((resolve, reject) => {
      const finish = (err) => {
        clearTimeout(timer);
        video.removeEventListener(type, done);
        video.removeEventListener('error', failed);
        signal?.removeEventListener('abort', abort);
        if (err) reject(err);
        else resolve();
      };
      const done = () => finish(),
        failed = () => finish(Error(invalid));
      const abort = () => finish(new DOMException('已取消动作提取。', 'AbortError'));
      const timer = setTimeout(failed, 12000);
      video.addEventListener(type, done);
      video.addEventListener('error', failed);
      signal?.addEventListener('abort', abort, { once: true });
      try {
        begin();
      } catch {
        failed();
      }
    });
  }

  async function loadTracker(signal) {
    if (!/^https?:$/.test(location.protocol) || !globalThis.crypto?.subtle) throw Error(missing);
    try {
      // Fixed same-origin assets only. No CDN, remote inference or model upload.
      const { FaceLandmarker, FilesetResolver } = await import('/motion/vision_bundle.mjs');
      const wasm = await FilesetResolver.forVisionTasks('/motion/wasm');
      check(signal);
      return await FaceLandmarker.createFromOptions(wasm, {
        baseOptions: { delegate: 'CPU', modelAssetPath: '/motion/face_landmarker.task' },
        runningMode: 'VIDEO',
        numFaces: 2,
        outputFacialTransformationMatrixes: true,
        minFaceDetectionConfidence: 0.45,
        minFacePresenceConfidence: 0.45,
      });
    } catch {
      check(signal);
      throw Error(missing);
    }
  }
  async function run(file, { signal, onProgress = () => {} } = {}) {
    check(signal);
    if (!(file instanceof Blob) || file.size === 0 || file.size > 64 * 1024 * 1024)
      throw Error('请选择 64 MB 以内的视频文件。');
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);
    let tracker;
    try {
      onProgress(0);
      await event(video, 'loadeddata', signal, () => {
        video.src = url;
      });
      const ms = Math.round(video.duration * 1000);
      if (!Number.isFinite(ms) || ms < 500 || ms > 12000)
        throw Error('请将动作视频裁剪至 0.5 至 12 秒，再提取头部动作。');
      if (!video.videoWidth || !video.videoHeight) throw Error(invalid);
      onProgress(0.03);
      tracker = await loadTracker(signal);
      check(signal);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
      const id =
        'capture_' + Array.from(digest.subarray(0, 10), (v) => v.toString(16).padStart(2, '0')).join('');
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw Error('此浏览器不能读取视频帧，请使用桌面版 Chrome 或 Edge。');
      const count = Math.ceil((ms * fps) / 1000);
      const samples = [];
      for (let i = 0; i <= count; i++) {
        check(signal);
        const stamp = Math.round((ms * i) / count);
        if (i)
          await event(video, 'seeked', signal, () => {
            video.currentTime = Math.min(stamp / 1000, video.duration - 0.003);
          });
        let result;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          result = tracker.detectForVideo(canvas, stamp);
        } catch {
          throw Error('本机未能分析视频帧，请换用清晰的单人 MP4，或将视频保存为样片。');
        }
        samples.push(orientation(result));
        onProgress(0.1 + (0.88 * i) / count);
      }
      check(signal);
      const asset = capture(samples, ms, id);
      onProgress(1);
      return asset;
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      tracker?.close();
    }
  }
  // The WASM loader briefly uses shared global state. Serialize import jobs.
  let pending = Promise.resolve();
  function fromVideo(file, options = {}) {
    const result = pending.then(() => run(file, options));
    pending = result.catch(() => {});
    return result;
  }
  root.MotionAssets = { fromVideo };
})(window);
