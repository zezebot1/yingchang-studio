(function () {
  'use strict';

  const fields = {
    project: ['version', 'title', 'actor', 'actorId', 'setup', 'nodes', 'actions'],
    page: ['line'],
    node: ['id', 'name', 'line', 'ending', 'pose', 'branches'],
    branch: ['id', 'name', 'example', 'keywords', 'line', 'emotion', 'actionId', 'to'],
    action: ['id', 'label', 'from', 'to', 'shot', 'ms'],
    chapter: ['id', 'title', 'goal'],
    routeRule: ['id', 'to'],
    setVariable: ['key'],
    variable: ['id', 'name', 'initial'],
    gate: ['key', 'min'],
    effect: ['key', 'delta'],
  };
  const optional = {
    project: ['chapters', 'variables', 'flowDraft', 'roleColors'],
    chapter: ['routes', 'entryId'],
    routeRule: ['gate', 'gates', 'requires', 'unless'],
    setVariable: ['value', 'delta'],
    gate: ['max'],
    page: ['name','key','driver'],
    node: [
      'pages',
      'kind',
      'videoId',
      'videoName',
      'setVariable',
      'chapterId',
      'mode',
      'goal',
      'facts',
      'pulse',
      'gestures',
      'route',
      'timeout',
    ],
    branch: ['direct', 'gate', 'gates', 'effect', 'effects', 'requires', 'unless'],
    action: ['use'],
  };
  const names = {
    driver: '角色驱动编号',
    title: '标题',
    actor: '演员',
    actorId: '演员编号',
    setup: '故事背景',
    id: '编号',
    name: '名称',
    line: '台词',
    pose: '姿态',
    example: '示例',
    keywords: '关键词',
    emotion: '情绪',
    actionId: '动作编号',
    label: '动作名称',
    from: '起始姿态',
    to: '结束姿态',
    shot: '镜头',
    chapterId: '章节编号',
    route: '支线名称',
    requires: '前置场景编号',
    unless: '互斥前置场景编号',
    goal: '目标',
    facts: '已知事实',
    pulse: '即兴变量编号',
    key: '变量编号',
  };
  const limits = { nodes: 1000, actions: 2000, branches: 200, chapters: 100, variables: 20, gestures: 12 };
  const lists = {
    nodes: '节点',
    actions: '动作',
    branches: '分支',
    chapters: '章节',
    variables: '变量',
    gestures: '即兴动作',
  };
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  function problem(key, value, kind) {
    if (key === 'timeout')
      return Number.isInteger(value) && value >= 2 && value <= 30 ? '' : '限时 QTE 秒数必须为 2 至 30 的整数';
    if (key === 'pages') return Array.isArray(value) && value.length && value.length <= 300 ? '' : '对白需要 1 至 300 页';
    if (key === 'version') return value === 1 ? '' : '版本号必须是数字 1';
    if (key === 'kind')
      return ['dialogue', 'choice', 'ai', 'condition', 'variable', 'video', 'ending'].includes(value)
        ? ''
        : '节点类型不受支持';
    if (key === 'flowDraft') return value === true ? '' : '草稿标记无效';
    if (key === 'videoId')
      return typeof value === 'string' && /^vid_[a-f0-9]{64}$/.test(value) ? '' : '视频引用无效';
    if (key === 'routes')
      return Array.isArray(value) && value.length <= 100 ? '' : '每章最多支持 100 条去向规则';
    if (key === 'value')
      return Number.isInteger(value) && value >= 0 && value <= 10 ? '' : '变量赋值必须是 0 至 10 的整数';
    if (key === 'direct') return value === true ? '' : '直接跳转标记必须为 true';
    if (key === 'ending') return typeof value === 'boolean' ? '' : '结局标记必须是布尔值';
    if (key === 'mode')
      return ['fixed', 'guided', 'free'].includes(value) ? '' : '场景模式必须为 fixed、guided 或 free';
    if (key === 'use')
      return ['plot', 'gesture', 'preview'].includes(value) ? '' : '动作用途必须为 plot、gesture 或 preview';
    if (key === 'initial' || key === 'min' || key === 'max' || key === 'delta') {
      const floor = key === 'delta' ? -10 : 0;
      const label = { initial: '变量初值', min: '条件下限', max: '条件上限', delta: '变量变化量' }[key];
      return Number.isInteger(value) && value >= floor && value <= 10
        ? ''
        : label + '必须为 ' + floor + ' 至 10 的整数';
    }
    if (key === 'ms')
      return Number.isInteger(value) && value >= 300 && value <= 12000
        ? ''
        : '动作时长必须为 300 至 12000 毫秒的整数';
    if (has(limits, key)) {
      if (!Array.isArray(value)) return lists[key] + '列表必须是数组';
      if (key === 'nodes' && !value.length) return '至少需要一个节点作为起点';
      if (key === 'chapters' && !value.length) return '启用章节后至少需要一个章节';
      if (value.length > limits[key]) return lists[key] + '数量不能超过 ' + limits[key];
      if (key === 'gestures') {
        for (const id of value) {
          const issue = problem('id', id, 'action');
          if (issue) return '即兴动作' + issue;
        }
        if (new Set(value).size !== value.length) return '即兴动作编号重复';
      }
      return '';
    }
    if (['actionId', 'pulse'].includes(key) && value === '') return '';
    const target = ['branch', 'routeRule'].includes(kind) && key === 'to';
    const label = target ? '目标节点编号' : names[key];
    const max =
      key === 'route' ? 60 : ['setup', 'keywords', 'line', 'goal', 'facts'].includes(key) ? 1500 : 300;
    if (typeof value !== 'string') return label + '必须是文本';
    if (value.length > max * 2 || (value.length > max && [...value].length > max)) {
      return label + '不能超过 ' + max + ' 个字符';
    }
    if (key === 'goal' || key === 'facts') return '';
    if (!value.trim()) return label + '不能为空';
    if (
      (target ||
        ['id', 'actorId', 'actionId', 'chapterId', 'entryId', 'pulse', 'key', 'requires', 'unless'].includes(key)) &&
      !/^[a-zA-Z0-9_-]+$/.test(value)
    ) {
      return label + '只能包含英文字母、数字、下划线和短横线';
    }
    if (key === 'keywords' && value.split(/[,，]/).some((word) => !word.trim())) {
      return '关键词请用逗号分隔，不能有空项';
    }
    if (key === 'shot' && !['face', 'play', 'mail', 'keep'].includes(value)) {
      return '镜头必须为 face、play、mail 或 keep';
    }
    return '';
  }

  function reachable(initial, edges) {
    const seen = new Set(initial);
    for (const id of seen) {
      for (const next of edges.get(id)) seen.add(next);
    }
    return seen;
  }

  function inspect(project) {
    const errors = [];
    function report(where, message) {
      if (errors.length < 10) errors.push('【' + where + '】' + message + '。');
    }
    function valid(item, kind, where) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        report(where, '数据必须是对象');
        return false;
      }
      const before = errors.length;
      const extra = optional[kind] || [];
      for (const key in item) {
        if (has(item, key) && !fields[kind].includes(key) && !extra.includes(key)) {
          report(where, '数据包含未定义的字段');
          break;
        }
      }
      for (const key of [...fields[kind], ...extra]) {
        if (errors.length >= 10) return false;
        if (!has(item, key) && extra.includes(key)) continue;
        if (
          kind === 'project' &&
          key === 'nodes' &&
          item.flowDraft === true &&
          Array.isArray(item.nodes) &&
          !item.nodes.length &&
          Array.isArray(item.chapters) &&
          item.chapters.length
        )
          continue;
        if (key === 'roleColors') {
          const map = item[key];
          if (!map || typeof map !== 'object' || Array.isArray(map)) {
            report(where, '角色颜色表必须是对象');
            continue;
          }
          const keys = Object.keys(map);
          if (keys.length > 200) {
            report(where, '角色颜色数量不能超过 200');
            continue;
          }
          for (const roleKey of keys) {
            if (!roleKey || roleKey.length > 60 || typeof map[roleKey] !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(map[roleKey])) {
              report(where, '角色颜色必须是有效的 #RRGGBB 色值');
              break;
            }
          }
          continue;
        }
        if (key === 'pages' && !problem(key, item[key])) {
          if (!['dialogue', 'ending'].includes(item.kind)) report(where, '仅对话和结局节点可以包含分页内容');
          item.pages.forEach((page,i) => {
            if (!valid(page, 'page', where + ' 第 ' + (i+1) + ' 页')) return;
            if ((page.key && !page.name) || (page.driver && !page.key)) report(where, '对白角色信息不完整');
          });
          continue;
        }
        if (key === 'gate' || key === 'effect' || key === 'setVariable') {
          valid(item[key], key, where + (key === 'gate' ? '的进入条件' : '的变量变化'));
          continue;
        }
        if (key === 'gates' || key === 'effects') {
          const itemKind = key === 'gates' ? 'gate' : 'effect';
          const listLabel = key === 'gates' ? '复合条件' : '多项变量变化';
          if (!Array.isArray(item[key]) || !item[key].length || item[key].length > 8) {
            report(where, listLabel + '必须是 1 至 8 项的数组');
            continue;
          }
          item[key].forEach((sub, i) => valid(sub, itemKind, where + listLabel + '第 ' + (i + 1) + ' 项'));
          continue;
        }
        if (kind === 'branch' && key === 'line' && item.direct === true && item.line === '') continue;
        const message = problem(key, has(item, key) ? item[key] : undefined, kind);
        if (message) report(where, message);
      }
      if (kind === 'gate' && has(item, 'max') && Number.isInteger(item.max) && Number.isInteger(item.min) && item.max < item.min)
        report(where, '条件上限不能小于条件下限');
      if (kind === 'setVariable' && has(item, 'value') === has(item, 'delta'))
        report(where, '设置变量需要指定赋值或增减值');
      if (kind === 'action' && ['gesture', 'preview'].includes(item.use) && item.from !== item.to)
        report(where, '通用表演和预览动作的起止姿态必须一致');
      return errors.length === before;
    }
    function index(items, kind, prefix) {
      const byId = new Map();
      for (let i = 0; i < items.length && errors.length < 10; i++) {
        const item = items[i],
          where = prefix + '第 ' + (i + 1) + ' 项';
        if (!valid(item, kind, where)) continue;
        if (byId.has(item.id)) report(where, '编号重复');
        else byId.set(item.id, item);
      }
      return byId;
    }

    if (!valid(project, 'project', '工程')) return errors;
    const nodes = index(project.nodes, 'node', '节点');
    const actions = index(project.actions, 'action', '动作');
    const chapters = index(has(project, 'chapters') ? project.chapters : [], 'chapter', '章节');
    const variables = index(has(project, 'variables') ? project.variables : [], 'variable', '变量');
    if (errors.length) return errors;
    const outgoing = new Map(),
      incoming = new Map(),
      endings = [];
    for (const id of nodes.keys()) {
      outgoing.set(id, []);
      incoming.set(id, []);
    }
    const entry = new Map();
    for (const n of nodes.values()) if (!entry.has(n.chapterId)) entry.set(n.chapterId, n);
    for (const c of chapters.values()) {
      const where = '章节「' + c.title + '」';
      if (c.entryId) {
        const next = nodes.get(c.entryId);
        if (!next || next.chapterId !== c.id) report(where, '入口必须是本章的节点');
        else entry.set(c.id, next);
      }
      const targets = index(c.routes || [], 'routeRule', where + '出口');
      let defaults = 0;
      for (const r of targets.values()) {
        if (!chapters.has(r.to) || r.to === c.id) report(where, '请选择不同的有效目标章节');
        for (const reqField of ['requires', 'unless']) {
          if (!r[reqField]) continue;
          const previous = nodes.get(r[reqField]);
          if (!previous) report(where, '到访节点不存在');
          else if (
            previous.ending &&
            (!previous.kind || previous.kind === 'ending' || !chapters.get(previous.chapterId)?.routes?.length)
          )
            report(where, '请改选可以继续剧情的到访节点');
        }
        if (r.requires && r.unless && r.requires === r.unless) report(where, '前置到访与未到访条件不能引用同一节点');
        for (const g of [...(r.gate ? [r.gate] : []), ...(r.gates || [])])
          if (!variables.has(g.key)) report(where, '条件引用的变量不存在');
        if (!r.gate && !r.gates?.length && !r.requires && !r.unless) defaults++;
      }
      if (defaults > 1) report(where, '每章只能有一个默认去向');
    }
    if (errors.length || !nodes.size) return errors;
    let count = 0;
    for (const node of nodes.values()) {
      if (errors.length >= 10) break;
      const where = '节点「' + node.id + '」';
      if ((chapters.size || has(node, 'chapterId')) && !chapters.has(node.chapterId))
        report(where, '未指定章节或章节编号不存在');
      if (has(node, 'timeout') && node.kind !== 'choice') report(where, '只有选择节点支持限时 QTE 倒计时');
      if (node.pulse && !variables.has(node.pulse)) report(where, '即兴变量不存在');
      if (has(node, 'gestures') && node.gestures.length) {
        if (node.ending || !has(node, 'mode') || !['fixed', 'free', 'guided'].includes(node.mode))
          report(where, '只有非结局场景才能保留自由对话动作范围，请明确选择对话模式');
        for (const id of node.gestures) {
          const action = actions.get(id);
          if (!action) report(where, '即兴动作不存在「' + id + '」');
          else if (action.use === 'plot') report(where, '剧情动作「' + id + '」不能用作即兴动作');
          else if (action.from !== node.pose || action.to !== node.pose)
            report(where, '即兴动作「' + id + '」的起止姿态都必须与当前场景一致');
        }
      }
      if (node.kind === 'video' && !node.videoId) report(where, '请先选择视频');
      if (node.kind !== 'video' && (has(node, 'videoId') || has(node, 'videoName')))
        report(where, '只有视频节点能引用视频');
      if (node.kind === 'variable' && (!node.setVariable || !variables.has(node.setVariable.key)))
        report(where, '请选择已创建的变量');
      if (node.kind !== 'variable' && node.setVariable) report(where, '请将变量操作放在变量节点');
      if (node.kind === 'ending' && !node.ending) report(where, '结局不能有后续节点');
      if (['video', 'variable'].includes(node.kind) && node.branches.length > 1)
        report(where, '自动节点只能有一个后续，请在之后插入条件或选择节点');
      if (node.kind === 'dialogue' && node.branches.length > 1)
        report(where, '对话只能有一个后续，请先插入选择节点');
      count += node.branches.length;
      if (count > 10000) {
        report('工程', '分支总数不能超过 10000');
        break;
      }
      if (node.ending) {
        const routes = node.kind && node.kind !== 'ending' ? chapters.get(node.chapterId)?.routes || [] : [];
        if (!routes.some((r) => !r.gate && !r.gates?.length && !r.requires && !r.unless && entry.has(r.to)))
          endings.push(node.id);
        for (const r of routes) {
          const dest = entry.get(r.to);
          if (!dest) continue;
          outgoing.get(node.id).push(dest.id);
          incoming.get(dest.id).push(node.id);
        }
        if (node.branches.length) report(where, '结局不能包含分支');
        continue;
      }
      if (!node.branches.length) report(where, '普通节点至少需要一个分支');
      const branches = index(node.branches, 'branch', where + '分支');
      if (
        branches.size &&
        ![...branches.values()].some((b) => !has(b, 'gate') && !b.gates?.length && !has(b, 'requires') && !has(b, 'unless'))
      )
        report(where, '请至少保留一条无条件分支，避免玩家无法继续');
      for (const branch of branches.values()) {
        const at = where + '分支「' + branch.id + '」';
        if (branch.direct && (node.kind === 'dialogue' || branch.line !== ''))
          report(at, '直接跳转的选项请将角色回应留空');
        for (const reqField of ['requires', 'unless']) {
          if (!has(branch, reqField)) continue;
          const prior = nodes.get(branch[reqField]);
          if (!prior) report(at, '前置场景不存在「' + branch[reqField] + '」');
          else if (prior === node) report(at, '前置场景不能是当前场景');
          else if (prior.ending) report(at, '前置场景不能是结局');
        }
        if (has(branch, 'requires') && has(branch, 'unless') && branch.requires === branch.unless)
          report(at, '前置到访与未到访条件不能引用同一场景');
        for (const g of [...(branch.gate ? [branch.gate] : []), ...(branch.gates || [])])
          if (!variables.has(g.key)) report(at, '条件引用的变量不存在');
        for (const ef of [...(branch.effect ? [branch.effect] : []), ...(branch.effects || [])])
          if (!variables.has(ef.key)) report(at, '变更的变量不存在');
        const dest = nodes.get(branch.to);
        if (!dest) {
          report(at, '目标节点不存在');
          continue;
        }
        outgoing.get(node.id).push(dest.id);
        incoming.get(dest.id).push(node.id);
        if (!branch.actionId) {
          if (node.pose !== dest.pose) report(at, '起止姿态不同，需要指定动作');
          continue;
        }
        const action = actions.get(branch.actionId);
        if (!action) report(at, '动作不存在');
        else if (action.from !== node.pose || action.to !== dest.pose) {
          report(at, '动作起止姿态与来源或目标节点不匹配');
        }
      }
    }
    if (errors.length) return errors;
    const fromStart = reachable([project.nodes[0].id], outgoing);
    const canFinish = reachable(endings, incoming);
    if (!canFinish.has(project.nodes[0].id)) report('工程', '起点没有可达结局');
    for (const id of nodes.keys()) {
      if (errors.length >= 10) break;
      if (!fromStart.has(id) && !project.flowDraft) report('节点「' + id + '」', '从起点不可达');
      else if (!canFinish.has(id)) report('节点「' + id + '」', '后续没有通往结局的路径');
    }
    return errors;
  }

  function firstActionIssue(project) {
    const ids = new Set();
    for (const [i, a] of project.actions.entries()) {
      for (const key of [...fields.action, 'use']) {
        if (key === 'use' && !has(a, key)) continue;
        if (problem(key, a[key], 'action')) return { i, key };
      }
      if (ids.has(a.id)) return { i, key: 'id' };
      ids.add(a.id);
      if (['gesture', 'preview'].includes(a.use) && a.from !== a.to) return { i, key: 'to' };
      for (const n of project.nodes) {
        if (n.gestures?.includes(a.id)) {
          if (a.use === 'plot') return { i, key: 'use' };
          if (n.pose !== a.from || n.pose !== a.to) return { i, key: n.pose !== a.from ? 'from' : 'to' };
        }
        for (const b of n.branches)
          if (b.actionId === a.id) {
            if (a.from !== n.pose) return { i, key: 'from' };
            if (a.to !== project.nodes.find((v) => v.id === b.to)?.pose) return { i, key: 'to' };
          }
      }
    }
    return null;
  }
  function checkProject(project) {
    try {
      return inspect(project);
    } catch {
      return ['工程数据无法读取，请检查文件结构。'];
    }
  }

  checkProject.firstActionIssue = firstActionIssue;
  if (typeof window !== 'undefined') window.checkProject = checkProject;
  if (typeof module !== 'undefined' && module.exports) module.exports = checkProject;
})();
