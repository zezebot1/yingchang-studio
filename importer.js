/* Script import uses a dialog-scoped form. The source is sent to a model only by the Send button. */
(function () {
  'use strict';

  const sample = `《未寄出的信》
角色：江禾
背景：外婆搬家前留下一封写给老友的信，地址只写了半行。
第一场 雨夜
江禾：还有十分钟就收件了。要寄出去吗？

选项：寄吧，去问问老邮递员。 → 投递
关键词：寄吧，邮递员，问问，寄出去
江禾（期待）：他认得外婆的字，也许能找到这个人。
动作：装入信封

选项：先收好，等外婆回来。 → 暂存
关键词：收好，等等，等外婆，暂存
江禾（轻声）：那就留给她亲手写完。
动作：合上抽屉

结局 投递
门铃响了。老邮递员看了一眼信封，笑着报出了另一半地址。

结局 暂存
第二天，外婆拿起笔，在空白处写下了你家的门牌号。`;

  const btn = (key, label, cls = '', more = '') =>
    '<button type="button" data-imp="' + key + '" class="' + cls + '" ' + more + '>' + label + '</button>';
  const field = (id, label, hint, type = 'text', limit = 300) =>
    `<label>${label}<input type="${type}" id="imp-${id}" placeholder="${hint}" maxlength="${limit}" autocomplete="${id === 'key' ? 'new-password' : 'off'}" spellcheck="false"></label>`;
  const num = n => String(n).padStart(2, '0');
  const describe = (s, limit = 90) => s.length > limit ? s.slice(0, limit) + '…' : s;

  const codexLocal = ['http://127.0.0.1:4173','http://localhost:4173'].includes(location.origin);
  const bridge = 'http://127.0.0.1:4174';
  function markup(actions, proxy) {
    return `<div class="importer">
      <div class="im-top">
        <div class="im-logo">${icon('script', 21)}</div>
        <div><h2 id="modalTitle">导入剧本</h2><p id="imp-note">先预览识别出的节点和分支，确认后再创建项目。</p></div>
        ${btn('close', icon('close', 18), 'im-icon', 'aria-label="关闭"')}
      </div>
      <div class="im-scroll">
      <div id="imp-config" class="im-split">
        <div id="imp-source">
          <div class="im-between"><h3>剧本原文</h3>${btn('sample', '插入示例', 'im-textBtn')}</div>
          <input type="file" hidden id="imp-file" accept=".txt,.md,.markdown,.fountain,.fdx,.docx">
          ${btn('file', icon('folder', 21) + '<span><strong>选择文件</strong> 或拖到这里<small>DOCX、TXT、Markdown、Fountain、FDX</small></span>', 'im-drop')}
          <label for="imp-text" class="im-quiet">粘贴或编辑原文<span id="imp-size"></span></label>
          <textarea id="imp-text" rows="9" aria-label="剧本原文" spellcheck="false" placeholder="粘贴剧本，或点击「插入示例」查看格式。"></textarea>
          <div class="im-meta">${field('title', '作品名称', '从原文识别')}${field('actor', '主演', '从原文识别')}${field('actorId', '数字人 ID', '可选')}</div>
        </div>
        <div class="im-options">
          <h3>编排方式</h3>
          <div class="im-switch">${btn('local', '本地解析')}${btn('ai', '大模型编排')}</div>
          <div id="imp-local">
            <p>按原文顺序识别章节、场景、对白和选项。请将章节标题单独写一行，例如「第一章 雨夜」。</p>
            <label>普通场景的对话方式<select id="imp-dialogue"><option value="guided">自由对话 · 自动匹配动作</option><option value="free">开放即兴 · 允许临时支线</option><option value="fixed">固定演出 · 使用原稿台词</option></select></label>
            <p>启用演出模型后即可自由输入。角色按场景姿态选动作，剧情操作由原稿控制。</p>
            <div class="im-help">
              <h4>分支写法</h4>
              <p>每个选项用箭头指向场次或结局。把角色的回应和动作写在下一行。</p>
              <div class="im-code">选项：先收好。 → 暂存<br>江禾：等她回来再说。<br>动作：合上抽屉<br><br>结局 暂存<br>第二天，外婆回来了。</div>
              <details class="im-rules">
                <summary>如何写支线和到访条件？</summary>
                <p>在场景标题下写支线名，同章同名的场景归为一组。公共场景留空。</p>
                <div class="im-code">第二场 书房<br>支线：录音线</div>
                <p>在后续选项下写一个先前到访的场景。场名重复时带上章名。每场至少保留一个无条件选项。</p>
                <div class="im-code">选项：听录音 → 放映室<br>到访：第一章·书房<br>选项：回家 → 暂存</div>
              </details>
            </div>
            <p>一次只由一名数字人出镜，其他角色的对白会作为玩家回答，请在预览时核对。</p>
          </div>
          <div id="imp-ai" hidden>
            <label class="im-expand">
              <input type="checkbox" id="imp-expandRoutes">
              <span>扩写多支线<small>让模型按剧情需要设计同章不同经历，让早先的选择影响后续章节。关闭时保留原有支线。</small></span>
            </label>
            ${proxy || codexLocal ? '<label>模型来源<select id="imp-route">'+(proxy?'<option value="proxy">工作台服务</option>':'')+(codexLocal?'<option value="codex">Codex · 使用本机登录</option>':'')+'<option value="direct">自填兼容接口</option></select></label>' : ''}
            <div id="imp-direct">
              ${field('url', '完整对话接口地址', 'https://…/v1/chat/completions', 'url', 2048)}
              <div class="im-pair">${field('model', '模型名称', '服务提供的标识')}${field('key', '访问密钥', '可选', 'password', 4096)}</div>
              <p>使用支持跨域的兼容接口。远端仅支持 HTTPS。关闭窗口后清除密钥。</p>
            </div>
            <label>编排要求<textarea id="imp-instruction" rows="3" maxlength="1500" placeholder="例如，保留结局，在第二场增加两条追问分支。"></textarea></label>
            <div id="imp-destination"></div>
          </div>
          <details class="im-library">
            <summary>当前动作库 <span>${actions.length} 项</span></summary>
            <div>${actions.map(a => '<p>' + esc(a.label) + ' <code>' + esc(a.id) + '</code></p>').join('') || '暂无动作，可在创建后添加。'}</div>
          </details>
        </div>
      </div>
      <div id="imp-preview" hidden></div>
      </div>
      <div class="im-bottom">
        <div id="imp-error" role="alert" hidden></div>
        <div class="im-controls"><p id="imp-status" role="status"></p>
          <div>${btn('edit', '返回修改', 'im-plain', 'hidden')}${btn('dismiss', '取消', 'im-plain')}${btn('run', '预览编排', 'im-go')}${btn('apply', '创建新工程', 'im-go', 'hidden')}</div>
        </div>
      </div>
    </div>`;
  }

  function endpoint(raw) {
    let value;
    try { value = new URL(raw); } catch { throw Error('请填写完整的模型接口地址。'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(value.hostname);
    if (value.protocol !== 'https:' && !(local && value.protocol === 'http:'))
      throw Error('远端请使用 HTTPS，只有本机地址可用 HTTP。');
    if (!/^https?:\/\//i.test(raw) || value.username || value.password || value.hash ||
        /[\s\\]/.test(raw) || [...value.searchParams.keys()].some(k => /key|token|secret|auth|password/i.test(k)))
      throw Error('地址不能包含登录信息、密钥或片段。请在单独的密钥栏填写凭据。');
    if (value.pathname === '/') throw Error('请填写完整对话接口地址，包含服务指定的请求路径。');
    return value.href;
  }

  async function readResponse(response) {
    const max = 8 * 1024 * 1024;
    if (!response.body || Number(response.headers.get('Content-Length')) > max)
      throw Error('模型返回为空或超过 8 MiB，请缩短剧本后重试。');
    const reader = response.body.getReader(), chunks = [];
    let length = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > max) {
        reader.cancel().catch(() => {});
        throw Error('模型回复超过 8 MiB，请按幕拆分。');
      }
      chunks.push(value);
    }
    try { return JSON.parse(await new Blob(chunks).text()); }
    catch { throw Error('未收到有效的 JSON 回复，请检查模型接口和编排要求。'); }
  }

  async function arrangeRemote(input, route, signal) {
    const { proxy, codex, url, model, key } = route;
    const headers = { 'Content-Type': 'application/json' };
    if (proxy || codex) headers['X-Ying-Client'] = 'studio';
    else if (key) headers.Authorization = 'Bearer ' + key;
    const data = proxy || codex ? input : window.YingModel.requestBody(input, model);
    let response;
    try {
      if(codex){
        const status=await fetch(bridge+'/ready',{credentials:'omit',cache:'no-store',redirect:'error',signal,referrerPolicy:'no-referrer'});
        const ready=await status.json();
        if(!status.ok||ready.name!=='ying-codex-import'||!ready.available)throw Error();
      }
      response = await fetch(url, {
        method: 'POST', headers, body: JSON.stringify(data), signal, cache: 'no-store',
        mode: proxy ? 'same-origin' : 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
    } catch {
      if(codex)throw Error('请先在「映场服务」中运行 start-codex-import.cmd，确认 Codex 已登录后再试。');
      throw Error(proxy ? '无法连接工作台服务，请检查本地服务是否正常。' :
        '无法连接该模型。请检查地址、跨域授权和网络，接口不能重定向。');
    }
    if (!response.ok) {
      if (proxy || codex) {
        const body = await readResponse(response);
        if (typeof body.error === 'string') throw Error(describe(body.error, 400));
      }
      response.body?.cancel().catch(() => {});
      const hints = { 401: '请检查密钥。', 403: '请检查模型权限。', 404: '请检查接口路径和模型名称。', 429: '请检查额度或稍后再试。' };
      throw Error('接口返回 HTTP ' + response.status + '。' + (hints[response.status] || '请检查服务配置。'));
    }
    const raw = await readResponse(response);
    if (key && JSON.stringify(raw).includes(key)) throw Error('接口回复中包含访问凭据，已停止导入。');
    return proxy || codex ? raw : window.YingModel.decode(raw, input);
  }

  function previewDirectory(project) {
    if (window.StoryGraph?.build) return window.StoryGraph.build(project);
    // Standalone preview only needs a directory and an ID index, not the full jump graph.
    const groups = (project.chapters || [{ id: '' }]).map(c => ({ ...c, indices: [] }));
    const byGroup = new Map(groups.map(g => [g.id, g]));
    const byId = new Map();
    project.nodes.forEach((node, i) => {
      byId.set(node.id, i);
      byGroup.get(node.chapterId ?? '').indices.push(i);
    });
    return { groups, byId };
  }

  function open({ actions = [], server = null, apply, initialFile = null, inCanvas = false, leadName = '' }) {
    const modal = document.getElementById('dialog');
    const proxyEnabled = !!server?.ready && /^https?:$/.test(location.protocol);
    modal.innerHTML = markup(actions, proxyEnabled);
    const root = modal.firstElementChild;
    const $ = id => root.querySelector('#imp-' + id);
    const button = name => root.querySelector('[data-imp="' + name + '"]');
    const value = name => $(name).value.trim();
    const source = $('text'), preview = $('preview'), scroll = root.querySelector('.im-scroll');
    const usesProxy = () => proxyEnabled && $('route').value === 'proxy';
    const usesCodex=()=>codexLocal && $('route')?.value==='codex';
    let fileTitle = '';
    // Only adapt the built-in canvas example. Imported directions stay verbatim.
    const actorSample = () => {
      if (!inCanvas) return sample;
      const cue = id => actions.find(a => a.id === id)?.label;
      return sample
        .replaceAll('江禾', () => leadName || '江禾')
        .replace('动作：装入信封', () => cue('nod_soft') ? '动作：' + cue('nod_soft') : '')
        .replace('动作：合上抽屉', () => cue('look_down') ? '动作：' + cue('look_down') : '');
    };
    let ai = false, result, task = null, saved = null, previousURL = '', byID, byAction, byChapter, byVariable;
    const alive = () => root.isConnected && modal.open;
    const issue = (s = '') => {
      $('error').hidden = !s;
      $('error').textContent = s;
    };
    function count() {
      const max = ai ? 40000 : 200000;
      $('size').textContent = source.value.length.toLocaleString('zh-CN') + ' / ' + (ai ? '4' : '20') + ' 万字';
      $('size').classList.toggle('im-overflow', source.value.length > max);
    }
    function destination() {
      let address = '';
      if(usesCodex()){
        $('destination').textContent='经本机 Codex 登录发送至 OpenAI，使用当前账号额度。仅用于导入编排，不会启用玩家实时对话。';
        return;
      }
      if (usesProxy()) {
        address = location.origin + '/api/arrange　→　' + server.model;
      } else {
        try { address = endpoint(value('url')); } catch {}
      }
      $('destination').textContent = address ? '将发送至 ' + address : '请先填写目标服务地址和模型名称。';
    }
    function refreshMode(useModel) {
      ai = useModel;
      button('local').setAttribute('aria-pressed', String(!ai));
      button('ai').setAttribute('aria-pressed', String(ai));
      $('local').hidden = ai;
      $('ai').hidden = !ai;
      $('direct').hidden = usesProxy() || usesCodex();
      if (usesProxy() || usesCodex()) $('key').value = '';
      $('note').textContent = inCanvas ? '先预览章节和选项，确认后导入当前画布。' : '先预览识别出的节点和分支，确认后再创建项目。';
      button('run').textContent = ai ? (usesCodex()?'发送至 Codex 并编排':'发送并编排') : '预览编排';
      $('status').textContent = ai ? '点击发送后，模型将收到原文、角色信息、编排要求和动作定义。' : '只在当前浏览器解析，不上传原稿。';
      count();
      destination();
      issue();
    }
    function busy(status, type) {
      const yes = !!status;
      root.setAttribute('aria-busy', String(yes));
      for (const el of root.querySelectorAll('.im-scroll button,.im-scroll input,.im-scroll textarea,.im-scroll select'))
        el.disabled = yes;
      button('apply').disabled = button('run').disabled = yes;
      button('edit').disabled = yes;
      button('dismiss').disabled = button('close').disabled = type === 'save';
      button('dismiss').hidden = !yes && !preview.hidden;
      button('dismiss').textContent = yes ? '停止' : '取消';
      if (status) $('status').textContent = status;
      else if (preview.hidden) refreshMode(ai);
      else $('status').textContent = '创建后可逐场编辑和排演。';
    }
    function release() {
      const active = task;
      task = null;
      if (active) {
        active.controller.abort();
        clearTimeout(active.timer);
      }
    }
    function begin(type, note) {
      const active = { type, controller: new AbortController() };
      task = active;
      issue();
      busy(note, type);
      return active;
    }
    function finish(active, problem) {
      if (!alive() || active !== task) return false;
      clearTimeout(active.timer);
      task = null;
      busy('');
      issue(problem);
      return true;
    }
    function close() {
      release();
      $('key').value = '';
      saved = result = null;
      if (alive()) modal.close();
    }
    function replaceText(text, label, name = '') {
      if (source.value && source.value !== text) saved = { text: source.value, label: root.querySelector('.im-drop span').innerHTML, fileTitle };
      if (inCanvas) {
        fileTitle = name;
        $('title').placeholder = fileTitle ? '未署名时用「'+fileTitle+'」' : '从原文识别';
      }
      source.value = text;
      source.scrollTop = 0;
      if (label) root.querySelector('.im-drop span').innerHTML = label;
      button('sample').textContent = saved ? '恢复原文' : '插入示例';
      count();
      issue();
    }
    async function file(files) {
      if (!files?.length || task || !preview.hidden) return;
      if (files.length !== 1) return issue('请逐份导入剧本。');
      // Clearing the file input also clears its live FileList.
      const selected = files[0];
      const active = begin('file', '正在读取本机文件…');
      try {
        const text = await window.Arrange.readFile(selected);
        if (finish(active)) {
          const name = selected.name.replace(/\.[^.]+$/,'').replace(/^《(.+)》$/,'$1').trim().slice(0,160);
          replaceText(text, '<strong>' + esc(describe(selected.name, 50)) + '</strong><small>点击更换，或拖入另一份剧本</small>', name);
        }
      } catch (e) { finish(active, e.message); }
    }

    function displayNode(index) {
      const { project, sources } = result, node = project.nodes[index];
      if (!node) return;
      const raw = Object.prototype.hasOwnProperty.call(sources, node.id) ? sources[node.id] : '';
      const dest = b => byID.get(b.to);
      const visitLabel = id => {
        const i = byID.get(id), prior = project.nodes[i], group = byChapter.get(prior.chapterId);
        return [group?.label, num(i + 1) + ' ' + prior.name].filter(Boolean).join(' / ');
      };
      const chapter = byChapter.get(node.chapterId);
      const mode = {fixed:'固定演出',guided:'自由对话',free:'开放即兴'}[node.mode];
      const notes = [
        chapter && [chapter.label, chapter.goal].filter(Boolean).join('　·　'),
        node.route && '支线　' + node.route,
        [mode, node.goal, node.mode==='free' && node.pulse && '即兴影响「' + byVariable.get(node.pulse) + '」'].filter(Boolean).join('　·　'),
        node.facts && '已知事实　' + node.facts
      ].filter(Boolean);
      $('select').value = String(index);
      root.querySelectorAll('[data-scene]').forEach(b => b.setAttribute('aria-current', String(Number(b.dataset.scene) === index)));
      const view = $('detail');
      view.innerHTML = `${notes.map(s => '<p class="im-context">' + esc(s) + '</p>').join('')}
        <h3><span>${node.kind==='dialogue'?'对话':node.kind==='choice'?'选择':node.ending ? '结局' : '场景'} ${num(index + 1)}</span>${esc(node.name)}</h3>
        <p class="im-quote">${esc(node.line)}</p>
        ${node.branches.map((b, i) => node.kind==='dialogue'?`<div class="im-branch"><div><b>自动播放 ${esc(byAction.get(b.actionId)||'')}</b>${btn('to',icon('arrow',14)+esc(project.nodes[dest(b)].name),'im-textBtn','data-to="'+dest(b)+'"')}</div></div>`:`<div class="im-branch">
          <div><b>${num(i + 1)}　${esc(b.name)}</b>${btn('to', icon('arrow', 14) + esc(project.nodes[dest(b)].name), 'im-textBtn', 'data-to="' + dest(b) + '"')}</div>
          <p><span>玩家</span><span>${esc(b.example)}</span></p>
          ${b.direct?'':'<p><span>回应</span><span>'+esc(b.line)+'</span></p>'}
          <p class="im-sub"><span>表演</span><span>${esc(b.emotion)} · ${esc(byAction.get(b.actionId) || (['free','guided'].includes(node.mode)&&!Object.hasOwn(node,'gestures')?'未绑定 · AI 可选':'仅对话'))}</span></p>
          <p class="im-sub"><span>关键词</span><span>${esc(b.keywords)}</span></p>
          ${b.requires ? '<p class="im-sub"><span>到访</span><span>需先到访「' + esc(visitLabel(b.requires)) + '」</span></p>' : ''}
          ${b.gate ? '<p class="im-sub"><span>条件</span><span>' + esc(byVariable.get(b.gate.key)) + ' ≥ ' + b.gate.min + '</span></p>' : ''}
          ${b.effect ? '<p class="im-sub"><span>影响</span><span>' + esc(byVariable.get(b.effect.key)) + ' ' + (b.effect.delta > 0 ? '+' : '') + b.effect.delta + '</span></p>' : ''}
        </div>`).join('')}
        <details class="im-reference"><summary>对照原文</summary><p>${esc(raw || '未找到对应原文，请核对是否为新增情节。')}</p></details>`;
      view.scrollTop = 0;
    }
    function review(data) {
      const { project, warnings = [] } = data, nodes = project.nodes;
      const total = nodes.reduce((sum, n) => sum + n.branches.length, 0);
      const { groups, byId } = previewDirectory(project);
      byID = byId;
      byAction = new Map(project.actions.map(a => [a.id, a.label]));
      byVariable = new Map((project.variables || []).map(v => [v.id, v.name]));
      byChapter = new Map(groups.filter(c => c.id).map((c,i) => [c.id, {label:'第 ' + num(i + 1) + ' 章 · ' + c.title, goal:c.goal}]));
      result = data;
      const labels = nodes.map((n, i) => num(i + 1) + '　' + (n.ending ? '结局 · ' : '') + esc(n.name) +
        (n.route ? ' · ' + esc(n.route) : ''));
      const routeCount = groups.reduce((sum, group) => sum + new Set(
        group.indices.map(i => nodes[i].route).filter(Boolean),
      ).size, 0);
      const list = [], options = [];
      for (const { id, indices } of groups) {
        if (id) {
          const label = esc(byChapter.get(id).label + (indices.length ? '' : ' · 暂无场景'));
          list.push('<div class="im-chapter">' + label + '</div>');
          options.push('<optgroup label="' + label.replace(/"/g, '&quot;') + '">');
        }
        // Keep the original project index in both controls, including after a chapter reorder.
        for (const i of indices) {
          list.push(btn('scene', labels[i], '', 'data-scene="' + i + '"'));
          options.push('<option value="' + i + '">' + labels[i] + '</option>');
        }
        if (id) options.push('</optgroup>');
      }
      preview.innerHTML = `<div class="im-summary"><h3>${esc(project.title)}</h3>
        <p>${esc(project.actor)}　·　${byChapter.size ? byChapter.size + ' 章　·　' : ''}${routeCount ? routeCount + ' 条支线　·　' : ''}${nodes.length} 个节点　·　${total} 条分支　·　${nodes.filter(n => n.ending).length} 个结局</p>
        ${byVariable.size ? '<p>初始值　' + project.variables.map(v=>esc(v.name)+' '+v.initial).join('　·　') + '</p>' : ''}
        <p>${esc(project.setup)}</p>${usesCodex()&&ai&&data.script?btn('saveText','下载编排后的 TXT','im-textBtn'):''}</div>
        ${warnings.length ? `<details class="im-warnings" open><summary>需要核对 · ${warnings.length} 项</summary><div>${warnings.map(w => '<p>' + esc(w) + '</p>').join('')}</div></details>` : ''}
        <div class="im-review">
          <div id="imp-list">${list.join('')}</div>
          <select id="imp-select" aria-label="切换场景">${options.join('')}</select>
          <div id="imp-detail"></div>
        </div>`;
      $('note').textContent = '预览编排，逐场核对角色回应、动作和分支去向。';
      $('config').hidden = button('run').hidden = button('dismiss').hidden = true;
      preview.hidden = button('apply').hidden = button('edit').hidden = false;
      displayNode(0);
      busy('');
      scroll.scrollTop = 0;
    }
    function edit() {
      result = null;
      preview.replaceChildren();
      preview.hidden = button('apply').hidden = button('edit').hidden = true;
      $('config').hidden = button('run').hidden = button('dismiss').hidden = false;
      refreshMode(ai);
      scroll.scrollTop = 0;
    }
    async function run() {
      const active = begin('parse', ai ? '模型编排中，请稍候…' : '正在识别场景…');
      try {
        const text = source.value, actorId = value('actorId');
        if (!text.trim()) throw Error('请选择文件或先粘贴剧本原文。');
        if (text.length > (ai ? 40000 : 200000)) throw Error('剧本太长，请按幕分开导入。');
        if (actorId && !/^[\w-]+$/.test(actorId)) throw Error('数字人 ID 只能使用英文字母、数字、下划线和短横线。');
        const input = { text, title: value('title'), actor: value('actor'), actorId, actions };
        let data;
        if (ai) {
          input.instruction = value('instruction');
          if ($('expandRoutes').checked) input.expandRoutes = true;
          const proxy = usesProxy(), codex=usesCodex();
          if(codex && !input.actor && leadName)input.actor=leadName;
          const url = codex ? bridge+'/arrange' : proxy ? new URL('/api/arrange', location.origin).href : endpoint(value('url'));
          const model = codex ? 'Codex' : proxy ? server.model : value('model');
          if (!model) throw Error('请填写模型名称。');
          const key = proxy || codex ? '' : value('key');
          if (key && !/^[\x21-\x7e]+$/.test(key)) throw Error('请检查密钥，去掉空格或特殊字符。');
          active.timer = setTimeout(() => {
            active.controller.abort();
            finish(active, '模型响应超时，请缩短原文或稍后再试。');
          }, proxy ? 125000 : 120000);
          data = await arrangeRemote(input, { proxy, codex, key, url, model }, active.controller.signal);
        } else {
          data = window.Arrange.parse(text, {...input,fileTitle,beatFlow:true});
          for(const n of data.project.nodes)if(!n.ending&&!n.mode)n.mode=modal.querySelector('#imp-dialogue').value;
        }
        if (task !== active || !alive()) return;
        const errors = window.checkProject(data?.project);
        if (errors.length) throw Error(errors.slice(0, 3).join(' '));
        if (!data.sources || typeof data.sources !== 'object' || Array.isArray(data.sources) ||
          !Array.isArray(data.warnings) || data.warnings.some(w => typeof w !== 'string'))
          throw Error('没有收到有效的场景原文与校对提示。');
        review(data);
        finish(active);
      } catch (e) { finish(active, e.message || '无法完成编排，请检查原文。'); }
    }
    async function create() {
      if (!result || preview.hidden) return;
      const active = begin('save', '正在创建工程…');
      try {
        const ok=await apply(result.project,source.value,result.sources,value('actor'));
        if (active !== task || !alive()) return;
        if (ok === false) return finish(active, '工程尚未创建，请检查后重试。');
        close();
      } catch (e) { finish(active, e.message || '无法创建工程，请重试。'); }
    }

    root.addEventListener('click', event => {
      const target = event.target.closest('button[data-imp]');
      if (!target || target.disabled || !root.contains(target)) return;
      const cmd = target.dataset.imp;
      if (cmd === 'close') return close();
      if (cmd === 'dismiss') {
        if (!task) return close();
        release();
        busy('');
        issue('已停止等待，原文已保留。');
        return;
      }
      if (task) return;
      switch (cmd) {
        case 'file': $('file').click(); break;
        case 'sample':
          if (saved) {
            const old = saved;
            replaceText(old.text, old.label, old.fileTitle);
            saved = null;
            button('sample').textContent = '插入示例';
          } else replaceText(actorSample(), '<strong>示例 · 未寄出的信</strong><small>点击更换，或拖入另一份剧本</small>');
          break;
        case 'local': case 'ai':
          refreshMode(cmd === 'ai');
          if (cmd === 'ai' && matchMedia('(max-width:760px)').matches)
            $('ai').scrollIntoView({ block: 'start' });
          break;
        case 'saveText': {
          if(!result?.script || !ai || !usesCodex())return;
          const link=document.createElement('a');
          const url=URL.createObjectURL(new Blob([result.script],{type:'text/plain;charset=utf-8'}));
          link.download=result.project.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,80)+'-Codex编排.txt';
          link.href=url;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
          break;
        }
        case 'run': run(); break;
        case 'apply': create(); break;
        case 'edit': edit(); break;
        case 'scene': case 'to': {
          const i = Number(target.dataset.scene ?? target.dataset.to);
          displayNode(i);
          const item = root.querySelector('[data-scene="' + i + '"]');
          if (item?.offsetWidth) item.scrollIntoView({ block: 'nearest' });
          else $('select').scrollIntoView({ block: 'start' });
        }
      }
    });
    root.addEventListener('input', event => {
      issue();
      if (event.target === source) count();
      if (event.target === $('url')) {
        if (value('url') !== previousURL && previousURL) $('key').value = '';
        previousURL = value('url');
        destination();
      }
    });
    root.addEventListener('change', event => {
      if (event.target === $('file')) {
        file(event.target.files);
        event.target.value = '';
      } else if (event.target === $('route')) refreshMode(true);
      else if (event.target === $('select')) displayNode(Number(event.target.value));
    });
    root.addEventListener('dragover', event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      if (!task && preview.hidden) root.classList.add('im-drag');
    });
    root.addEventListener('dragleave', event => {
      if (!root.contains(event.relatedTarget)) root.classList.remove('im-drag');
    });
    root.addEventListener('drop', event => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      root.classList.remove('im-drag');
      file(event.dataTransfer.files);
    });
    // The modal may also be closed through its native Escape action.
    function cleanup() {
      // A previous dialog's close event can arrive just after showModal().
      if (alive()) return;
      modal.removeEventListener('close', cleanup);
      release();
      $('key').value = '';
      if (modal.contains(root) && !modal.open) root.remove();
    }
    modal.addEventListener('close', cleanup);
    refreshMode(false);
    if (!modal.open) modal.showModal();
    scroll.scrollTop = 0;
    if(inCanvas){
      root.classList.add('canvasImport');
      const hint = root.querySelector('.im-code');
      if (hint) {
        const gesture = actions.find(a => a.id === 'look_down');
        hint.style.whiteSpace = 'pre-line';
        hint.textContent = '选项：先收好。 → 暂存\n'+(leadName || '江禾')+'：等她回来再说。\n'+
          (gesture ? '动作：'+gesture.label+'\n' : '')+'\n结局 暂存\n第二天，外婆回来了。';
      }
      const meta=root.querySelector('.im-meta');
      root.querySelector('.im-drop').after(meta);
      $('actorId').closest('label').hidden=true;
      $('actor').placeholder='跟随画布主演';
      meta.style.gridTemplateColumns='1fr 1fr';
      button('apply').textContent='导入当前画布';$('note').textContent='先预览章节和选项，确认后导入当前画布。';}
    if(initialFile) file([initialFile]);
  }
  window.Importer = { open };
})();
