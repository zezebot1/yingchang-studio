'use strict';

// Shared editor for linear beats and decision points. Legacy branches that carry
// their own dialogue and performance stay in the detailed scene editor.
function createNodeEditor({
  ctx,
  host,
  button,
  pick,
  num,
  scene,
  picker,
  actionOptions,
  modeHint,
  shotSelect,
  onShotSave,
}) {
  const { e } = ctx;
  const { kindNames } = StoryTools;
  const q = (s) => host.querySelector(s);
  const isActor = (n) => ['dialogue', 'choice', 'ai'].includes(n.kind);
  const supports = (n) =>
    !!n.kind &&
    Object.hasOwn(kindNames, n.kind) &&
    (!['choice', 'ai'].includes(n.kind) || n.branches.every((b) => b.direct));
  const hasCondition = (b) => !!(b.gate || b.gates?.length || b.requires || b.unless);
  const chapterDesk = () => ctx.shell.classList.contains('storyDesk');
  const targetButton = (n, b) => storyTargetButton(n, b, e);
  const guideMap = {
    dialogue: '每页展示一句对白。在画布拖线连接下一节点。',
    choice: '每个选项对应一条画布连线。点击「条件」设置门槛和数值变化。',
    condition: '后台自动分流。按顺序检查各条路线，首个满足条件的路线生效。',
    variable: '经过这里时自动更新变量。在画布拖线连接下一节点。',
    ai: '写下角色的对话目标，玩家可以自由回答，也可以选择预设选项。',
    video: '选择本地视频。在画布拖线连接下一节点。',
    ending: '支持多幕尾声与结局字幕。读到最后一幕后，向玩家展示落幕总结与重选按钮。',
  };
  const extra = (i, title) => 'data-ordinal="' + i + '" title="' + title + '"';
  function rowTools(i, b) {
    return (
      button('insert', icon('plus', 15) + '插入', 'settings', extra(i, '在这个出口与目标之间插入节点')) +
      button(
        'rules',
        icon('sliders', 15) +
          (hasCondition(b) ? '已设条件' : b.effect || b.effects?.length ? '数值变化' : '设条件'),
        'settings',
        extra(i, '编辑条件与数值变化'),
      )
    );
  }
  function decisionRows(n) {
    if (!n.branches.length) return '<p class="sdEmptyHint">点下方「添加选项」创建后续，或从节点右侧连接点拖线到目标。</p>';
    const timeoutIdx =
      n.kind === 'choice' && n.timeout
        ? [...n.branches.keys()].reverse().find((idx) => !hasCondition(n.branches[idx])) ?? n.branches.length - 1
        : -1;
    return n.branches
      .map(
        (b, i) => `<div class="beatOption">
      <div class="sdOptionField"><div class="sdOptionHead"><b>${num(i)}</b> ${icon('arrow', 14)} <span class="sdDestLabel">${e(scene(b.to)?.name || '待连线')}</span>${i === timeoutIdx ? '<small class="sdTimeoutBadge">⏱ 超时默认</small>' : ''}${flagDesc(b) ? `<small>${e(flagDesc(b))}</small>` : ''}<span class="sdOptionTools">${rowTools(i, b)}</span></div>
      <input aria-label="选项 ${num(i)}" data-option="${i}" maxlength="300" value="${e(b.example)}" placeholder="输入玩家选项内容…"></div></div>`,
      )
      .join('');
  }
  function decision(n, key, moves) {
    const ai = n.kind === 'ai';
    return `${ai ? `<label>对话目标（AI 判断什么时候算聊成）<textarea data-ai-goal rows="2" maxlength="1500" placeholder="角色想弄清什么？说到哪一步才进入下一段？">${e(n.goal || '')}</textarea></label><label>已知事实与禁忌（AI 参考背景，可选）<textarea data-ai-facts rows="2" maxlength="1500" placeholder="角色心里知道什么秘密、绝不能主动透露什么？">${e(n.facts || '')}</textarea></label>` : ''}
      ${decisionRows(n)}`;
  }
  function advDecision(n, key, moves) {
    const ai = n.kind === 'ai';
    const modes = [
      ['free', '自由输入 · 允许即兴支线'],
      ['guided', '自由输入 · 仅沿已有路线'],
    ];
    if (!ai) modes.unshift(['fixed', '仅显示预设选项']);
    return `<label>回应方式<select data-freedom>${pick(modes, n.mode || (ai ? 'free' : 'fixed'))}</select></label>
      ${
        n.branches.length
          ? `<details class="beatExtras"><summary>AI 即兴与开放动作<span>可选</span></summary>
      <div class="playerMoves">${picker(n, key, moves)}</div>
      <p class="modehint">${modeHint(modeOf(n))}</p>
      <button class="settings" type="button" data-cmd="mode">场景目标与即兴规则</button></details>`
          : ''
      }`;
  }
  const upIcon =
    '<svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
  function conditional(n) {
    if (!n.branches.length) return '<p>先添加一条默认路线，再连接其他目标并设置条件。</p>';
    const fallback = n.branches.findIndex((b) => !hasCondition(b));
    let rank = 0;
    const rows = n.branches.map((b, i) => {
      const target = e(scene(b.to)?.name);
      const isDefault = i === fallback;
      const badge = isDefault ? '兜底 · 默认路线' : `优先 ${++rank} · ${hasCondition(b) ? e(flagDesc(b)) : '待设条件'}`;
      return `<div class="beatRule" data-branch-id="${e(b.id)}" ${isDefault ? 'data-default' : ''}>
        <div class="ruleDest"><span>${badge}</span><b class="sdDestLabel">${target}</b></div>
        <div class="ruleTools">
        ${isDefault ? '' : `<button type="button" data-priority title="上移，优先判断这条路线" aria-label="提高${target}的判断优先级">${upIcon}</button>`}
        ${rowTools(i, b)}</div></div>`;
    });
    const [last] = rows.splice(fallback, 1);
    rows.push(last);
    const hint =
      n.branches.length < 2
        ? '<div class="condTip">点击「添加路线」连接至少两条路线，再用「设条件」设置判断门槛。</div>'
        : '<p>如果都不满足，进入最后一条默认路线。</p>' +
          (n.branches.filter((b) => !hasCondition(b)).length > 1
            ? '<p>标为「待设条件」的路线目前也会作为保底分支。</p>'
            : '');
    return `${hint}<div class="beatRules" data-fallback-index="${fallback}">${rows.join('')}</div>`;
  }
  host.addEventListener('click', (ev) => {
    const target = ev.target.closest('[data-priority]');
    if (!target) return;
    const row = target.closest('.beatRule'),
      list = row.parentNode;
    const before = row.previousElementSibling;
    if (!before) return;
    list.insertBefore(row, before);
    let rank = 0;
    list.querySelectorAll('.beatRule').forEach((r, i) => {
      const fallback = Number(list.dataset.fallbackIndex);
      const index = r.hasAttribute('data-default') ? fallback : i >= fallback ? i + 1 : i;
      r.querySelectorAll('[data-ordinal]').forEach((el) => (el.dataset.ordinal = String(index)));
      const labelEl = r.querySelector('.ruleDest span');
      if (labelEl && !r.hasAttribute('data-default'))
        labelEl.textContent = labelEl.textContent.replace(/^优先 \d+/, `优先 ${++rank}`);
    });
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.focus();
  });
  function nextCaption() {
    return '';
  }
  function body(n, key, moves) {
    switch (n.kind) {
      case 'condition':
        return conditional(n);
      case 'video':
        return StoryTools.videoFields() + nextCaption(n);
      case 'variable': {
        const refVars = typeof varsOf === 'function' ? varsOf(project) : project.variables || [];
        const pills = refVars.length
          ? `<div class="sdVarStrip"><small>当前状态表：</small>${refVars.map((v) => `<span>${e(v.name)} <em>初值 ${v.initial ?? 0}</em></span>`).join('')}</div>`
          : '';
        return StoryTools.variableFields(n.setVariable) + pills + nextCaption(n);
      }
      case 'ending':
        return (
          DialoguePages.html(ctx, n, false, {
            title: '尾声与结局字幕',
            hint: '按幕展示结局对白或判词 · 末页触发落幕卡',
          }) + '<p class="sdEmptyHint">每一结局都可以包含台词、旁白与历史判词，不止是一句话。</p>'
        );
    }
    const line = `<label>${{ dialogue: '角色台词', ai: '角色开场白', choice: '向玩家提问' }[n.kind]}<textarea data-ucline rows="3" maxlength="1500">${e(n.line)}</textarea></label>`;
    if (n.kind !== 'dialogue') return line + decision(n, key, moves);
    const first = n.branches[0];
    return (
      DialoguePages.html(ctx, n) +
      (first
        ? `<label><span class="previewAct">末页说完后的动作<button type="button" data-wf="motions">${icon('play', 13)}动作库与预览</button></span>
       <select data-ucaction aria-label="对话动作">${actionOptions(n, key, first.actionId)}</select></label>`
        : '<p class="sdEmptyHint">在画布从本节点右侧拖线连接到下一节点后，可设置说完台词时的动作。</p>')
    );
  }
  // Only offer changes that preserve the authored routes and performance.
  function convertible(n) {
    const kinds = [n.kind];
    if (['choice', 'ai'].includes(n.kind)) kinds.push(n.kind === 'ai' ? 'choice' : 'ai');
    if (['dialogue', 'ending'].includes(n.kind)) {
      if (!n.branches[0]?.actionId) kinds.push('choice', 'ai');
      if (!n.branches.length) kinds.push(n.kind === 'ending' ? 'dialogue' : 'ending');
    }
    if (['choice', 'ai'].includes(n.kind) && !n.branches.length) kinds.push('dialogue', 'ending');
    if (n.kind === 'condition' && !n.branches.some((b) => !b.direct)) kinds.push('choice');
    if (n.kind === 'choice' && n.mode === 'fixed') kinds.push('condition');
    return kinds;
  }
  function render(n) {
    const bookmark = chapterEditorBookmark(q('[data-edit-node]'), n.id);
    const direction = SceneDirection.read(n),
      key = direction?.key || '',
      kinds = convertible(n);
    const label =
      n.kind === 'condition'
        ? '添加路线'
        : n.kind === 'ending'
          ? '接着写'
          : ['ai', 'choice'].includes(n.kind)
            ? '添加选项'
            : '接下一节点';
    queueMicrotask(() => {
      const root = q('[data-edit-node]');
      if (root?.dataset.editNode !== n.id) return;
      DialoguePages.bind(root, ctx);
      StoryTools.bindVariable(root);
      StoryTools.bindVideo(root, n);
      if (ctx.shell.classList.contains('storyDesk') && !root.querySelector('.sdCrumb'))
        setupChapterEditor(root, n, bookmark);
    });
    return `<section class="ueditor beatEditor" data-edit-node="${e(n.id)}">
      <header>${button('cancel', icon('back', 16) + '剧情总览')}<i>/</i>
        ${
          kinds.length > 1
            ? `<select data-edit-kind aria-label="节点类型" title="保存后更改节点类型">${pick(
                kinds.map((k) => [k, kindNames[k]]),
                n.kind,
              )}</select>`
            : `<b>${kindNames[n.kind]}</b>`
        }
        <span class="wsp"></span>${!chapterDesk() && (isActor(n) || n.kind === 'ending') ? `<button data-cmd="picture">${icon('image', 16)}分镜</button>` : ''}
      </header>
      <div class="stageplan"><div class="beats">
        <div class="noviceBanner"><b>${e(kindNames[n.kind])}</b><span>${e(guideMap[n.kind] || '')}</span></div>
        <div class="noviceGroup">
          <div class="stepHead"><span>1</span><b>核心剧情与走向</b><small>新手只需填写这里</small></div>
          <div class="${isActor(n) && n.kind !== 'dialogue' ? 'beatMeta' : 'beatName'}"><label>节点名称<input data-beat-name value="${e(n.name)}" maxlength="300"></label>
          ${isActor(n) && n.kind !== 'dialogue' ? `<label>出场角色<select data-scene-role aria-label="本场出场角色">${ctx.castOptions(key)}</select></label>` : ''}</div>
          ${body(n, key, direction?.moves || [])}
        </div>
        ${
          shotSelect || n.kind === 'choice' || ['choice', 'ai'].includes(n.kind)
            ? `<div class="advGroup">
          <div class="stepHead"><span>2</span><b>演出与进阶参数</b><small>不懂可全保持默认</small></div>
          <div class="advGrid">
            ${shotSelect ? shotSelect(n.id) : ''}
            ${n.kind === 'choice' ? `<label class="timeoutPick">答题限时<small>0 为不限（2-30秒）</small><input type="number" min="0" max="30" step="1" data-node-timeout value="${e(n.timeout || 0)}"></label>` : ''}
            ${['choice', 'ai'].includes(n.kind) ? advDecision(n, key, direction?.moves || []) : ''}
          </div>
        </div>`
            : ''
        }
        <label data-convert-wrap hidden></label><small data-convert-hint hidden>保存后将切换节点类型，现有内容和连接会保留。</small>
      </div></div>
      <footer>${['choice', 'ai', 'condition'].includes(n.kind) ? button('child', icon('plus', 15) + label) : ''}<span class="wsp"></span>
      ${button('try', icon('play', 14) + '试演')}${button('save', '保存修改', 'wprimary')}</footer></section>`;
  }
  const selectedMoves = () => [...host.querySelectorAll('[data-player-move]:checked')].map((el) => el.value);
  host.addEventListener('change', (ev) => {
    const section = ev.target.closest('[data-edit-node]');
    if (!section) return;
    if (ev.target.matches('[data-scene-role]')) {
      const choices = section.querySelector('.playerMoves');
      if (choices)
        choices.innerHTML = picker(scene(section.dataset.editNode), ev.target.value, selectedMoves());
      return;
    }
    if (!ev.target.matches('[data-edit-kind]')) return;
    q('[data-convert-hint]').hidden = ev.target.value === scene(section.dataset.editNode)?.kind;
  });
  function convert(n, type) {
    if (!type || type === n.kind) return;
    if (!convertible(n).includes(type)) throw Error('当前节点的条件或动作无法直接转换，请先检查设置。');
    if (n.pages && !['dialogue', 'ending'].includes(type)) throw Error('请保留这段分页对白，另接一个节点。');
    if (n.kind === 'dialogue' && n.branches[0]) {
      const b = n.branches[0];
      if (b.actionId) throw Error('请先取消台词后的动作，再转换节点。');
      const text = scene(b.to).name;
      Object.assign(b, {
        name: text,
        example: text,
        keywords: openingStory.words(text),
        line: '',
        direct: true,
      });
    }
    n.kind = type;
    if (type !== 'choice') delete n.timeout;
    n.mode = type === 'ai' ? 'free' : 'fixed';
    if (type !== 'ai') delete n.pulse;
  }
  function apply(p, n) {
    const pages = ['dialogue', 'ending'].includes(n.kind) ? DialoguePages.read(host, ctx) : null;
    const key = pages?.at(-1)?.key || q('[data-scene-role]')?.value || '',
      role = ctx.roleBy(key);
    if (key && !role) throw Error('未找到本场角色，请重新选角。');
    const moves = selectedMoves();
    n.name = q('[data-beat-name]').value.trim() || n.name;
    if (pages) DialoguePages.assign(n, pages);
    else if (q('[data-ucline]')) {
      const text = q('[data-ucline]').value.trim();
      if (!text) throw Error('请填写节点内容。');
      StoryTools.setBranchLine(n, text);
    }
    if (n.kind === 'variable') {
      n.setVariable = StoryTools.setOperation(p, StoryTools.operationInput(host));
      StoryTools.setBranchLine(n, StoryTools.variableSummary(p, n.setVariable));
    } else if (n.kind === 'video') {
      Object.assign(n, StoryTools.readVideo(host));
      StoryTools.setBranchLine(n, n.videoName);
    } else if (n.kind === 'condition') {
      const order = [...host.querySelectorAll('[data-branch-id]')].map((r) => r.dataset.branchId);
      const byId = new Map(n.branches.map((b) => [b.id, b]));
      if (order.length !== n.branches.length || order.some((id) => !byId.has(id)))
        throw Error('路线已改变，请重新选择节点。');
      // Keep the default at its original index, so pending edits cannot
      // accidentally change the branch a rule button refers to.
      n.branches = order.map((id) => byId.get(id));
      const fallback = n.branches.pop();
      if (fallback) n.branches.splice(Number(q('.beatRules').dataset.fallbackIndex), 0, fallback);
    } else if (n.kind === 'dialogue') {
      if (n.branches[0]) {
        const b = n.branches[0];
        b.actionId = q('[data-ucaction]').value;
        ctx.ensureActions(p, key, [b.actionId], n.pose);
      }
    } else if (['choice', 'ai'].includes(n.kind)) {
      n.mode = q('[data-freedom]').value;
      if (n.mode !== 'free') delete n.pulse;
      if (n.kind === 'ai') {
        n.goal = q('[data-ai-goal]').value.trim();
        const facts = q('[data-ai-facts]')?.value.trim() || '';
        if (facts) n.facts = facts;
        else delete n.facts;
      }
      const labels = [...host.querySelectorAll('[data-option]')].map((a) => a.value.trim());
      if (new Set(labels).size !== labels.length) throw Error('各个选项需要不同的文字。');
      labels.forEach((txt, i) => StoryTools.renameOption({ branches: [] }, n.branches[i], txt));
      ctx.ensureActions(p, key, moves, n.pose);
    }
    for (const btn of host.querySelectorAll('[data-retarget].sdStaged')) {
      const branch = n.branches.find((b) => b.id === btn.dataset.retarget);
      if (!branch) throw Error('路线发生变化，请重新选择去向。');
      StoryTools.retarget(p, n, branch, btn.dataset.targetId);
    }
    convert(n, q('[data-edit-kind]')?.value);
    const tEl = q('[data-node-timeout]');
    if (tEl) {
      const secs = Number(tEl.value);
      if (tEl.validity.badInput || !Number.isInteger(secs) || (secs && (secs < 2 || secs > 30))) {
        tEl.focus();
        throw Error('限时须为 2 到 30 秒的整数，填 0 关闭。');
      }
      if (secs && n.kind === 'choice') n.timeout = secs;
      else delete n.timeout;
    }
    if (onShotSave && q('[data-node-shot]')) onShotSave(n.id, q('[data-node-shot]').value);
    if (!isActor(n)) return;
    return {
      id: n.id,
      key,
      driver: key ? role.driverId || '' : '',
      name: key ? pages?.at(-1)?.name || q('[data-scene-role]').selectedOptions[0].textContent : '',
      moves,
    };
  }
  return { supports, render, apply };
}
