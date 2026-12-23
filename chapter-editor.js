'use strict';
function createChapterEditor({ ctx, state, redraw, scene, wire, openRule }) {
  const { e, save, area } = ctx;
  const chapter = (id) => project.chapters?.find((c) => c.id === id);
  const option = (value, name, selected) =>
    `<option value="${e(value)}" ${value === selected ? 'selected' : ''}>${e(name)}</option>`;
  const routeText = (r) =>
    [
      r.requires && '到过「' + scene(r.requires)?.name + '」',
      r.gate && labelOf(r.gate.key) + ' ≥ ' + r.gate.min,
    ]
      .filter(Boolean)
      .join(' 且 ') || '默认去向';
  const targets = (skip, selected) =>
    project.chapters
      .filter((c) => c.id !== skip)
      .map((c) => option(c.id, c.title, selected))
      .join('');
  const nameOf = (n) => (chapter(n.chapterId)?.title || '故事') + ' / ' + n.name;
  function update(p, fit = false, after) {
    ctx.commit(ChapterFlow.markDraft(p), Math.max(0, active));
    if (after) after(state());
    redraw(fit);
    save();
  }
  function safe(fn) {
    try {
      fn();
    } catch (err) {
      if (dialog.open) showError(err.message);
      else message(err.message);
    }
  }
  function add() {
    const p = copy(project);
    setSeason(p);
    const id = uid();
    let k = p.chapters.length + 1;
    while (p.chapters.some((c) => c.title === '第 ' + k + ' 章')) k++;
    p.chapters.push({ id, title: '第 ' + k + ' 章', goal: '' });
    update(p, true, (s) => {
      if (s.open.includes('') && !project.chapters.some((c) => !c.id))
        s.open = s.open.map((v) => v || p.chapters[0].id);
      s.open.push(id);
      s.selectedChapter = id;
    });
    const item = ctx.q('[data-cframe="' + id + '"] .uhead');
    if (area.clientWidth < 716 && item) item.scrollIntoView({ block: 'nearest' });
    message(ctx.q('.sdHere') ? '已添加空章节，点击章名旁的铅笔改名' : '已添加空章节，双击章名可改名');
  }
  function rename(id) {
    if (!id) {
      const p = copy(project);
      setSeason(p);
      update(p, false, (s) => {
        s.open = [p.chapters[0].id];
      });
      id = p.chapters[0].id;
    }
    const c = chapter(id),
      deskTitle = ctx.q('.sdHere'),
      head =
        deskTitle?.offsetWidth && deskTitle.closest('.sdLocal') && state().selectedChapter === id
          ? deskTitle
          : ctx.q('[data-cframe="' + id + '"] .titleGrip');
    if (!c || !head || head.querySelector('input')) return;
    const title = head.querySelector('b,strong'),
      input = document.createElement('input');
    input.value = c.title;
    input.maxLength = 300;
    input.className = 'chapterTitleInput';
    input.setAttribute('aria-label', '章节名称');
    title.replaceWith(input);
    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      const value = input.value.trim();
      if (!commit || !value || value === c.title) {
        input.replaceWith(title);
        return;
      }
      const p = copy(project);
      p.chapters.find((ch) => ch.id === id).title = value;
      safe(() => update(p));
    };
    for (const event of ['click', 'dblclick', 'pointerdown'])
      input.addEventListener(event, (ev) => ev.stopPropagation());
    input.onkeydown = (ev) => {
      ev.stopPropagation();
      if (!ev.isComposing && ['Enter', 'Escape'].includes(ev.key)) {
        ev.preventDefault();
        finish(ev.key === 'Enter');
      }
    };
    input.onblur = () => finish(true);
    input.focus();
    input.select();
  }
  function link(from, to) {
    if (!chapter(from) || !chapter(to) || from === to) return message('请把章出口拖到另一个章节的入口。');
    if (chapter(from).routes?.length) return editRoute(from, '', to);
    const p = copy(project);
    p.chapters.find((c) => c.id === from).routes = [{ id: uid(), to }];
    update(p);
    message('已连接到「' + chapter(to).title + '」，可在「去向」设置条件');
  }
  function editRoute(from, id = '', to = '') {
    const c = chapter(from);
    if (project.chapters.length < 2) return message('先添加一个目标章节。');
    const current = (c.routes || []).find((r) => r.id === id) || {};
    const exists = c.routes?.find((r) => r.id !== id && !ChapterFlow.guarded(r));
    const dest = to || current.to || project.chapters.find((o) => o.id !== from)?.id;
    const seen = project.nodes.filter(
      (n) =>
        !ChapterFlow.explicitEnd(n) &&
        (!n.ending || n.chapterId === from || chapter(n.chapterId)?.routes?.length),
    );
    const vars = project.variables || [];
    form(
      id ? '编辑章节去向' : '添加章节去向',
      `<div class="chapterSheet">
        <div class="ruleFrom">${e(c.title)} ${icon('arrow', 16)} <select aria-label="目标章节" name="to">${targets(from, dest)}</select></div>
        <label>到过节点<select name="requires">${option('', '不限', current.requires)}${seen.map((n) => option(n.id, nameOf(n), current.requires)).join('')}</select></label>
        <div class="gatePair"><label>变量<select name="gateKey">${option('', '不限', current.gate?.key)}${vars.map((v) => option(v.id, v.name, current.gate?.key)).join('')}${option('+new', '＋ 新建变量')}</select></label>
        <label>至少达到<input type="number" name="min" min="0" max="10" value="${current.gate?.min ?? 1}"></label></div>
        <div class="gatePair" data-new-var hidden><label>新变量名称<input maxlength="80" name="stateName" placeholder="如 勇气"></label><label>初始值<input type="number" min="0" max="10" name="stateInitial" value="0"></label></div>
        <small>${exists ? '已设默认去向，请至少选一个条件。' : '留空作为默认去向。'} 两个条件同时填写时，需全部满足。多条规则从上往下判断。</small>
      </div>`,
      (v) =>
        safe(() => {
          const p = copy(project),
            dest = p.chapters.find((o) => o.id === from);
          const rules = (dest.routes || []).filter((r) => r.id !== id);
          const r = { id: id || uid(), to: v.to };
          if (v.requires) r.requires = v.requires;
          if (v.gateKey) {
            let key = v.gateKey;
            if (key === '+new') {
              if (!v.stateName || !v.stateInitial) throw Error('请填写新变量的名称和初始值。');
              if (vars.some((o) => o.name === v.stateName)) throw Error('变量名已存在。');
              key = uid();
              (p.variables ??= []).push({ id: key, name: v.stateName, initial: Number(v.stateInitial) });
            }
            if (!v.min) throw Error('请填写变量门槛。');
            r.gate = { key, min: Number(v.min) };
          }
          if (!ChapterFlow.guarded(r) && exists) throw Error('已有默认去向，请选择到访节点或变量门槛。');
          if (
            rules.some(
              (a) => a.requires === r.requires && a.gate?.key === r.gate?.key && a.gate?.min === r.gate?.min,
            )
          )
            throw Error('相同条件已对应另一条规则，请修改原规则或选择不同条件。');
          const idx = id ? (c.routes || []).findIndex((o) => o.id === id) : -1;
          rules.splice(idx < 0 ? rules.length : idx, 0, r);
          dest.routes = rules.sort((a, b) => Number(ChapterFlow.guarded(b)) - Number(ChapterFlow.guarded(a)));
          update(p);
          list(from);
        }),
      '保存去向',
      `<button type="button" class="minor" data-return-routes>${icon('back')}全部去向</button>`,
    );
    const gate = dialog.querySelector('[name=gateKey]');
    const sync = () => {
      dialog.querySelector('[data-new-var]').hidden = gate.value !== '+new';
      dialog.querySelector('[name=min]').disabled = !gate.value;
    };
    gate.onchange = sync;
    sync();
    dialog.querySelector('[data-return-routes]').onclick = () => list(from);
  }
  function list(id) {
    const c = chapter(id);
    if (!c) return message('新建章节后，可以设置跨章去向。');
    const local = project.nodes.filter((n) => n.chapterId === id),
      routes = c.routes || [];
    const across = ChapterFlow.pairs(project)
      .filter((x) => x.from === id)
      .flatMap((pair) => pair.items.filter((r) => r.node));
    const incoming = ChapterFlow.pairs(project).filter((x) => x.to === id);
    const noExit = local.length && !local.some(ChapterFlow.isExit);
    modal(
      c.title + ' · 章节去向',
      `<div class="chapterSheet">
      <label>从其他章节进入时<select name="entryId">${option('', local.length ? '从本章首节点进入' : '空章，待添加节点', c.entryId || '')}${local.map((n) => option(n.id, n.name, c.entryId)).join('')}</select></label>
      ${incoming.length ? '<small>来自 ' + incoming.map((x) => e(chapter(x.from).title)).join('、') + '</small>' : ''}
      ${
        across.length
          ? `<details class="sdAcross" ${across.length < 5 ? 'open' : ''}>
         <summary>跨章直连 · ${across.length} 条</summary>
         ${across
           .map(({ node: n, branch: b }) => {
             const target = scene(b.to);
             if (!target) return '';
             const note = ['choice', 'ai', 'condition'].includes(n.kind) ? b.example : '';
             const info = [note, flagDesc(b)].filter(Boolean).join(' · ');
             return `<button type="button" data-cmd="inspectRoute" data-index="${project.nodes.indexOf(target)}" title="打开后续节点"><span>${e(n.name)} ${icon('arrow', 14)} ${e(nameOf(target))}</span>${info ? `<small>${e(info)}</small>` : ''}</button>`;
           })
           .join('')}
       </details>`
          : ''
      }
      <div class="chapterRow"><b>章节出口规则</b><button data-route-action="add" class="outlineBtn">${icon('plus', 15)}添加去向</button></div>
      ${
        noExit
          ? routes.length
            ? '<div class="chapWarn">本章所有节点都有去向或已是结局，下方规则暂时不会触发。</div>'
            : '<small>本章所有节点都有去向或已是结局，无需额外设置。</small>'
          : '<small>普通节点没有后续连线时，按顺序走第一条符合的规则。结局直接结束故事。</small>'
      }
      <div class="chapterRoutes">${
        routes
          .map(
            (
              r,
              i,
            ) => `<div class="chRule" data-pos="${i}"><button data-route-action="edit"><small>${e(routeText(r))}</small><strong>${icon('arrow', 15)}${e(chapter(r.to)?.title)}${project.nodes.some((n) => n.chapterId === r.to) ? '' : ' · 空章'}</strong></button>
      ${i > 0 && ChapterFlow.guarded(r) ? '<button data-route-action="up" title="优先判断" aria-label="上移规则">' + icon('send') + '</button>' : ''}
      <button data-route-action="delete" aria-label="移除去向" title="移除去向">${icon('close')}</button></div>`,
          )
          .join('') ||
        (noExit ? '' : '<div class="emptyRules">暂无出口规则。点击「添加去向」设置下一章。</div>')
      }</div>
      ${routes.length && routes.every(ChapterFlow.guarded) ? '<small>没有规则符合时，故事会在本章结束。</small>' : ''}
    </div>`,
    );
    dialog.querySelector('[name=entryId]').onchange = (ev) =>
      safe(() => {
        const p = copy(project),
          record = p.chapters.find((o) => o.id === id);
        if (ev.target.value) record.entryId = ev.target.value;
        else delete record.entryId;
        update(p);
        list(id);
      });
    dialog.querySelectorAll('[data-route-action]').forEach(
      (b) =>
        (b.onclick = () =>
          safe(() => {
            const i = Number(b.closest('[data-pos]')?.dataset.pos),
              cmd = b.dataset.routeAction;
            if (cmd === 'add') return editRoute(id);
            if (cmd === 'edit') return editRoute(id, routes[i].id);
            const p = copy(project),
              record = p.chapters.find((o) => o.id === id),
              rs = record.routes;
            if (cmd === 'up') [rs[i - 1], rs[i]] = [rs[i], rs[i - 1]];
            else rs.splice(i, 1);
            if (!rs.length) delete record.routes;
            update(p);
            list(id);
          })),
    );
  }
  function cut(src, i) {
    safe(() => {
      const p = copy(project),
        source = p.nodes.find((o) => o.id === src.id);
      source.branches.splice(i, 1);
      if (!source.branches.length) {
        source.ending = true;
        delete source.gestures;
      }
      update(p);
      if (dialog.open) dialog.close();
      message('已断开，两个节点均保留');
    });
  }
  function links(id, inbound) {
    const n = scene(id);
    if (!n) return;
    const items = [];
    for (const src of project.nodes)
      src.branches.forEach((b, i) => {
        if (inbound ? b.to === id : src === n) items.push({ src, b, i, other: inbound ? src : scene(b.to) });
      });
    const available = project.nodes.filter((o) => o !== n && !items.some((it) => it.other === o));
    modal(
      n.name + (inbound ? ' · 前置节点' : ' · 后续节点'),
      `<div class="chapterSheet">
      ${
        items
          .map(
            (
              { src, b, i, other },
              idx,
            ) => `<div class="chRule"><button data-goto="${e(other.id)}"><small>${e(src.kind === 'dialogue' ? '自动播放' : b.example)} ${e(flagDesc(b))}</small><strong>${icon(inbound ? 'back' : 'arrow', 15)}${e(nameOf(other))}</strong></button>
      ${src.kind === 'condition' || ['choice', 'ai'].includes(src.kind) || !src.kind ? `<button data-adjust="${idx}" title="条件与后果">${icon('sliders')}</button>` : ''}
      <button data-cut="${idx}" title="断开连接" aria-label="断开连接">${icon('close')}</button></div>`,
          )
          .join('') || '<small>尚未连接。</small>'
      }
      ${available.length ? `<div class="ruleFrom"><select aria-label="选择另一个节点" name="connectTo">${available.map((o) => option(o.id, nameOf(o))).join('')}</select><button class="primary" data-join>连接</button></div>` : ''}
      <small>断开只移除这条连接，两个节点都保留。拖动卡片旁的圆点也能连接。</small></div>`,
    );
    dialog.querySelectorAll('[data-cut]').forEach(
      (b) =>
        (b.onclick = () =>
          safe(() => {
            const { src, i } = items[+b.dataset.cut];
            cut(src, i);
          })),
    );
    dialog.querySelectorAll('[data-goto]').forEach(
      (b) =>
        (b.onclick = () => {
          dialog.close();
          const jump = ctx.q('[data-ujump]');
          jump.value = b.dataset.goto;
          jump.dispatchEvent(new Event('change', { bubbles: true }));
        }),
    );
    dialog.querySelectorAll('[data-adjust]').forEach(
      (b) =>
        (b.onclick = () => {
          const { src, i } = items[+b.dataset.adjust];
          openRule(src, i);
        }),
    );
    const join = dialog.querySelector('[data-join]');
    if (join)
      join.onclick = () =>
        safe(() => {
          const other = dialog.querySelector('[name=connectTo]').value;
          wire(inbound ? other : id, inbound ? id : other);
          dialog.close();
        });
  }
  return { add, rename, editRoute, list, links, link, cut };
}
