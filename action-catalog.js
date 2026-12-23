(function () {
  'use strict';

  const limit = 2000;
  const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const field = (row, key, fallback) => (Object.hasOwn(row, key) ? row[key] : fallback);
  const invalid = {
    id: '动作编号（id）应为 1 至 300 个英文字母、数字、下划线或短横线。',
    label: '请填写动作名称（label），最多 300 个字符。',
    from: '起始姿态（from）应为 1 至 300 个字符。',
    to: '结束姿态（to）应为 1 至 300 个字符。',
    shot: '镜头（shot）请选择 face、play、mail 或 keep。',
    ms: '时长（ms）应为 300 至 12000 毫秒的整数。',
    use: '动作用途（use）请选择 plot、gesture 或 preview。',
  };

  function read(raw) {
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw.trim());
      } catch {
        throw Error('无法读取 JSON，请检查文件内容、引号和逗号。');
      }
    }
    if (record(raw)) {
      if (!Object.hasOwn(raw, 'actions')) raw = field(raw, 'project');
      raw = record(raw) ? field(raw, 'actions') : undefined;
    }
    if (!Array.isArray(raw)) throw Error('请提供动作数组，或含有 actions 数组的工程文件或备份。');
    if (!raw.length) throw Error('动作列表为空，请至少提供一项动作。');
    if (raw.length > limit) throw Error('每次最多导入 ' + limit + ' 项动作。');
    return raw;
  }

  function preview(raw, project, pose = '桌前') {
    const rows = read(raw);
    if (
      !Array.isArray(project?.actions) ||
      project.actions.length > limit ||
      project.actions.some((a) => !record(a))
    )
      throw Error('当前工程的动作库无效，请重新打开工程。');
    const schema = typeof window === 'undefined' ? require('./schema.js') : window.checkProject;
    const library = typeof window === 'undefined' ? require('./motion-library.js') : window.MotionLibrary;
    // 仅抽取动作描述。工程备份内的其他剧本、媒体和设置不会进入新工程。
    const actions = Array.from(rows, (row, i) => {
      if (!record(row)) throw Error('第 ' + (i + 1) + ' 项必须是包含动作编号和名称的对象。');
      const from = field(row, 'from', pose);
      const action = {
        id: field(row, 'id'),
        label: field(row, 'label'),
        from,
        to: field(row, 'to', from),
        shot: field(row, 'shot', 'face'),
        ms: field(row, 'ms', 1200),
      };
      if (Object.hasOwn(row, 'use')) action.use = row.use;
      return action;
    });

    // 先检查整份文件，保留原始序号。文件内部的重号是错误，工程已有的编号只跳过。
    const issue = schema.firstActionIssue({ actions, nodes: [] });
    if (issue) {
      const { i, key } = issue;
      const a = actions[i];
      const where = '第 ' + (i + 1) + ' 项动作有误。';
      if (key === 'id' && actions.findIndex((item) => item.id === a.id) < i)
        throw Error(where + '文件内动作编号「' + a.id + '」重复，请保留一项或更改编号。');
      if (key === 'to' && ['gesture', 'preview'].includes(a.use) && a.from !== a.to)
        throw Error(where + '通用表演和预演动作的起止姿态必须一致。');
      throw Error(where + invalid[key]);
    }
    const existing = new Set(project.actions.map((a) => a.id));
    const items = actions.filter((a) => !existing.has(a.id));
    if (project.actions.length + items.length > limit)
      throw Error(
        '导入后动作总数会超过 ' +
          limit +
          ' 项。当前工程还可新增 ' +
          (limit - project.actions.length) +
          ' 项。',
      );
    for (const item of items) item.use = library.usage(item);
    return { items, skipped: actions.length - items.length };
  }

  const api = { preview };
  if (typeof window !== 'undefined') window.ActionCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
