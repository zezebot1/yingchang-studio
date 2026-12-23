// Shared by the browser and the local service. Rebuild a portable canvas
// from known fields only. The live book, chat and asset database stay intact.
(function () {
  'use strict';
  const isRecord = (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === null || Object.getPrototypeOf(proto) === null;
  };
  const read = (obj, key) => Object.getOwnPropertyDescriptor(obj, key)?.value;
  const assetKey = (key) =>
    typeof key === 'string' && /^(?:yc_lan_tripo|av_[A-Za-z0-9_-]{1,128})$/.test(key) ? key : '';
  const captureId = (id) => typeof id === 'string' && /^capture_[A-Za-z0-9_-]{1,48}$/.test(id);

  // The UI escapes all text at render time. Also prevent tag delimiters from
  // escaping a JSON script block if an archive is embedded in a document.
  function text(value, limit, multiline = false) {
    if (typeof value !== 'string') return '';
    const s = value
      .slice(0, limit)
      .replace(/[\uD800-\uDBFF]$/, '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/<(?=[a-z!/?])/gi, '＜')
      .replace(/data:(?:image|audio|video|application)\/[^\s]+/gi, '');
    return multiline ? s : s.replace(/[\t\r\n]+/g, ' ').trim();
  }

  function actionIds(input) {
    const ids = new Set();
    if (Array.isArray(input)) {
      for (let i = 0; i < Math.min(input.length, 2000); i++) {
        const id = read(input, i);
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,300}$/.test(id)) continue;
        if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
        if (!id.startsWith('capture_') || captureId(id)) ids.add(id);
      }
    }
    return [...ids];
  }

  function validOrder(value) {
    if (!Array.isArray(value) || (value.length !== 5 && value.length !== 6)) return;
    const order = Array.from({ length: value.length }, (_, i) => read(value, i));
    if (order.at(-1) !== 4 || new Set(order).size !== order.length) return;
    if (order.every((i) => Number.isInteger(i) && i >= 0 && i < order.length)) return order;
  }

  // Mirror auto-gestures.mjs validCapture. Copy only time and head rotations.
  function capture(input) {
    if (!isRecord(input) || read(input, 'v') !== 1) return;
    const id = read(input, 'id'),
      ms = read(input, 'ms'),
      rows = read(input, 'frames');
    if (
      !captureId(id) ||
      !Number.isInteger(ms) ||
      ms < 500 ||
      ms > 12000 ||
      !Array.isArray(rows) ||
      rows.length < 3 ||
      rows.length > 241
    )
      return;
    const frames = [];
    let last = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = read(rows, i);
      if (!Array.isArray(row) || row.length !== 4) return;
      const frame = [read(row, 0), read(row, 1), read(row, 2), read(row, 3)];
      const [time, pitch, yaw, roll] = frame;
      if (
        !frame.every(Number.isFinite) ||
        time <= last ||
        Math.abs(pitch) > 45 ||
        Math.abs(yaw) > 65 ||
        Math.abs(roll) > 35
      )
        return;
      if (i === 0 && time !== 0) return;
      if ((i === 0 || i === rows.length - 1) && (pitch || yaw || roll)) return;
      last = time;
      frames.push(frame);
    }
    if (Math.abs(last - ms / 1000) >= 0.00001) return;
    return { v: 1, id, ms, frames, label: text(read(input, 'label'), 60) || '自定义动作' };
  }

  function clean(flow) {
    if (!isRecord(flow)) return null;
    const get = (k) => read(flow, k);
    const order = validOrder(get('order'));
    const src = get('board');
    let board;
    if (isRecord(src) && Array.isArray(read(src, 'open'))) {
      const open = read(src, 'open'),
        ids = actionIds(open);
      if (read(open, 0) === '') ids.unshift('');
      board = { open: ids, focus: actionIds([read(src, 'focus')])[0] || '', fit: true };
      const frames = read(src, 'frames');
      if (Array.isArray(frames)) {
        const valid = [];
        for (const record of frames.slice(0, 100)) {
          if (!isRecord(record)) continue;
          const id = actionIds([read(record, 'id')])[0],
            x = read(record, 'x'),
            y = read(record, 'y');
          if (id && [x, y].every((v) => Number.isFinite(v) && Math.abs(v) <= 50000)) valid.push({ id, x, y });
        }
        if (valid.length) board.frames = valid;
      }
      if (read(src, 'compact') === true) board.compact = true;
      if (read(src, 'dagLayout') === true) board.dagLayout = true;
      if (read(src, 'minimap') === true) board.minimap = true;
      const rawShots = read(src, 'shots');
      if (isRecord(rawShots)) {
        const validShots = {};
        let count = 0;
        for (const id of actionIds(Object.keys(rawShots)).slice(0, 1000)) {
          const preset = read(rawShots, id);
          if (['closeup', 'medium', 'wide', 'orbit'].includes(preset)) {
            validShots[id] = preset;
            count++;
          }
        }
        if (count) board.shots = validShots;
      }
      const places = read(src, 'places');
      if (Array.isArray(places)) {
        const valid = [];
        for (let i = 0; i < Math.min(1000, places.length); i++) {
          const point = read(places, i);
          if (!isRecord(point)) continue;
          const id = actionIds([read(point, 'id')])[0],
            x = read(point, 'x'),
            y = read(point, 'y');
          if (
            id &&
            Number.isFinite(x) &&
            x >= 16 &&
            x <= 50000 &&
            Number.isFinite(y) &&
            y >= 58 &&
            y <= 50000
          )
            valid.push({ id, x, y });
        }
        if (valid.length) board.places = valid;
      }
      for (const key of ['refsOff', 'prodOff', 'storyOff', 'detail']) board[key] = read(src, key) === true;
    }
    const direction = [];
    const data = get('direction');
    const scenes = new Set();
    if (Array.isArray(data))
      for (let i = 0; i < Math.min(1000, data.length); i++) {
        const row = read(data, i);
        if (!isRecord(row)) continue;
        const id = actionIds([read(row, 'id')])[0];
        if (!id || scenes.has(id)) continue;
        const key = assetKey(read(row, 'key'));
        const moves = actionIds(read(row, 'moves')).slice(0, 80);
        if (!key && !moves.length) continue;
        scenes.add(id);
        const driver = actionIds([read(row, 'driver')])[0] || '';
        direction.push({
          id,
          key,
          driver: key ? driver : '',
          name: key ? text(read(row, 'name'), 80) : '',
          moves,
        });
      }
    const n = get('step');
    let step = Number.isInteger(n) && n >= 0 && n <= 5 ? n : 0;
    if (step === 5 && !order?.includes(5)) step = 2;
    const notes = [],
      layout = {},
      custom = [];
    const rawNotes = get('notes'),
      rawLayout = get('layout'),
      rawCustom = get('custom');
    if (Array.isArray(rawNotes)) {
      for (let i = 0; i < Math.min(rawNotes.length, 100); i++)
        notes.push(text(read(rawNotes, i), 2000, true));
    }
    // Step indices 0..5 are stable even when the displayed order changes.
    // Note indices begin at 6. Never spread arbitrary keys into CSS positions.
    if (isRecord(rawLayout)) {
      for (let i = 0; i < 6 + notes.length; i++) {
        const pos = read(rawLayout, i);
        if (!isRecord(pos)) continue;
        const x = read(pos, 'x'),
          y = read(pos, 'y');
        if ([x, y].every((c) => Number.isFinite(c) && Math.abs(c) <= 1000000)) {
          layout[i] = { x, y };
          if (i >= 6) {
            const chapterId = actionIds([read(pos, 'chapterId')])[0];
            const frameX = read(pos, 'frameX'),
              frameY = read(pos, 'frameY');
            if (chapterId && [frameX, frameY].every((c) => Number.isFinite(c) && Math.abs(c) <= 1000000))
              layout[i] = { x, y, chapterId, frameX, frameY };
          }
        }
      }
    }
    if (Array.isArray(rawCustom)) {
      const seen = new Set();
      for (let i = 0; i < Math.min(rawCustom.length, 74); i++) {
        const track = capture(read(rawCustom, i));
        if (track && !seen.has(track.id)) {
          seen.add(track.id);
          custom.push(track);
        }
      }
    }
    return {
      step,
      ...(order ? { order } : {}),
      ...(direction.length ? { direction } : {}),
      ...(get('space') === 'roles' || get('space') === 'story' ? { space: get('space') } : {}),
      ...(board ? { board } : {}),
      layout,
      notes,
      story: get('story') === true,
      name: text(get('name'), 80),
      asset: assetKey(get('asset')),
      selected: actionIds(get('selected')),
      custom,
      managed: actionIds(get('managed')),
      autoPicked: assetKey(get('autoPicked')),
      history: [],
      source: '',
      photo: '',
    };
  }
  const api = { clean };
  if (typeof window !== 'undefined') window.WorkflowPack = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
