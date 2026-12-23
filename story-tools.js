'use strict';
// A choice is the transition. Conditions and effects stay attached to that
// transition, so changing the canvas layout never affects playback.
const StoryTools = (() => {
  const NEW = '+new';
  const free = (b) => !b.gate && !b.gates?.length && !b.requires && !b.unless;
  const changed = (b) =>
    !!(b.gate || b.gates?.length || b.requires || b.unless || b.effect || b.effects?.length);
  function ancestors(p, id) {
    const incoming = new Map(p.nodes.map((n) => [n.id, []]));
    for (const n of p.nodes) for (const b of n.branches) incoming.get(b.to)?.push(n.id);
    const result = new Set([id]);
    for (const target of result) for (const from of incoming.get(target) || []) result.add(from);
    result.delete(id);
    return result;
  }
  function number(v, min) {
    if (
      v == null ||
      String(v).trim() === '' ||
      !Number.isInteger(Number(v)) ||
      Number(v) < min ||
      Number(v) > 10
    )
      throw Error('请输入 ' + min + ' 到 10 之间的整数。');
    return Number(v);
  }
  function addVariable(p, r) {
    const name = r.stateName?.trim();
    if (!name) throw Error('请给新变量命名。');
    p.variables ??= [];
    if (p.variables.length >= 20) throw Error('最多可创建 20 个变量。');
    if (p.variables.some((v) => v.name === name)) throw Error('状态名称已存在，请直接选用已有状态。');
    const id = uid();
    p.variables.push({ id, name, initial: number(r.stateInitial, 0) });
    return id;
  }
  function writeRule(p, n, b, r) {
    if (r.ruleRows) return writeRows(p, n, b, r);
    const variable = r.gateKey === NEW || r.effectKey === NEW ? addVariable(p, r) : null;
    const key = (s) => (s === NEW ? variable : s);
    delete b.gate;
    delete b.requires;
    delete b.effect;
    if (r.clearAll) {
      delete b.gates;
      delete b.effects;
      delete b.unless;
    }
    if (r.requires) b.requires = r.requires;
    if (r.gateKey) {
      b.gate = { key: key(r.gateKey), min: number(r.min, 0) };
      if (r.max != null && String(r.max).trim() !== '') b.gate.max = number(r.max, 0);
    }
    if (r.effectKey) b.effect = { key: key(r.effectKey), delta: number(r.delta, -10) };
    if (!n.branches.some(free))
      throw Error('请为「' + n.name + '」保留一条不需要条件的选项，避免玩家无法继续。');
  }
  function extend(original, v, chapter) {
    const p = copy(original);
    const from = p.nodes.find((n) => n.id === v.from);
    if (!from) throw Error('请先指定从哪个情节出发。');
    if (!v.title && chapter) throw Error('请填写章节名。');
    if (!v.line) throw Error('请填写角色回应。');
    if (!v.to && (!v.nextName || !v.nextLine)) throw Error('请补全情节名称和台词。');
    let chapterId = v.chapterId || from.chapterId;
    if (chapter) {
      setSeason(p);
      chapterId = uid();
      p.chapters.push({ id: chapterId, title: v.title, goal: v.goal || '' });
    }
    const scene = v.to
      ? p.nodes.find((n) => n.id === v.to)
      : {
          id: uid(),
          name: v.nextName,
          line: v.nextLine,
          ending: true,
          pose: from.pose,
          branches: [],
          ...(chapterId ? { chapterId } : {}),
          ...(v.route ? { route: v.route } : {}),
        };
    if (!scene) throw Error('请重新选择要连接的情节。');
    const example = v.example || ('前往' + scene.name).slice(0, 300);
    if (from.branches.some((b) => b.example === example)) throw Error('这个选项已经存在，请换一个玩家选项。');
    const choice = {
      id: uid(),
      name: example,
      example,
      keywords: openingStory.words(example),
      line: v.line,
      emotion: '自然',
      actionId: v.actionId || '',
      to: scene.id,
    };
    if (from.ending && !from.mode) from.mode = 'guided';
    from.ending = false;
    from.branches.push(choice);
    if (!v.to) p.nodes.push(scene);
    writeRule(p, from, choice, v);
    return { p, scene, from };
  }
  function revise(original, id, index, v) {
    const p = copy(original);
    const n = p.nodes.find((n) => n.id === id);
    if (!n?.branches[index]) throw Error('未找到这个选项。');
    if (v.optionLabel !== undefined) renameOption(n, n.branches[index], v.optionLabel);
    writeRule(p, n, n.branches[index], v);
    return p;
  }
  const choice = (value, label, selected = '') =>
    `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`;
  const num = (i) => String(i + 1).padStart(2, '0');
  function scenePicks(nodeId, filter = () => true) {
    const chapters = project.chapters?.length ? project.chapters : [{ id: '', title: '' }];
    return chapters
      .map((c, i) => {
        const nodes = project.nodes
          .flatMap((n, j) =>
            (n.chapterId || '') === c.id && filter(n) ? [choice(n.id, num(j) + '　' + n.name, nodeId)] : [],
          )
          .join('');
        if (!nodes || chapters.length === 1) return nodes;
        return `<optgroup label="${esc('第 ' + num(i) + ' 章　' + c.title)}">${nodes}</optgroup>`;
      })
      .join('');
  }
  // A branch can have a single value, an array, or both. Treat them as
  // ordered rows and keep the original representation when saving unchanged.
  function writeRows(p, n, b, r) {
    const { gates, effects } = r.ruleRows;
    const rows = [...gates, ...effects];
    const variable = rows.some((o) => o.key === NEW) ? addVariable(p, r) : null;
    const readKey = (value) => {
      const id = value === NEW ? variable : value;
      if (!p.variables?.some((v) => v.id === id)) throw Error('变量已变化，请重新选择。');
      return id;
    };
    if (r.requires && r.requires === r.unless) throw Error('同一节点不能同时要求到过和未到过。');
    for (const attr of ['requires', 'unless']) {
      if (r[attr]) b[attr] = r[attr];
      else delete b[attr];
    }
    const put = (key, items) => {
      const array = key + 's',
        keepArray = !b[key] && b[array]?.length;
      delete b[key];
      delete b[array];
      if (items.length && (!keepArray || items.length > 8)) b[key] = items.shift();
      if (items.length > 8) throw Error('同一组最多可设置 9 项。');
      if (items.length) b[array] = items;
    };
    put(
      'gate',
      gates.map((row) => {
        const gate = { key: readKey(row.key), min: number(row.min, 0) };
        if (row.max !== '' && row.max != null) {
          gate.max = number(row.max, 0);
          if (gate.max < gate.min) throw Error('上限不能小于下限。');
        }
        return gate;
      }),
    );
    put(
      'effect',
      effects.map((row) => ({ key: readKey(row.key), delta: number(row.delta, -10) })),
    );
    if (!n.branches.some(free)) throw Error('请保留一个没有条件的出口，避免玩家无法继续。');
  }
  function ruleRow(kind, rule = {}, i = 0) {
    const gate = kind === 'gate',
      suffix = i ? '-' + i : '';
    const options =
      choice('', gate ? '不限制' : '无变化', rule.key) +
      (project.variables || []).map((v) => choice(v.id, v.name, rule.key)).join('') +
      ((project.variables?.length || 0) < 20 ? choice(NEW, '＋ 新建变量', rule.key) : '');
    return `<div class="sdRuleRow" data-rule-row="${kind}">
      <label>${gate ? '状态变量' : '修改变量'}<select data-rkey name="${kind}Key${suffix}">${options}</select></label>
      ${
        gate
          ? `<label>至少<input type="number" min="0" max="10" data-rmin name="min${suffix}" value="${esc(rule.min ?? 4)}" required></label>
      <label>至多<input type="number" min="0" max="10" data-rmax name="max${suffix}" value="${esc(rule.max ?? '')}" placeholder="不限"></label>`
          : `<label>增减值<input type="number" min="-10" max="10" name="delta${suffix}" data-rdelta value="${esc(rule.delta ?? 1)}" required></label>`
      }
      ${i ? `<button type="button" data-drop-row title="移除本行" aria-label="移除本行">${icon('close', 14)}</button>` : ''}
    </div>`;
  }
  function conditions(b, auto = false) {
    const group = (type, title) => {
      const rules = [...(b[type] ? [b[type]] : []), ...(b[type + 's'] || [])];
      if (!rules.length) rules.push({});
      return `<section class="sdRuleGroup" data-group="${type}">
        <div class="flowRuleHead"><strong>${title}</strong>
        <button type="button" data-add-row="${type}">${icon('plus', 14)}${type === 'gate' ? '添加条件' : '添加变化'}</button></div>
        ${
          type === 'gate'
            ? `<div class="sdHistory">
          <label>必须到过<select name="requires"></select></label>
          <label>必须未到过<select name="unless"></select></label>
        </div>`
            : ''
        }
        <div class="sdRows">${rules.map((o, i) => ruleRow(type, o, i)).join('')}</div>
        ${type === 'gate' ? '<small data-guard></small>' : ''}
      </section>`;
    };
    return `<section class="flowRules sdRules">
      <div class="sdCoach"><small class="ruleCoach">满足全部条件后，${auto ? '自动进入该路线' : '玩家才能选择此项'}。</small>
      <button type="button" data-clear-rules>清空规则</button></div>
      ${group('gate', '开放条件')}${group('effect', auto ? '进入后的变化' : '选择后的变化')}
      <div class="flowPair short" data-new-state hidden><label>新变量名称<input name="stateName" maxlength="80" required placeholder="如 信任度"></label><label>初始值<input type="number" name="stateInitial" min="0" max="10" value="0" required></label></div>
      <div class="ruleSummary" aria-live="polite"></div>
    </section>`;
  }
  function bindRules(sheet, n, b) {
    const $ = (s) => sheet.querySelector(s),
      field = (k) => $('[name=' + k + ']');
    const prior = field('requires'),
      absent = field('unless');
    const candidates = ancestors(project, n.id);
    const canGate = n.branches.some((o) => o !== b && free(o));
    for (const [el, selected] of [
      [prior, b.requires],
      [absent, b.unless],
    ]) {
      const available = scenePicks(
        selected,
        (o) =>
          o.id === selected ||
          (!o.ending && o.id !== n.id && (o.chapterId !== n.chapterId || candidates.has(o.id))),
      );
      el.innerHTML = choice('', available ? '不限制' : '暂无可选节点') + available;
      el.disabled = (!canGate && !selected) || !available;
    }
    const rows = () => [...sheet.querySelectorAll('[data-rule-row]')];
    const value = (row, k) => row.querySelector('[data-r' + k + ']')?.value;
    const read = () => {
      const gates = [],
        effects = [];
      for (const row of rows()) {
        const key = value(row, 'key');
        if (!key) continue;
        if (row.dataset.ruleRow === 'gate')
          gates.push({ key, min: value(row, 'min'), max: value(row, 'max') });
        else effects.push({ key, delta: value(row, 'delta') });
      }
      return { gates, effects };
    };
    const serial = rows().length;
    let next = serial;
    function preview() {
      const { gates, effects } = read();
      const added = [...gates, ...effects].some((o) => o.key === NEW);
      $('[data-new-state]').hidden = !added;
      field('stateName').disabled = field('stateInitial').disabled = !added;
      for (const row of rows()) {
        const key = row.querySelector('select');
        key.disabled = row.dataset.ruleRow === 'gate' && !canGate && !key.value;
        for (const el of row.querySelectorAll('input')) {
          el.disabled = !key.value;
          el.closest('label').hidden = !key.value;
        }
      }
      for (const group of sheet.querySelectorAll('[data-group]')) {
        const type = group.dataset.group;
        const add = group.querySelector('[data-add-row]');
        const selectors = [...group.querySelectorAll('[data-rkey]')];
        add.disabled =
          selectors.length >= 9 || selectors.some((o) => !o.value) || (type === 'gate' && !canGate);
        add.title = add.disabled ? '请先完成现有设置' : '新增一行';
      }
      const name = (k) => (k === NEW ? field('stateName').value.trim() || '新变量' : labelOf(k));
      const test = [];
      if (prior.value) test.push('到过「' + byId(prior.value).name + '」');
      if (absent.value) test.push('未到过「' + byId(absent.value).name + '」');
      for (const g of gates)
        test.push(
          name(g.key) +
            (g.max === '' ? ' ≥ ' + g.min : g.min === '0' ? ' ≤ ' + g.max : ' ' + g.min + ' 至 ' + g.max),
        );
      const changes = effects.map((o) => name(o.key) + ' ' + (+o.delta > 0 ? '+' : '') + o.delta);
      $('[data-guard]').hidden = canGate;
      $('[data-guard]').textContent = canGate
        ? ''
        : '这一项是唯一的默认出口。再添加一条无条件路线，即可设置门槛。';
      $('.ruleSummary').textContent =
        (test.length ? test.join(' 且 ') + ' 时开放' : '始终开放') +
        '　·　' +
        (changes.join('，') || '状态不变');
      $('[data-clear-rules]').disabled = !test.length && !changes.length;
    }
    sheet.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button');
      if (!btn) return;
      if (btn.dataset.addRow) {
        const list = btn.closest('.sdRuleGroup').querySelector('.sdRows');
        list.insertAdjacentHTML('beforeend', ruleRow(btn.dataset.addRow, {}, next++));
        list.lastElementChild.querySelector('select').focus();
      } else if (btn.hasAttribute('data-drop-row')) btn.closest('[data-rule-row]').remove();
      else if (btn.hasAttribute('data-clear-rules')) {
        prior.value = absent.value = '';
        for (const group of sheet.querySelectorAll('[data-group]'))
          group.querySelector('.sdRows').innerHTML = ruleRow(group.dataset.group);
      } else return;
      preview();
    });
    sheet.addEventListener('input', preview);
    sheet.addEventListener('change', (ev) => {
      if (!ev.target.matches('[data-rule-choice]')) preview();
    });
    preview();
    return read;
  }
  function submit(fn) {
    try {
      fn();
      dialog.close();
    } catch (err) {
      showError(err.message);
      $('#formError')?.scrollIntoView({ block: 'nearest' });
    }
  }

  function openRule(n, index, onSave) {
    const b = n.branches[index] || n.branches[0];
    if (!b) return;
    const i = n.branches.indexOf(b);
    const auto = n.kind === 'condition';
    const options = n.branches
      .map((o, j) => choice(String(j), num(j) + '　' + o.example + ' → ' + byId(o.to).name, String(i)))
      .join('');
    form(
      auto ? '设置自动跳转' : '条件与后果',
      `<div class="storySheet">
       <label>${esc(n.name)} · ${auto ? '目标路线' : '玩家选项'}<select name="branchIndex" data-rule-choice>${options}</select></label>
       <label>${auto ? '路线名称' : '选项文字'}<input name="optionLabel" value="${esc(b.example)}" required maxlength="300"></label>
       ${conditions(b, auto)}
      </div>`,
      (vals) => submit(() => onSave(revise(project, n.id, i, { ...vals, ruleRows: readRows() }), n, i)),
      '保存规则',
    );
    const sheet = $('.storySheet');
    const readRows = bindRules(sheet, n, b);
    const choices = sheet.querySelector('[data-rule-choice]');
    const initial = JSON.stringify([...new FormData($('#editForm'))].filter(([k]) => k !== 'branchIndex'));
    choices.onchange = () => {
      const now = JSON.stringify([...new FormData($('#editForm'))].filter(([k]) => k !== 'branchIndex'));
      if (now !== initial && !confirm('切换选项会放弃本次未保存的规则。继续切换吗？')) {
        choices.value = String(i);
        return;
      }
      openRule(n, Number(choices.value), onSave);
    };
  }
  const automatic = (n) => ['dialogue', 'video', 'variable'].includes(n.kind);
  const interactive = (n) => ['choice', 'condition', 'ai'].includes(n.kind) || (!n.kind && !n.ending);
  const kindNames = {
    dialogue: '对话',
    choice: '选择',
    ai: 'AI 对话',
    ending: '结局',
    condition: '条件',
    variable: '变量',
    video: '视频',
  };
  function variableSummary(p, op) {
    const v = p.variables?.find((o) => o.id === op?.key);
    if (!v) throw Error('请选择已有变量或新建一个。');
    return (
      v.name +
      (op.value != null ? ' 设为 ' + op.value : op.delta < 0 ? ' − ' + Math.abs(op.delta) : ' + ' + op.delta)
    );
  }
  function setOperation(p, r) {
    const key = r.varKey === NEW ? addVariable(p, r) : r.varKey;
    if (!p.variables?.some((v) => v.id === key)) throw Error('请选择要修改的变量。');
    if (!['delta', 'value'].includes(r.operation)) throw Error('请选择“增减”或“设为”。');
    return { key, [r.operation]: number(r.amount, r.operation === 'delta' ? -10 : 0) };
  }
  function setBranchLine(n, line) {
    if (['variable', 'video'].includes(n.kind) && n.name === nodeTitle(n.kind, n.line))
      n.name = nodeTitle(n.kind, line);
    n.line = line;
    if (automatic(n) && n.branches.length) n.branches[0].line = line;
  }
  const titleFor = (line) =>
    Array.from(line.split(/[\n。！？!?]/)[0].trim() || line)
      .slice(0, 16)
      .join('');
  function nodeTitle(kind, line) {
    if (kind === 'condition') return '判断条件';
    if (kind === 'video') return titleFor(line.replace(/\.(webm|mp4)$/i, '') || line);
    return titleFor(line);
  }
  function renameOption(n, b, text) {
    if (!text) throw Error('请填写选项文字。');
    if (n.branches.some((o) => o !== b && o.example === text)) throw Error('选项文字重复，请换一个名称。');
    if (b.example === b.name) b.name = text;
    if (b.keywords === openingStory.words(b.example)) b.keywords = openingStory.words(text);
    b.example = text;
  }
  function bridgeClip(p, fromPose, toPose, allow) {
    if (fromPose === toPose) return '';
    const existing = p.actions.find((a) => a.from === fromPose && a.to === toPose);
    if (existing) return existing.id;
    if (allow && p.actions.length < 2000) {
      const clip = {
        id: 'tr_' + uid(),
        label: ('过渡 · ' + fromPose + '→' + toPose).slice(0, 60),
        from: fromPose,
        to: toPose,
        shot: 'keep',
        ms: 900,
        use: 'plot',
      };
      p.actions.push(clip);
      return clip.id;
    }
    throw Error('姿态不同，请先添加从「' + fromPose + '」到「' + toPose + '」的动作。');
  }

  // The scene editor, drag handles and wire inspector must change the exact
  // same branch, including any required transition between different poses.
  function retarget(p, from, branch, id) {
    const target = p.nodes.find((n) => n.id === id);
    if (!target || (target === from && from.kind !== 'ai')) throw Error('请连接到另一个节点。');
    if (branch.to !== id) {
      const compatible = p.actions.some(
        (a) => a.id === branch.actionId && a.from === from.pose && a.to === target.pose,
      );
      if (!compatible) branch.actionId = bridgeClip(p, from.pose, target.pose, true);
      branch.to = id;
    }
    return target;
  }
  function wire(original, v, chapter = false) {
    const p = copy(original);
    const from = p.nodes.find((n) => n.id === v.from);
    if (!from && (v.from || v.after || v.to)) throw Error('未找到原节点，请重新选择起点。');
    let chapterId = v.chapterId || from?.chapterId || p.chapters?.[0]?.id;
    if (chapter) {
      setSeason(p);
      chapterId = uid();
      p.chapters.push({ id: chapterId, title: v.title || '新章节', goal: v.goal || '' });
    }
    const make = (kind, name, line, pose, ch) => {
      if (kind === 'end') kind = 'ending';
      if (!Object.hasOwn(kindNames, kind)) throw Error('请选择节点类型。');
      const scene = { id: uid(), kind, pose, ending: true, branches: [], ...(ch ? { chapterId: ch } : {}) };
      if (kind === 'choice') scene.mode = 'fixed';
      if (kind === 'ai') scene.mode = 'free';
      if (kind === 'variable') {
        scene.setVariable = setOperation(p, v);
        line = variableSummary(p, scene.setVariable);
      } else if (kind === 'condition') {
        line = '按顺序检查条件，未命中时进入默认路线';
      } else if (kind === 'video') {
        if (!v.videoId || !v.videoName) throw Error('请先选择可播放的视频文件。');
        scene.videoId = v.videoId;
        scene.videoName = v.videoName;
        line = v.videoName;
      }
      if (!line) throw Error('请填写内容。');
      scene.name = name || nodeTitle(kind, line);
      scene.line = line;
      return scene;
    };
    const auto = (src, to) => ({
      id: uid(),
      name: '自动衔接',
      example: '继续',
      keywords: '继续',
      line: src.line,
      emotion: '自然',
      actionId: '',
      to,
    });
    const option = (src, target, custom = '') => {
      const base = target.name.slice(0, 270);
      let text = custom || base,
        i = 2;
      while (src.branches.some((b) => b.example === text)) {
        if (custom) throw Error('选项文字重复，请换一个名称。');
        text = base + ' ' + i++;
      }
      src.branches.push({
        id: uid(),
        name: text,
        example: text,
        keywords: openingStory.words(text),
        direct: true,
        line: '',
        emotion: '自然',
        actionId: '',
        to: target.id,
      });
      src.ending = false;
    };
    if (!from) {
      const n = make(
        v.kind || 'dialogue',
        v.nextName,
        v.nextLine,
        p.nodes.at(-1)?.pose || p.actions[0]?.from || '桌前',
        chapterId,
      );
      p.nodes.push(n);
      return { p, scene: n, from: n, fork: false };
    }
    const prior = v.after
      ? from.branches.find((b) => b.id === v.after)
      : automatic(from)
        ? from.branches[0]
        : null;
    if (v.after && (!prior || v.to)) throw Error('原线路已经变化，请重新选择。');
    const next = prior && p.nodes.find((n) => n.id === prior.to);
    const scene = v.to
      ? p.nodes.find((n) => n.id === v.to)
      : make(v.kind || 'dialogue', v.nextName, v.nextLine, next?.pose || from.pose, chapterId);
    if (!scene || (scene === from && from.kind !== 'ai')) throw Error('请连接到另一个节点。');
    if (Number.isInteger(v.branchIndex) && v.to && from?.branches[v.branchIndex]) {
      const target = retarget(p, from, from.branches[v.branchIndex], v.to);
      return { p, scene: target, from, fork: false };
    }
    if (from.branches.some((b) => b.to === scene.id) && !(v.parallel && interactive(from)))
      throw Error('这两个节点已经连接。');
    const insert = (node) => {
      const i = p.nodes.indexOf(next);
      if (i > p.nodes.indexOf(from)) p.nodes.splice(i, 0, node);
      else p.nodes.push(node);
    };
    if (!v.to) insert(scene);
    let fork = false;
    if (prior) {
      if (v.to) {
        if (scene.pose !== next.pose && !v.bridge) throw Error('姿态不同，请先在中间插入过渡动作。');
        const q = make('choice', '选择走向', '接下来，你想怎么做？', next.pose, from.chapterId);
        prior.to = q.id;
        insert(q);
        option(q, next);
        option(q, scene);
        if (q.pose !== scene.pose) q.branches.at(-1).actionId = bridgeClip(p, q.pose, scene.pose, true);
        fork = true;
      } else {
        if (v.kind === 'end' || v.kind === 'ending')
          throw Error('这条线已有后续。请在路线末尾添加结局，或先插入选择。');
        prior.to = scene.id;
        if (interactive(scene)) option(scene, next);
        else {
          scene.branches.push(auto(scene, next.id));
          scene.ending = false;
        }
      }
    } else if (interactive(from)) {
      option(from, scene, v.example || (scene === from ? '继续交谈' : ''));
    } else {
      if (!automatic(from)) from.kind = 'dialogue';
      from.mode = 'fixed';
      from.ending = false;
      from.branches.push(auto(from, scene.id));
    }
    if (!prior && from.pose !== scene.pose) {
      from.branches.at(-1).actionId = bridgeClip(p, from.pose, scene.pose, v.bridge);
    }
    return { p, scene, from, fork };
  }
  function quickEdit(original, fromId, index, patch = {}) {
    const p = copy(original);
    const from = p.nodes.find((n) => n.id === fromId);
    const b = from?.branches[index];
    if (!b) throw Error('未找到这条连线。');
    if (patch.text !== undefined) renameOption(from, b, patch.text.trim());
    if (patch.actionId !== undefined) b.actionId = patch.actionId;
    if (patch.to && patch.to !== b.to) retarget(p, from, b, patch.to);
    return { p, from };
  }
  // The same variable and clip controls are used on creation and on subsequent edits.
  function variableFields(operation) {
    const vars = project.variables || [],
      op = operation?.value != null ? 'value' : 'delta';
    return `<div class="varFields" data-variable>
      <label>变量<select name="varKey">${vars.map((v) => choice(v.id, v.name, operation?.key)).join('')}${vars.length < 20 ? choice(NEW, '＋ 新建变量', operation?.key) : ''}</select></label>
      <div class="varNew" data-var-new>
        <label>变量名称<input name="stateName" required maxlength="80" placeholder="好感度、线索…"></label>
        <label>初始值<input type="number" name="stateInitial" value="0" required min="0" max="10"></label>
      </div>
      <div class="varChange"><label>修改方式<select name="operation">${choice('delta', '增减', op)}${choice('value', '设为', op)}</select></label>
        <label>数值<input type="number" name="amount" min="-10" max="10" required value="${esc(operation?.value ?? operation?.delta ?? 1)}"></label></div>
      <small data-var-hint></small></div>`;
  }
  function bindVariable(container) {
    const root = container.querySelector('[data-variable]');
    if (!root) return;
    const field = (name) => root.querySelector('[name=' + name + ']');
    function update() {
      const adding = field('varKey').value === NEW,
        set = field('operation').value === 'value';
      root.querySelector('[data-var-new]').hidden = !adding;
      field('stateName').disabled = field('stateInitial').disabled = !adding;
      field('amount').min = set ? '0' : '-10';
      root.querySelector('[data-var-hint]').textContent = set
        ? '设为 0 到 10 之间的整数，覆盖当前值。'
        : '输入负数可减少数值。变化后的结果限制在 0 到 10。';
    }
    root.addEventListener('change', update);
    update();
  }
  function operationInput(root) {
    return Object.fromEntries(
      [...root.querySelectorAll('[data-variable] [name]')].map((el) => [el.name, el.value.trim()]),
    );
  }
  function videoFields() {
    return `<div class="clipFields" data-clip>
      <label class="clipPick">${icon('upload', 17)} <span data-clip-label>选择本机视频</span>
        <input data-video-file type="file" accept="video/mp4,video/webm" aria-label="选择视频文件">
      </label>
      <div class="clipPreview" hidden>
        <video data-video-preview muted playsinline disablepictureinpicture disableremoteplayback></video>
        <button type="button" data-clip-toggle>播放预览</button>
      </div>
      <small data-clip-status aria-live="polite"></small>
      <small>MP4 或 WebM · 保存在此浏览器。换设备需重新选择原视频。</small></div>`;
  }
  const videoState = new WeakMap();
  function bindVideo(container, original) {
    const root = container.querySelector('[data-clip]');
    if (!root || videoState.has(root)) return;
    const field = (s) => root.querySelector(s);
    const file = field('[data-video-file]'),
      video = field('video'),
      preview = field('.clipPreview'),
      toggle = field('[data-clip-toggle]'),
      status = field('[data-clip-status]');
    const state = {
      media: original?.videoId ? { videoId: original.videoId, videoName: original.videoName } : null,
    };
    videoState.set(root, state);
    let request;
    const detach = () => {
      request?.abort();
      video.pause();
    };
    const modal = root.closest('dialog');
    const observer = new MutationObserver(() => {
      if (!root.isConnected) dispose();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const dispose = () => {
      detach();
      observer.disconnect();
      modal?.removeEventListener('close', dispose);
    };
    modal?.addEventListener('close', dispose, { once: true });
    const report = (text, bad = false) => {
      status.textContent = text;
      status.classList.toggle('clipError', bad);
    };
    video.onplaying = () => {
      toggle.textContent = '暂停预览';
    };
    video.onpause = () => {
      toggle.textContent = '播放预览';
    };
    toggle.onclick = async () => {
      if (!video.paused) {
        video.pause();
        return;
      }
      try {
        video.muted = true;
        await video.play();
      } catch {
        report('预览失败，请更换可播放的视频。', true);
      }
    };
    async function load(selected) {
      detach();
      const { signal } = (request = new AbortController());
      preview.hidden = true;
      state.pending = true;
      state.error = '';
      report(selected ? '正在检查视频…' : '正在读取视频…');
      try {
        if (selected) {
          const media = await VideoLibrary.save(selected, signal);
          if (signal.aborted) return;
          state.media = media;
        }
        await VideoLibrary.attach(video, state.media.videoId, signal);
        if (signal.aborted) return;
        field('[data-clip-label]').textContent = '更换视频';
        preview.hidden = false;
        report(state.media.videoName + ' · 静音预览');
      } catch (err) {
        if (!signal.aborted) {
          state.error = err.message || '视频无法读取，请重新选择。';
          report(state.error, true);
        }
      } finally {
        if (!signal.aborted) state.pending = false;
      }
    }
    file.onchange = () => {
      const selected = file.files[0];
      if (selected) load(selected);
      file.value = '';
    };
    if (state.media) load();
  }
  function readVideo(container) {
    const state = videoState.get(container.querySelector('[data-clip]'));
    if (state?.pending) throw Error('正在检查视频，请稍候。');
    if (state?.error) throw Error(state.error);
    if (!state?.media?.videoId) throw Error('请先选择可播放的视频。');
    const { videoId, videoName } = state.media;
    return { videoId, videoName };
  }
  function openAdd(chapter, chapterId, onSave, sourceId, targetId, after, ctx) {
    const groups = project.chapters || [];
    const ch = groups.find((c) => c.id === chapterId) || groups.at(-1);
    // Only a card's + has a source. Chapter and toolbar additions start unattached.
    const from = sourceId ? byId(sourceId) : null;
    const selected = from?.branches.find((b) => b.id === after);
    const dest = targetId && (byId(targetId) || project.nodes.find((n) => n !== from));
    const type = (id, key) =>
      `<label><input type="radio" name="kind" value="${id}" ${id === 'dialogue' ? 'checked' : ''}><span>${icon(key, 16)}${kindNames[id === 'end' ? 'ending' : id]}</span></label>`;
    const sourceField = sourceId
      ? `<input type="hidden" name="from" value="${esc(from.id)}">`
      : `<label>接在此节点之后<select name="from">${choice('', '暂不连接', from?.id)}${scenePicks(from?.id)}</select></label>`;
    form(
      dest ? '连接到已有节点' : selected ? '在线路中插入节点' : '添加节点',
      `<div class="quickBeat">
        ${
          dest
            ? `<label>目标节点<select name="to">${scenePicks(dest.id, (n) => n !== from)}</select></label>`
            : `<div class="beatTypes">${type('dialogue', 'chat')}${type('choice', 'branch')}${type('ai', 'magic')}${type('video', 'film')}${type('condition', 'diamond')}${type('variable', 'sliders')}${type('end', 'flag')}</div>
          <div class="beatCopy"><label for="quickBeatLine" data-nodehint></label>
          ${DialoguePages.html(ctx, null, true)}</div>
          <fieldset class="nodePanel" hidden disabled data-config="variable">${variableFields()}</fieldset>
          <fieldset class="nodePanel" hidden disabled data-config="video">${videoFields()}</fieldset>
          <label data-name-slot>节点名称<input name="nextName" maxlength="300" placeholder="选填"></label>`
        }
        <label data-label><span data-output-label>选项文字</span><input name="example" maxlength="300" placeholder="留空使用目标节点名称"></label>
        <details><summary><span data-attach></span>${icon('down', 14)}</summary>
          ${sourceField}
          ${!sourceId && groups.length > 1 ? `<label>所属章节<select name="chapterId">${groups.map((c, i) => choice(c.id, num(i) + '　' + c.title, ch.id)).join('')}</select></label>` : `<input type="hidden" name="chapterId" value="${esc(ch?.id || '')}">`}
          ${dest ? '' : '<div data-extra-name></div>'}
        </details>
      </div>`,
      (v) =>
        submit(() => {
          if (v.kind === 'video') Object.assign(v, readVideo(sheet));
          const pages = ['dialogue', 'end'].includes(v.kind) ? DialoguePages.read(sheet, ctx) : null;
          const out = wire(project, { ...v, after }, chapter);
          if (pages) DialoguePages.assign(out.scene, pages);
          onSave(out.p, out.scene, out.from, out.fork);
        }),
      dest ? '连接' : '添加节点',
    );
    const sheet = $('.quickBeat'),
      q = (s) => sheet.querySelector(s),
      name = q('[data-name-slot]');
    DialoguePages.bind(sheet, ctx);
    bindVariable(sheet);
    bindVideo(sheet);
    function update(ev) {
      if (ev && !ev.target.matches('[name=kind],[name=from]')) return;
      const source = byId(q('[name=from]').value);
      const insert = selected || (source && automatic(source) && source.branches.length);
      const canLabel = !!source && !selected && interactive(source);
      q('[data-label]').hidden = !canLabel;
      q('[name=example]').disabled = !canLabel;
      q('[data-output-label]').textContent =
        source?.kind === 'condition' ? '路线名称' : source?.kind === 'ai' ? '玩家意图' : '选项文字';
      q('[data-attach]').textContent = selected
        ? '「' + selected.example + '」 → 新节点 → ' + byId(selected.to).name
        : !source
          ? '独立节点 · 暂不连接'
          : insert
            ? (dest ? '插入选择 · ' : '插入到节点后 · ') + source.name
            : source.kind === 'ending'
              ? '「' + source.name + '」将变为对话'
              : '接在「' + source.name + '」之后';
      if (dest) return;
      const end = q('[value=end]');
      end.disabled = !!insert;
      if (insert && end.checked) q('[value=dialogue]').checked = true;
      const kind = q('[name=kind]:checked').value;
      const [hint, placeholder] = {
        dialogue: ['', '写下这一页的台词或旁白…'],
        choice: ['等待玩家点击选项', '例如，你想接听这通电话吗？'],
        ai: ['允许玩家自由输入，按对话决定去向', '写下角色发起对话时的第一句话…'],
        video: ['播放完成后自动进入下一节点'],
        condition: ['按顺序判断条件，未命中时走默认路线。连接后可设置条件。'],
        variable: ['修改变量后自动进入下一节点'],
        end: ['支持多页尾声对白与结局字幕，点「添加一幕」可继续补充', '写下结局尾声或落幕字幕…'],
      }[kind];
      q('[data-nodehint]').textContent = hint;
      q('[data-nodehint]').hidden = kind === 'dialogue';
      q('.pageBook').classList.toggle('plainLine', !['dialogue', 'end'].includes(kind));
      const text = q('#quickBeatLine');
      text.required = !!placeholder;
      text.hidden = text.disabled = !placeholder;
      text.placeholder = placeholder || '';
      for (const field of sheet.querySelectorAll('[data-config]'))
        field.hidden = field.disabled = field.dataset.config !== kind;
      const preview = q('video');
      if (kind !== 'video' && !preview.paused) preview.pause();
      if (kind === 'condition') q('[data-config=video]').after(name);
      else q('[data-extra-name]').append(name);
      q('[name=nextName]').placeholder =
        kind === 'condition' ? '例如，是否找到钥匙？' : placeholder ? '默认取内容的第一句' : '选填';
      q('details').hidden = kind === 'condition' && !!sourceId;
    }
    sheet.addEventListener('change', update);
    update();
    if (dest && sourceId) q('details').hidden = true;
  }
  return {
    changed,
    wire,
    quickEdit,
    retarget,
    renameOption,
    extend,
    revise,
    ancestors,
    openRule,
    openAdd,
    kindNames,
    variableFields,
    bindVariable,
    operationInput,
    setOperation,
    variableSummary,
    setBranchLine,
    videoFields,
    bindVideo,
    readVideo,
  };
})();
