(function () {
  'use strict';

  const DRAFTS = 'drafts',
    HISTORY = 'history',
    KEEP = 30;
  let connection,
    lastSaved = 0;

  function open() {
    if (connection) return connection;
    const pending = new Promise((resolve, reject) => {
      const req = indexedDB.open('yingchang-vault', 1);
      req.onupgradeneeded = () => {
        const draft = req.result.createObjectStore(DRAFTS, { keyPath: 'key' });
        draft.createIndex('recent', ['updatedAt', 'key', 'title']);
        const history = req.result.createObjectStore(HISTORY, { keyPath: ['key', 'revision'] });
        history.createIndex('recent', ['key', 'revision', 'updatedAt', 'title']);
      };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('本机工程库被占用，请关闭其他映场页面后重试。'));
      req.onsuccess = () => {
        const db = req.result;
        if (connection !== pending) {
          db.close();
          return;
        }
        const clear = () => {
          if (connection === pending) connection = null;
        };
        db.onclose = clear;
        db.onversionchange = () => {
          db.close();
          clear();
        };
        resolve(db);
      };
    });
    connection = pending;
    pending.catch(() => {
      if (connection === pending) connection = null;
    });
    return pending;
  }

  function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function transaction(stores, mode, work) {
    const db = await open();
    const tx = db.transaction(stores, mode);
    const complete = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('本机工程库操作已中止。'));
    });
    try {
      const run = async () => work(...stores.map((name) => tx.objectStore(name)));
      const [result] = await Promise.all([run(), complete]);
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* 事务已结束 */
      }
      throw error;
    }
  }

  function snapshot(doc) {
    if (typeof doc?.key !== 'string') throw new TypeError('本机工程缺少字符串编号。');
    const updatedAt = (lastSaved = Math.max(Date.now(), lastSaved + 1));
    const title = String(doc.project?.title ?? '');
    return { key: doc.key, updatedAt, title, doc: { ...structuredClone(doc), updatedAt } };
  }

  // 列表只读取索引，避免把所有版本的剧本原文同时载入内存。
  function metadata(store, range, unpack) {
    return new Promise((resolve, reject) => {
      const rows = [];
      const cursor = store.index('recent').openKeyCursor(range, 'prev');
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) {
          resolve(rows);
          return;
        }
        rows.push(unpack(entry.key));
        entry.continue();
      };
    });
  }
  const scope = (key) => IDBKeyRange.bound([key, 0], [key, Number.MAX_SAFE_INTEGER]);
  const revisions = (store, key) =>
    metadata(store, scope(key), ([, revision, updatedAt, title]) => ({ revision, updatedAt, title }));

  async function save(doc) {
    const row = snapshot(doc);
    await transaction([DRAFTS], 'readwrite', (store) => request(store.put(row)));
    return row.doc;
  }
  function load(key) {
    return transaction([DRAFTS], 'readonly', async (store) => (await request(store.get(key)))?.doc ?? null);
  }
  function list() {
    return transaction([DRAFTS], 'readonly', (store) =>
      metadata(store, null, ([updatedAt, key, title]) => ({ key, title, updatedAt })),
    );
  }
  function remove(key) {
    return transaction([DRAFTS, HISTORY], 'readwrite', async (drafts, history) => {
      await Promise.all([request(drafts.delete(key)), request(history.delete(scope(key)))]);
    });
  }
  async function checkpoint(doc) {
    const row = snapshot(doc);
    return transaction([HISTORY], 'readwrite', async (store) => {
      const prior = await revisions(store, row.key);
      // 本机版本号与 doc.revision 中的服务器版本号相互独立。
      row.revision = (prior[0]?.revision || 0) + 1;
      await request(store.add(row));
      if (prior.length >= KEEP) {
        await request(store.delete(IDBKeyRange.bound([row.key, 0], [row.key, prior[KEEP - 1].revision])));
      }
      return row.revision;
    });
  }
  function versions(key) {
    return transaction([HISTORY], 'readonly', (store) => revisions(store, key));
  }
  function version(key, revision) {
    return transaction(
      [HISTORY],
      'readonly',
      async (store) => (await request(store.get([key, revision])))?.doc ?? null,
    );
  }

  const failure = (status, message) => Object.assign(new Error(message), { status });
  async function api(path, method = 'GET', data = undefined) {
    if (!/^https?:$/.test(location.protocol)) throw failure(0, '请通过本地服务地址打开映场，再使用此功能。');
    if (typeof path !== 'string' || !path.startsWith('/api/')) throw failure(0, '工作台接口路径不正确。');
    const url = new URL(path, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) {
      throw failure(0, '只支持当前工作台的接口。');
    }
    const headers = { Accept: 'application/json', 'X-Ying-Client': 'studio' };
    let body;
    if (data !== undefined) {
      headers['Content-Type'] = 'application/json';
      try {
        body = JSON.stringify(data);
      } catch {
        throw failure(0, '请求内容无法转换为 JSON。');
      }
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal,
        mode: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw failure(response.status, '本地服务没有返回有效的 JSON 数据。');
      }
      if (!response.ok) {
        const reason = typeof result?.error === 'string' && result.error.trim();
        throw failure(response.status, reason || '本地服务请求失败，请稍后重试。');
      }
      return result;
    } catch (error) {
      if (controller.signal.aborted) throw failure(408, '请求超过 12 秒，请确认本地服务状态。');
      if (typeof error.status === 'number') throw error;
      throw failure(0, '无法连接本地服务，请确认服务正在运行。');
    } finally {
      clearTimeout(timeout);
    }
  }

  window.Vault = { save, load, list, remove, checkpoint, versions, version, api };
})();
