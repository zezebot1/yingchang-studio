'use strict';
// The first line mirrors node.line for card previews and older project tools.
// An unassigned speaker follows the lead. Named text roles have no avatar.
const DialoguePages = (() => {
  const NARRATOR_COLOR = '#8fa0b5';
  const DEFAULT_COLORS = [
    '#f0dca6',
    '#7dd3fc',
    '#fca5a5',
    '#86efac',
    '#c4b5fd',
    '#fdba74',
    '#f9a8d4',
    '#67e8f9',
    '#fde047',
    '#a5b4fc',
  ];
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const currentProject = () => (typeof project !== 'undefined' ? project : null);
  function defaultColor(name) {
    const clean = (name || '').trim() || '旁白';
    if (clean === '旁白') return NARRATOR_COLOR;
    const list = names();
    const idx = list.indexOf(clean);
    if (idx >= 0) return DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
    let hash = 0;
    for (const ch of clean) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return DEFAULT_COLORS[hash % DEFAULT_COLORS.length];
  }
  function colorOf(name) {
    const clean = (name || '').trim() || '旁白';
    const custom = currentProject()?.roleColors?.[clean];
    if (typeof custom === 'string' && HEX_RE.test(custom)) return custom.toLowerCase();
    return defaultColor(clean);
  }
  function setColor(name, hex) {
    const p = currentProject();
    const clean = (name || '').trim();
    if (!p || !clean || clean.length > 60) return;
    if (!hex) {
      if (p.roleColors) {
        delete p.roleColors[clean];
        if (!Object.keys(p.roleColors).length) delete p.roleColors;
      }
      return;
    }
    if (!HEX_RE.test(hex)) return;
    p.roleColors = { ...(p.roleColors || {}), [clean]: hex.toLowerCase() };
  }
  function nextColor() {
    const used = new Set(Object.values(currentProject()?.roleColors || {}).map((c) => c.toLowerCase()));
    for (const name of names()) used.add(colorOf(name).toLowerCase());
    return DEFAULT_COLORS.find((c) => !used.has(c)) || DEFAULT_COLORS[used.size % DEFAULT_COLORS.length];
  }
  function hexToHsl(hex) {
    const h = HEX_RE.test(hex) ? hex : '#f0dca6';
    const r = parseInt(h.slice(1, 3), 16) / 255;
    const g = parseInt(h.slice(3, 5), 16) / 255;
    const b = parseInt(h.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let hue = 0;
    const l = (max + min) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d !== 0) {
      if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) hue = ((b - r) / d + 2) * 60;
      else hue = ((r - g) / d + 4) * 60;
    }
    return { h: hue, s, l };
  }
  function hslToHex(hue, s, l) {
    const h = ((hue % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    const to = (v) => Math.round(Math.max(0, Math.min(1, v + m)) * 255).toString(16).padStart(2, '0');
    return '#' + to(r) + to(g) + to(b);
  }
  let activePop = null;
  function closeColorWheel() {
    if (!activePop) return;
    activePop.cleanup();
    activePop.el.remove();
    activePop = null;
  }
  function drawWheel(canvas, size) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx2d = canvas.getContext('2d');
    const r = canvas.width / 2;
    const img = ctx2d.createImageData(canvas.width, canvas.height);
    const data = img.data;
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const dx = x - r + 0.5;
        const dy = y - r + 0.5;
        const dist = Math.hypot(dx, dy);
        if (dist > r) continue;
        const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
        const sat = Math.min(1, dist / r);
        // Smooth radial wheel matching red-purple-blue-cyan-green-yellow-orange
        const hex = hslToHex(hue, sat, 0.5 + (1 - sat) * 0.48);
        const i = (y * canvas.width + x) * 4;
        data[i] = parseInt(hex.slice(1, 3), 16);
        data[i + 1] = parseInt(hex.slice(3, 5), 16);
        data[i + 2] = parseInt(hex.slice(5, 7), 16);
        data[i + 3] = dist > r - 1.5 ? Math.round(((r - dist) / 1.5) * 255) : 255;
      }
    }
    ctx2d.putImageData(img, 0, 0);
  }
  function openColorWheel(anchor, { name = '新角色', color = '', onChange, onReset } = {}) {
    if (activePop?.anchor === anchor) {
      closeColorWheel();
      return;
    }
    closeColorWheel();
    const initial = HEX_RE.test(color) ? color.toLowerCase() : colorOf(name);
    let { h, s, l } = hexToHsl(initial);
    l = Math.max(0.32, Math.min(0.9, l));
    const pop = document.createElement('div');
    pop.className = 'ycColorPop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '选择角色颜色');
    const wheelSize = 188;
    pop.innerHTML = `<div class="ycColorHead"><b>${esc(name || '新角色')}</b><span data-yc-hex>${esc(initial.toUpperCase())}</span></div>
      <div class="ycWheelWrap" style="width:${wheelSize}px;height:${wheelSize}px">
        <canvas class="ycWheel" aria-label="色盘：拖动选择颜色"></canvas>
        <i class="ycWheelKnob" aria-hidden="true"></i>
      </div>
      <label class="ycLightRow"><span>明度</span><input type="range" min="32" max="90" value="${Math.round(l * 100)}" data-yc-light></label>
      <div class="ycPresetRow">${DEFAULT_COLORS.slice(0, 8)
        .map((c) => `<button type="button" class="ycPresetDot" data-yc-preset="${c}" style="--pc:${c}" title="${c}" aria-label="预设颜色 ${c}"></button>`)
        .join('')}</div>
      <div class="ycColorPreview"><span data-yc-preview-name>${esc(name || '新角色')}：</span><span>你好，这是台词颜色预览</span></div>
      <div class="ycColorFoot"><button type="button" data-yc-reset>恢复默认</button><button type="button" class="ycColorDone" data-yc-done>完成</button></div>`;
    document.body.append(pop);
    const rect = anchor.getBoundingClientRect();
    const popW = pop.offsetWidth || 240;
    const popH = pop.offsetHeight || 350;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, rect.left + rect.width / 2 - popW / 2));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top = spaceBelow >= popH ? rect.bottom + 8 : Math.max(12, rect.top - popH - 8);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
    const canvas = pop.querySelector('.ycWheel');
    const knob = pop.querySelector('.ycWheelKnob');
    const slider = pop.querySelector('[data-yc-light]');
    const hexOut = pop.querySelector('[data-yc-hex]');
    const previewName = pop.querySelector('[data-yc-preview-name]');
    drawWheel(canvas, wheelSize);
    function sync(emit = true) {
      const hex = hslToHex(h, s, l);
      const rad = ((h - 90) * Math.PI) / 180;
      const dist = s * (wheelSize / 2 - 4);
      knob.style.left = wheelSize / 2 + Math.cos(rad) * dist + 'px';
      knob.style.top = wheelSize / 2 + Math.sin(rad) * dist + 'px';
      knob.style.background = hex;
      slider.value = String(Math.round(l * 100));
      const dark = hslToHex(h, s, 0.32), mid = hslToHex(h, s, 0.56), bright = hslToHex(h, s, 0.9);
      slider.style.background = `linear-gradient(90deg, ${dark}, ${mid}, ${bright})`;
      hexOut.textContent = hex.toUpperCase();
      previewName.style.color = hex;
      if (emit && onChange) onChange(hex);
    }
    function pickAt(ev) {
      const wr = canvas.getBoundingClientRect();
      const dx = ev.clientX - (wr.left + wr.width / 2);
      const dy = ev.clientY - (wr.top + wr.height / 2);
      const r = wr.width / 2;
      s = Math.min(1, Math.hypot(dx, dy) / r);
      h = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
      sync(true);
    }
    let dragging = false;
    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      dragging = true;
      canvas.setPointerCapture?.(ev.pointerId);
      pickAt(ev);
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (dragging) pickAt(ev);
    });
    canvas.addEventListener('pointerup', () => (dragging = false));
    canvas.addEventListener('pointercancel', () => (dragging = false));
    slider.addEventListener('input', () => {
      l = Number(slider.value) / 100;
      sync(true);
    });
    pop.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const preset = ev.target.closest('[data-yc-preset]')?.dataset.ycPreset;
      if (preset) {
        ({ h, s, l } = hexToHsl(preset));
        l = Math.max(0.32, Math.min(0.9, l));
        sync(true);
      } else if (ev.target.closest('[data-yc-reset]')) {
        const def = defaultColor(name);
        ({ h, s, l } = hexToHsl(def));
        l = Math.max(0.32, Math.min(0.9, l));
        if (onReset) onReset();
        else if (onChange) onChange(def);
        sync(false);
      } else if (ev.target.closest('[data-yc-done]')) {
        closeColorWheel();
      }
    });
    const onOutside = (ev) => {
      if (pop.contains(ev.target) || anchor.contains(ev.target)) return;
      closeColorWheel();
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeColorWheel();
      }
    };
    setTimeout(() => document.addEventListener('pointerdown', onOutside, true), 0);
    document.addEventListener('keydown', onKey, true);
    activePop = {
      anchor,
      el: pop,
      cleanup: () => {
        document.removeEventListener('pointerdown', onOutside, true);
        document.removeEventListener('keydown', onKey, true);
      },
    };
    sync(false);
  }
  const names = () => [
    ...new Set(
      (currentProject()?.nodes || []).flatMap((n) =>
        (n.pages || []).filter((p) => p.name && !p.key && p.name !== '旁白').map((p) => p.name),
      ),
    ),
  ];
  function rowRoleName(item) {
    const select = item.querySelector('select');
    const val = select?.value || '';
    if (val === '+') return item.querySelector('[data-role-name]')?.value.trim() || '';
    if (val.startsWith('@')) return val.slice(1);
    if (!val) return currentProject()?.actor || '主角';
    return select.selectedOptions?.[0]?.textContent?.replace(/^跟随主演\s*·\s*/, '') || '主角';
  }
  function row(ctx, p) {
    const named = p.name && !p.key;
    const choices = names();
    if (named && p.name !== '旁白' && !choices.includes(p.name)) choices.push(p.name);
    const preset = named ? '@' + p.name : p.key || '';
    const opt = (value, name) =>
      `<option value="${esc(value)}" ${value === preset ? 'selected' : ''}>${esc(name)}</option>`;
    const initialName = named ? p.name : p.name || currentProject()?.actor || '旁白';
    const initialColor = colorOf(initialName);
    return `<div class="pageRow">
      <div class="pageToolbar"><span class="pageGrip" title="上下拖动调整顺序" aria-hidden="true">⋮⋮</span><span class="pageNum"></span>
        <select data-page-role>${opt('@旁白', '旁白')}${ctx.castOptions(p.key || '').replace(/ selected(?=>)/g, named ? '' : ' selected')}${choices.map((name) => opt('@' + name, name)).join('')}${opt('+', '＋ 新增文字角色')}</select>
        <input data-role-name maxlength="60" placeholder="角色名" aria-label="文字角色名" hidden>
        <button type="button" class="roleColorBtn" data-role-color style="--rc:${esc(initialColor)}" title="选择角色颜色（色盘）" aria-label="选择角色颜色"></button>
        <span class="pageSpace"></span>
        ${[
          ['up', '↑', '上移'],
          ['down', '↓', '下移'],
          ['insert', '＋', '在下方插入'],
          ['remove', '×', '删除'],
        ]
          .map(
            ([id, s, l]) =>
              `<button type="button" data-page-op="${id}" title="${l}" aria-label="${l}">${s}</button>`,
          )
          .join('')}
      </div>
      <textarea data-page-text rows="2" maxlength="1500" placeholder="写下这一页的台词或旁白…">${esc(p.line || '')}</textarea>
    </div>`;
  }
  function html(ctx, n, quick = false, meta = {}) {
    const d = n && SceneDirection.read(n);
    const pages = n?.pages || [{ line: n?.line || '', key: d?.key, name: d?.name }];
    const heading = meta.title || (n?.kind === 'ending' ? '结局与尾声演出' : '分页对白');
    const subhint = meta.hint || (n?.kind === 'ending' ? '按页落幕 · 末页亮出结局卡' : '每句一页 · 点击继续');
    return `<div class="pageBook" ${quick ? 'data-quick-pages' : ''}>
      <div class="pageTitle"><b>${esc(heading)}</b><span data-page-count></span><small>${esc(subhint)}</small></div>
      <div class="pageRows">${pages.map((p) => row(ctx, p)).join('')}</div>
      <div class="pageActions">
        <button type="button" data-page-op="add">${icon('plus', 15)} 添加一幕</button>
        <button type="button" data-page-op="bulkToggle">批量拆分长剧本</button>
      </div>
      <div class="pageBulk" hidden>
        <textarea data-bulk-script rows="4" placeholder="粘贴长对话（每行一句，支持“肖途：…”或“旁白：…”前缀，自动拆分为分页追加到末尾）："></textarea>
        <div class="pageBulkRow"><small>最多 300 页 · Ctrl+Enter 可快速续写下一幕</small><button type="button" data-page-op="bulkApply">拆分并追加到末尾</button></div>
      </div>
    </div>`;
  }
  function bind(root, ctx) {
    const book = root.querySelector('.pageBook');
    if (!book || book.dataset.bound) return;
    book.dataset.bound = '1';
    book.dataset.defaultHint = book.querySelector('.pageTitle small')?.textContent || '每句一页 · 点击继续';
    const list = book.querySelector('.pageRows');
    const quick = book.hasAttribute('data-quick-pages');
    const opening = !!book.closest('.nodeForm');
    const rows = () => [...list.children];
    function update() {
      const all = rows();
      book.querySelector('[data-page-count]').textContent = all.length + ' 页';
      book.querySelector('.pageTitle small').textContent =
        all.length === 1 && !all[0].querySelector('select').value
          ? '添加多句后，玩家可逐页阅读'
          : book.dataset.defaultHint;
      all.forEach((item, i) => {
        const text = item.querySelector('textarea');
        const select = item.querySelector('select');
        const colorBtn = item.querySelector('[data-role-color]');
        const who = rowRoleName(item);
        const swatch = select.value === '+' ? item.dataset.pendingColor || nextColor() : colorOf(who);
        if (colorBtn) {
          colorBtn.style.setProperty('--rc', swatch);
          colorBtn.title = `选择「${who || '新角色'}」的颜色`;
          colorBtn.setAttribute('aria-label', colorBtn.title);
        }
        item.dataset.roleKind =
          select.value === '@旁白' ? 'narrator' : select.value.startsWith('@') || select.value === '+' ? 'char' : 'cast';
        item.querySelector('.pageNum').textContent = String(i + 1).padStart(2, '0');
        select.setAttribute('aria-label', '第 ' + (i + 1) + ' 页角色');
        text.setAttribute('aria-label', '第 ' + (i + 1) + ' 页对白');
        text.toggleAttribute('data-ucline', !quick && !opening && i === 0);
        if (opening) {
          if (i === 0) text.dataset.seed = 'opening';
          else text.removeAttribute('data-seed');
        }
        if (quick) {
          if (i === 0) {
            text.id = 'quickBeatLine';
            text.name = 'nextLine';
          } else {
            text.removeAttribute('name');
            text.removeAttribute('id');
          }
        }
        item.querySelector('[data-page-op=up]').disabled = !i;
        item.querySelector('[data-page-op=down]').disabled = i === all.length - 1;
        item.querySelector('[data-page-op=remove]').disabled = all.length === 1;
      });
    }
    function dirty() {
      book.dispatchEvent(new Event('input', { bubbles: true }));
      book.dispatchEvent(new CustomEvent('castchange', { bubbles: true }));
    }
    function rememberName(input) {
      const name = input.value.trim();
      if (!name) return;
      const item = input.closest('.pageRow');
      if (item?.dataset.pendingColor) {
        setColor(name, item.dataset.pendingColor);
        delete item.dataset.pendingColor;
      }
      for (const select of book.querySelectorAll('select')) {
        if (![...select.options].some((o) => o.value === '@' + name))
          select.add(new Option(name, '@' + name), select.options.length - 1);
      }
      const select = input.parentElement.querySelector('select');
      select.value = '@' + name;
      input.hidden = true;
    }
    book.addEventListener('change', (ev) => {
      if (ev.target.matches('[data-role-name]')) rememberName(ev.target);
      if (ev.target.matches('select')) {
        const item = ev.target.closest('.pageRow');
        const input = item?.querySelector('[data-role-name]');
        if (input) {
          input.hidden = ev.target.value !== '+';
          if (!input.hidden) {
            input.value = '';
            if (item) item.dataset.pendingColor = nextColor();
            input.focus();
          } else if (item) delete item.dataset.pendingColor;
        }
      }
      if (!ev.target.matches('textarea')) {
        update();
        dirty();
      }
    });
    book.addEventListener('click', (ev) => {
      const colorBtn = ev.target.closest('[data-role-color]');
      if (colorBtn) {
        ev.stopPropagation();
        const item = colorBtn.closest('.pageRow');
        const select = item.querySelector('select');
        const isNew = select.value === '+';
        const roleName = rowRoleName(item) || '新角色';
        const startColor = isNew ? item.dataset.pendingColor || nextColor() : colorOf(roleName);
        openColorWheel(colorBtn, {
          name: roleName,
          color: startColor,
          onChange: (hex) => {
            if (isNew && !item.querySelector('[data-role-name]')?.value.trim()) {
              item.dataset.pendingColor = hex;
              colorBtn.style.setProperty('--rc', hex);
            } else {
              const target = rowRoleName(item) || roleName;
              setColor(target, hex);
              if (isNew) item.dataset.pendingColor = hex;
              update();
              dirty();
            }
          },
          onReset: () => {
            const target = rowRoleName(item) || roleName;
            if (isNew && !item.querySelector('[data-role-name]')?.value.trim()) {
              delete item.dataset.pendingColor;
            } else {
              setColor(target, '');
            }
            update();
            dirty();
          },
        });
        return;
      }
      const op = ev.target.closest('[data-page-op]')?.dataset.pageOp;
      if (!op) return;
      ev.stopPropagation();
      if (op === 'bulkToggle') {
        const panel = book.querySelector('.pageBulk');
        panel.hidden = !panel.hidden;
        if (!panel.hidden) panel.querySelector('[data-bulk-script]').focus();
        return;
      }
      if (op === 'bulkApply') {
        const bulkField = book.querySelector('[data-bulk-script]');
        const raw = bulkField.value.trim();
        if (!raw) return;
        const onlyBlank =
          list.children.length === 1 && !list.firstElementChild.querySelector('textarea')?.value.trim();
        const room = onlyBlank ? 300 : Math.max(0, 300 - list.children.length);
        if (!room) {
          if (typeof message === 'function') message('每段对话已达 300 页上限，可再接一个对话节点。');
          return;
        }
        const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, room);
        if (!lines.length) return;
        const parsed = lines.map((item) => {
          const m = /^([^\s:：]{1,24})\s*[:：]\s*(.+)$/.exec(item);
          if (!m) return { line: item.slice(0, 1500), name: '旁白' };
          return { name: m[1], line: m[2].slice(0, 1500) };
        });
        const markup = parsed.map((p) => row(ctx, p)).join('');
        if (onlyBlank) list.innerHTML = markup;
        else list.insertAdjacentHTML('beforeend', markup);
        bulkField.value = '';
        book.querySelector('.pageBulk').hidden = true;
        update();
        dirty();
        list.lastElementChild?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const target = ev.target.closest('.pageRow');
      let focus;
      if (op === 'remove') target.remove();
      else if (op === 'up') list.insertBefore(target, target.previousElementSibling);
      else if (op === 'down') list.insertBefore(target.nextElementSibling, target);
      else {
        if (list.children.length >= 300) return message('每段对话最多 300 页，可再接一个对话节点。');
        const prior = target || list.lastElementChild;
        const item = prior.cloneNode(true);
        const select = item.querySelector('select');
        select.value = prior.querySelector('select').value;
        if (select.value === '+') {
          select.value = '';
          item.querySelector('input').hidden = true;
        }
        focus = item.querySelector('textarea');
        focus.value = focus.defaultValue = '';
        prior.after(item);
      }
      update();
      dirty();
      focus?.focus({ preventScroll: true });
      (focus || target)?.scrollIntoView({ block: 'nearest' });
    });
    book.addEventListener('keydown', (ev) => {
      if (
        (ev.ctrlKey || ev.metaKey) &&
        ev.key === 'Enter' &&
        !ev.isComposing &&
        ev.target.matches('[data-page-text]') &&
        !book.classList.contains('plainLine')
      ) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.target.closest('.pageRow')?.querySelector('[data-page-op=insert]')?.click();
      }
    });
    // dnd-kit-style full-bubble pointer drag-and-drop with:
    // 1) Floating elevated preview overlay following the cursor (unclipped, fixed in body)
    // 2) Live sibling displacement + matching-height dashed landing slot placeholder
    // 3) Edge auto-scroll + smooth drop-landing animation onto the final slot
    let dragState = null;
    const pad2 = (n) => String(n).padStart(2, '0');
    const clearDragDOM = (state, commitMove = false) => {
      if (!state) return;
      if (state.scrollRaf) cancelAnimationFrame(state.scrollRaf);
      document.removeEventListener('keydown', state.onKey, true);
      list.classList.remove('isSorting');
      state.items.forEach((el) => {
        el.classList.remove('isPlaceholder', 'dropBefore', 'dropAfter', 'isDragging');
        el.style.transform = '';
        delete el.dataset.dropHint;
      });
      state.overlay?.remove();
      if (commitMove && state.toIdx !== state.fromIdx) {
        const ref = state.items.filter((_, idx) => idx !== state.fromIdx)[state.toIdx] || null;
        list.insertBefore(state.row, ref);
        update();
        dirty();
        state.row.classList.remove('justDropped');
        void state.row.offsetWidth;
        state.row.classList.add('justDropped');
        setTimeout(() => state.row.classList.remove('justDropped'), 520);
      }
    };
    const buildOverlay = (rowEl, rect, roleColor, roleText, lineText, fromIdx) => {
      const overlay = document.createElement('div');
      overlay.className = 'pageDragOverlay';
      overlay.dataset.roleKind = rowEl.dataset.roleKind || 'char';
      overlay.style.left = rect.left + 'px';
      overlay.style.top = rect.top + 'px';
      overlay.style.width = rect.width + 'px';
      overlay.style.height = rect.height + 'px';
      const safeLine = lineText.trim() || '（空台词）';
      overlay.innerHTML = `<div class="pdoHead">
        <span class="pdoGrip" aria-hidden="true">⋮⋮</span>
        <span class="pdoNum">${pad2(fromIdx + 1)}</span>
        <span class="pdoRole">${esc(roleText)}</span>
        <i class="pdoDot" style="--rc:${esc(roleColor)}"></i>
        <span class="pdoDest" hidden></span>
      </div>
      <div class="pdoText">${esc(safeLine)}</div>`;
      document.body.append(overlay);
      return overlay;
    };
    const applyLayout = (state) => {
      const { items, rects, fromIdx, toIdx, gap } = state;
      const dragSpan = rects[fromIdx].height + gap;
      items.forEach((el, i) => {
        let shift = 0;
        if (i === fromIdx) {
          if (toIdx > fromIdx) {
            for (let k = fromIdx + 1; k <= toIdx; k++) shift += rects[k].height + gap;
          } else if (toIdx < fromIdx) {
            for (let k = toIdx; k < fromIdx; k++) shift -= rects[k].height + gap;
          }
        } else if (toIdx > fromIdx && i > fromIdx && i <= toIdx) {
          shift = -dragSpan;
        } else if (toIdx < fromIdx && i >= toIdx && i < fromIdx) {
          shift = dragSpan;
        }
        el.style.transform = shift ? `translate3d(0, ${Math.round(shift)}px, 0)` : '';
      });
      state.row.dataset.dropHint =
        toIdx === fromIdx
          ? `当前位置 · 第 ${pad2(toIdx + 1)} 页`
          : `松开放在此处 · 第 ${pad2(toIdx + 1)} 页`;
      const dest = state.overlay?.querySelector('.pdoDest');
      if (dest) {
        if (toIdx === fromIdx) {
          dest.hidden = true;
        } else {
          dest.hidden = false;
          dest.textContent = `→ 第 ${pad2(toIdx + 1)} 页`;
        }
      }
      const numEl = state.overlay?.querySelector('.pdoNum');
      if (numEl) numEl.textContent = pad2(toIdx + 1);
    };
    const updatePosition = (state) => {
      const dy = state.lastY - state.startY;
      const dx = state.lastX - state.startX;
      const sway = Math.round(dx * 0.08);
      const tilt = Math.max(-0.85, Math.min(0.85, dx * 0.008));
      state.overlay.style.transform = `translate3d(${sway}px, ${Math.round(dy)}px, 0) scale(1.018) rotate(${tilt.toFixed(2)}deg)`;
      const scrollDelta = list.scrollTop - state.startScrollTop;
      const overlayCenterY = state.startRect.top + state.startRect.height / 2 + dy;
      let nextIdx = 0;
      for (let i = 0; i < state.items.length; i++) {
        if (i === state.fromIdx) continue;
        const r = state.rects[i];
        const midY = r.top - scrollDelta + r.height / 2;
        if (midY < overlayCenterY) nextIdx++;
      }
      if (nextIdx !== state.toIdx) {
        state.toIdx = nextIdx;
        applyLayout(state);
      }
    };
    const stepAutoScroll = (state) => {
      if (!dragState || dragState !== state || !state.active) return;
      const canScroll = list.scrollHeight > list.clientHeight + 2;
      if (canScroll) {
        const lr = list.getBoundingClientRect();
        const edge = 36;
        let v = 0;
        if (state.lastY < lr.top + edge) v = -Math.ceil(((lr.top + edge - state.lastY) / edge) * 9);
        else if (state.lastY > lr.bottom - edge) v = Math.ceil(((state.lastY - (lr.bottom - edge)) / edge) * 9);
        if (v) {
          const prev = list.scrollTop;
          list.scrollTop = Math.max(0, Math.min(list.scrollHeight - list.clientHeight, prev + v));
          if (list.scrollTop !== prev) updatePosition(state);
        }
      }
      state.scrollRaf = requestAnimationFrame(() => stepAutoScroll(state));
    };
    list.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || dragState) return;
      const rowEl = ev.target.closest('.pageRow');
      if (!rowEl || ev.target.closest('button, select, input, textarea')) return;
      const onKey = (kEv) => {
        if (kEv.key === 'Escape' && dragState) {
          kEv.stopPropagation();
          const st = dragState;
          dragState = null;
          clearDragDOM(st, false);
        }
      };
      dragState = {
        row: rowEl,
        id: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        active: false,
        finishing: false,
        items: [],
        rects: [],
        fromIdx: 0,
        toIdx: 0,
        gap: 9,
        startRect: null,
        startScrollTop: 0,
        overlay: null,
        scrollRaf: 0,
        onKey,
      };
      rowEl.setPointerCapture?.(ev.pointerId);
    });
    list.addEventListener('pointermove', (ev) => {
      if (!dragState || dragState.finishing || ev.pointerId !== dragState.id) return;
      dragState.lastX = ev.clientX;
      dragState.lastY = ev.clientY;
      const dy = ev.clientY - dragState.startY;
      const dx = ev.clientX - dragState.startX;
      if (!dragState.active) {
        if (Math.hypot(dx, dy) < 4) return;
        const items = rows();
        const rects = items.map((el) => el.getBoundingClientRect());
        const fromIdx = items.indexOf(dragState.row);
        if (fromIdx < 0) {
          dragState = null;
          return;
        }
        const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 9;
        const sel = dragState.row.querySelector('select');
        const roleText = rowRoleName(dragState.row) || sel?.selectedOptions?.[0]?.textContent || '旁白';
        const roleColor =
          sel?.value === '+' ? dragState.row.dataset.pendingColor || nextColor() : colorOf(roleText);
        const lineText = dragState.row.querySelector('textarea')?.value || '';
        dragState.active = true;
        dragState.items = items;
        dragState.rects = rects;
        dragState.fromIdx = fromIdx;
        dragState.toIdx = fromIdx;
        dragState.gap = gap;
        dragState.startRect = rects[fromIdx];
        dragState.startScrollTop = list.scrollTop;
        dragState.overlay = buildOverlay(dragState.row, rects[fromIdx], roleColor, roleText, lineText, fromIdx);
        list.classList.add('isSorting');
        dragState.row.classList.add('isPlaceholder');
        document.addEventListener('keydown', dragState.onKey, true);
        applyLayout(dragState);
        dragState.scrollRaf = requestAnimationFrame(() => stepAutoScroll(dragState));
      }
      ev.preventDefault();
      updatePosition(dragState);
    });
    const finishDrag = (ev, cancelled = false) => {
      if (!dragState || dragState.finishing || ev.pointerId !== dragState.id) return;
      const state = dragState;
      if (!state.active) {
        dragState = null;
        return;
      }
      state.finishing = true;
      if (state.scrollRaf) {
        cancelAnimationFrame(state.scrollRaf);
        state.scrollRaf = 0;
      }
      const commit = !cancelled && state.toIdx !== state.fromIdx;
      const slotRect = state.row.getBoundingClientRect();
      const targetDx = slotRect.left - state.startRect.left;
      const targetDy = slotRect.top - state.startRect.top;
      const overlay = state.overlay;
      if (overlay && typeof overlay.animate === 'function') {
        const cur = overlay.style.transform || 'translate3d(0,0,0)';
        const anim = overlay.animate(
          [
            { transform: cur, opacity: 1 },
            { transform: `translate3d(${Math.round(targetDx)}px, ${Math.round(targetDy)}px, 0) scale(1) rotate(0deg)`, opacity: 0.96 },
          ],
          { duration: 185, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
        const done = () => {
          if (dragState === state) dragState = null;
          clearDragDOM(state, commit);
        };
        anim.onfinish = done;
        anim.oncancel = done;
      } else {
        dragState = null;
        clearDragDOM(state, commit);
      }
    };
    list.addEventListener('pointerup', (ev) => finishDrag(ev, false));
    list.addEventListener('pointercancel', (ev) => finishDrag(ev, true));
    update();
  }
  function read(root, ctx, strict = true) {
    return [...root.querySelectorAll('.pageRow')].map((item, i) => {
      const select = item.querySelector('select');
      const key = select.value;
      const line = item.querySelector('textarea').value.trim();
      if (strict && !line) throw Error('请填写第 ' + (i + 1) + ' 页对白，或删除这一页。');
      if (!key) return { line };
      if (key === '+' || key.startsWith('@')) {
        const name = key === '+' ? item.querySelector('[data-role-name]').value.trim() : key.slice(1);
        if (strict && !name) throw Error('请填写第 ' + (i + 1) + ' 页的角色名。');
        if (key === '+' && item.dataset.pendingColor) setColor(name, item.dataset.pendingColor);
        return { line, name };
      }
      const role = ctx.roleBy(key);
      if (strict && !role) throw Error('第 ' + (i + 1) + ' 页的角色未加载，请重新选择。');
      return {
        line,
        key,
        name: select.selectedOptions[0].textContent,
        ...(role?.driverId ? { driver: role.driverId } : {}),
      };
    });
  }
  function assign(n, pages) {
    StoryTools.setBranchLine(n, pages[0].line);
    if (pages.length > 1 || pages[0].name) n.pages = pages;
    else delete n.pages;
  }
  return { html, bind, read, assign, colorOf, setColor, nextColor, openColorWheel, closeColorWheel };
})();
