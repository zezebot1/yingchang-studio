// Project snapshots contain only videoId and videoName. A single local Blob
// serves every scene, revision and player tab that references the same clip.
(function () {
  'use strict';

  const store = 'clips';
  const pending = new WeakMap();
  const offlineLimit = 80000000;
  const invalid = '此视频无法解码，请选择能在本机播放的 MP4 或 WebM 文件。';
  const missing = '当前浏览器中没有这个视频，请在视频节点重新选择原文件。';
  let connection;

  function open() {
    if (connection) return connection;
    const ready = new Promise((resolve, reject) => {
      const req = indexedDB.open('yingchang-videos', 1);
      req.onupgradeneeded = () => req.result.createObjectStore(store);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(Error('本机视频库被占用，请关闭其他映场页面再试。'));
      req.onsuccess = () => {
        const db = req.result;
        if (connection !== ready) return db.close();
        const clear = () => {
          if (connection === ready) connection = null;
        };
        db.onclose = clear;
        db.onversionchange = () => {
          db.close();
          clear();
        };
        resolve(db);
      };
    });
    connection = ready;
    ready.catch(() => {
      if (connection === ready) connection = null;
    });
    return ready;
  }

  async function access(id, blob, signal) {
    const db = await open();
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, blob ? 'readwrite' : 'readonly');
      const clips = tx.objectStore(store);
      const req = blob ? clips.put(blob, id) : clips.get(id);
      const cancel = () => {
        try {
          tx.abort();
        } catch {
          // The commit has already finished.
        }
      };
      signal?.addEventListener('abort', cancel, { once: true });
      tx.oncomplete = () => {
        signal?.removeEventListener('abort', cancel);
        resolve(req.result);
      };
      tx.onabort = () => {
        signal?.removeEventListener('abort', cancel);
        reject(signal?.reason || tx.error || Error('本机视频库操作中止。'));
      };
    });
  }

  // Bound peak memory even when the input is a long film. Each digest
  // incorporates the previous digest and one fixed-size chunk.
  async function contentId(blob, signal) {
    let digest = new Uint8Array(32);
    if (crypto.subtle) {
      const chunk = 4 * 1024 * 1024;
      for (let i = 0; i < blob.size; i += chunk) {
        signal?.throwIfAborted();
        const bytes = await new Blob([digest, blob.slice(i, i + chunk)]).arrayBuffer();
        digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      }
    } else {
      // Non-secure LAN origins lack SubtleCrypto. Preserve the clip with
      // a unique reference even though repeat imports cannot be deduplicated.
      crypto.getRandomValues(digest);
    }
    return 'vid_' + Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function bind(video, blob) {
    video.autoplay = false;
    video.controls = false;
    video.muted = video.defaultMuted = true;
    video.volume = 0;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    video.preload = 'auto';
    const url = URL.createObjectURL(blob);
    video.src = url;
    return () => {
      if (video.getAttribute('src') === url) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      URL.revokeObjectURL(url);
    };
  }

  async function playable(file, signal) {
    if (!(file instanceof Blob) || !file.size) throw Error('请选择一个非空视频文件。');
    const signature = await file.slice(0, 12).arrayBuffer();
    signal?.throwIfAborted();
    const bytes = new DataView(signature);
    let type;
    if (bytes.byteLength >= 8 && bytes.getUint32(0) === 0x1a45dfa3) type = 'video/webm';
    else if (bytes.byteLength >= 8 && bytes.getUint32(4) === 0x66747970) type = 'video/mp4';
    else throw Error(invalid);
    const blob = file.slice(0, file.size, type);
    const preview = document.createElement('video');
    const release = bind(preview, blob);
    let cancel, timer;
    try {
      // Verify the first decoded frame rather than trusting a filename,
      // MIME type or container header. No playback or network is required.
      await new Promise((resolve, reject) => {
        cancel = () => reject(signal.reason);
        signal?.addEventListener('abort', cancel, { once: true });
        preview.onloadeddata = () =>
          preview.videoWidth && preview.videoHeight ? resolve() : reject(Error(invalid));
        preview.onerror = () => reject(Error(invalid));
        timer = setTimeout(() => reject(Error('读取视频超时，请检查文件后重试。')), 20000);
      });
      return blob;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      preview.onloadeddata = preview.onerror = null;
      release();
    }
  }

  async function save(file, signal) {
    signal?.throwIfAborted();
    const blob = await playable(file, signal);
    const videoId = await contentId(blob, signal);
    const videoName = Array.from(file.name?.trim() || '视频.' + blob.type.slice(6)).slice(0, 180).join('');
    try {
      await access(videoId, blob, signal);
    } catch (error) {
      signal?.throwIfAborted();
      if (error.name === 'QuotaExceededError') throw Error('本机视频库空间不足，请释放磁盘空间后再试。');
      throw Error('视频未保存，请检查浏览器是否允许本站使用本机存储。');
    }
    return { videoId, videoName };
  }

  async function get(videoId) {
    if (typeof videoId !== 'string' || !/^vid_[0-9a-f]{64}$/.test(videoId)) throw Error(missing);
    const blob = await access(videoId);
    if (!(blob instanceof Blob) || !['video/mp4', 'video/webm'].includes(blob.type)) throw Error(missing);
    return blob;
  }

  async function attach(video, videoId, signal) {
    signal?.throwIfAborted();
    pending.get(video)?.();
    let unbind;
    const release = () => {
      if (pending.get(video) !== release) return;
      pending.delete(video);
      signal?.removeEventListener('abort', release);
      unbind?.();
    };
    pending.set(video, release);
    signal?.addEventListener('abort', release, { once: true });
    try {
      const blob = await get(videoId);
      signal?.throwIfAborted();
      if (pending.get(video) !== release) throw new DOMException('已切换视频', 'AbortError');
      unbind = bind(video, blob);
      return release;
    } catch (error) {
      release();
      throw error;
    }
  }

  function dataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('无法读取视频原文件，请在节点中重新选择。'));
      reader.readAsDataURL(blob);
    });
  }

  // Only the standalone player embeds files. Resolve sizes first so an
  // oversized export can be rejected before allocating base64 strings.
  async function exportVideos(project, usedBytes = 0) {
    const files = new Map();
    for (const n of project.nodes) {
      if (n.kind !== 'video' || files.has(n.videoId)) continue;
      const blob = await get(n.videoId).catch((error) => {
        throw Error('「' + n.name + '」' + error.message);
      });
      usedBytes += blob.size;
      if (usedBytes > offlineLimit) throw Error('离线试玩页可嵌入的视频合计不超过 80 MB，请缩小素材后再导出。');
      files.set(n.videoId, blob);
    }
    const videos = Object.create(null);
    for (const [id, blob] of files) videos[id] = await dataURL(blob);
    return videos;
  }

  window.VideoLibrary = { save, get, attach, exportVideos };
})();
