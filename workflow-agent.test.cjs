'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { once } = require('node:events');
const agent = require('./workflow-agent.js');
const check = require('./schema.js');
const runtime = require('./story-runtime.js');
const original = require('./routes-story.json');

const action = { id: 'h1', label: '轻轻点头', from: '舷窗', to: '舷窗', use: 'gesture', shot: 'face', ms: 1100 };
const input = {
  message: '按照刚才的想法，写一部《回声》，三章，两条支线。',
  history: [{ role: 'user', content: '星际故事，搭档在火星失联。' }, { role: 'assistant', content: '从一次呼救写起。' }],
  source: '她坚信那个人一定还在。',
  actor: '遥遥', actorId: 'crew_07', actions: [
    action, { ...action, id: 'look', label: '低头', use: 'preview' },
    { ...action, id: 'close', label: '关闭机舱', use: 'plot', to: '门外' },
  ],
};
const envelope = result => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }] });
const model = (reply, ctx = input) => agent.decode(envelope({ reply: '提案', ...reply }), ctx);
const draft = () => agent.local(input).project;

test('本地工具使用最近创意、原稿和角色信息，生成真正并列且可自由即兴的三章提案', () => {
  const before = structuredClone(input);
  const { mode, reply, project: p, warnings, intents } = agent.local(input);
  assert.equal(mode, 'local');
  assert.match(reply, /本地工具/);
  assert.match(warnings[0], /模板/);
  assert.deepEqual(check(p), []);
  assert.deepEqual(p.actions, input.actions);
  assert.equal(p.actor, input.actor);
  assert.equal(p.actorId, input.actorId);
  assert.equal(p.title, '回声');
  for (const phrase of [input.source, input.message, input.history[0].content]) assert.ok(p.setup.includes(phrase));
  assert.match(p.nodes[0].line, /求救/);
  assert.deepEqual(intents, [{ type: 'step', step: 'story' }, { type: 'focusNode', id: 'open' }]);
  assert.equal(p.chapters.length, 3);
  assert.equal(p.nodes.filter(n => n.ending).length, 3);
  const [open, left, right, meet] = p.nodes;
  assert.equal(open.mode, 'free');
  assert.equal(left.chapterId, right.chapterId);
  assert.notEqual(left.route, right.route);
  assert.deepEqual(open.branches.map(b => b.to), [left.id, right.id]);
  for (const path of [left, right]) {
    assert.equal(path.branches[0].to, meet.id);
    assert.equal(path.branches[0].actionId, action.id);
    const seen = new Set([path.id]);
    assert.equal(meet.branches.filter(b => runtime.allowed(b, { trust: 3 }, seen)).length, 2);
    assert.equal(meet.branches.filter(b => runtime.allowed(b, { trust: 2 }, seen)).length, 1);
  }
  assert.ok(p.nodes.every(n => n.branches.every(b => ['', action.id].includes(b.actionId))));
  p.actions[0].label = '只在提案内修改';
  assert.deepEqual(input, before);
});

test('同一套工具在普通浏览器脚本和 Node 下都可执行，不依赖网络', () => {
  const context = vm.createContext({ window: {} });
  for (const file of ['schema.js', 'workflow-agent.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
  const topics = ['古风江湖', '校园暗恋', '失物招领', '太空'];
  const names = new Set();
  for (const topic of topics) {
    const message = '主角叫乔木，写一个' + topic + '故事。';
    const result = context.window.WorkflowAgent.local({ message });
    assert.deepEqual(JSON.parse(JSON.stringify(result)), agent.local({ message }));
    assert.equal(result.project.actor, '乔木');
    assert.deepEqual(check(result.project), []);
    names.add(result.project.title);
  }
  assert.equal(names.size, topics.length);
});

test('局部续改支持定点加线、改名、指定结局、回路及新结局，不修改原稿', () => {
  const before = structuredClone(original);
  const ask = (message, project = original) => agent.local({ project, message, nodeId: 'station' }).project;
  const a = ask('把剧名改为《离站》');
  assert.deepEqual(a, { ...original, title: '离站' });
  const b = ask('增加一条去站台找证人的支线', a);
  const extra = b.nodes.at(-2);
  assert.equal(extra.route, '去站台找证人');
  assert.equal(extra.chapterId, original.nodes[1].chapterId);
  assert.equal(b.nodes[1].branches.at(-1).to, extra.id);
  assert.equal(extra.branches.at(-1).to, 'station');
  const c = ask('添加一个新结局：两人明早出发。', b);
  assert.equal(c.nodes.at(-1).line, '两人明早出发');
  const d = ask('把第二个结局改成她把相片贴在车窗上。', c);
  const ends = p => p.nodes.filter(n => n.ending);
  assert.equal(ends(d)[1].line, '她把相片贴在车窗上。');
  assert.deepEqual(ends(d)[0], ends(b)[0]);
  assert.deepEqual(check(d), []);
  const rebuilt = ask('请另写一部三章校园影游，增加两条支线和三个结局。');
  assert.equal(rebuilt.title, '没洗出来的夏天');
  assert.equal(rebuilt.actorId, original.actorId);
  assert.deepEqual(rebuilt.actions, original.actions);
  assert.deepEqual(original, before);
});

test('规划、跳转、独立人物建议与动作选择不会冒充已执行任务，绑定校验姿态', () => {
  const project = draft();
  const ask = message => agent.local({ message, project });
  for (const [message, id] of [['下一步做什么', 'play'], ['进入角色', 'actor'], ['打开照片', 'idea'],
    ['从视频中提取动作', 'video'], ['查看动作库', 'motion'], ['回到剧本', 'story']]) {
    const r = ask(message);
    assert.deepEqual(r.intents[0], { type: 'step', step: id });
    assert.equal(r.project, null);
  }
  assert.match(ask('写人物小传').reply, /遥遥/);
  assert.deepEqual(ask('选中点头').intents.at(-1), { type: 'selectAction', id: 'h1' });
  const bound = ask('给第一个选项绑定点头');
  assert.equal(bound.project.nodes[0].branches[0].actionId, 'h1');
  for (const bad of ['关闭机舱', '低头', '不存在']) assert.equal(ask('绑定' + bad).project, null);
  assert.equal(project.nodes[0].branches[0].actionId, '');
});

test('连续步骤编排工作流，保留明确的先后关系、按需补入视频提取，单个跳转保持兼容', () => {
  const regular = ['story', 'idea', 'actor', 'motion', 'play'];
  const video = ['idea', 'actor', 'video', 'motion', 'story', 'play'];
  for (const [message, steps] of [
    ['帮我规划整个工作流', regular],
    ['规划一个不用视频提取动作的工作流', regular],
    ['给我包含视频动作的完整工作流', ['story','idea','actor','video','motion','play']],
    ['从照片开始，加入视频提取动作，编排剧本再试演', video],
    ['帮我搭建先写剧本再上传照片建模，提取视频动作，最后试演的工作流', ['story', 'idea', 'actor', 'video', 'motion', 'play']],
    ['帮我创建一个先写剧本再选角色的工作流', ['story', 'idea', 'actor', 'motion', 'play']],
    ['把工作流改成先写剧本，再动作库，然后照片、角色，最后试演', ['story', 'motion', 'idea', 'actor', 'play']],
    ['上传角色照片 → 建模 → 提取视频动作 → 编排剧本 → 试玩', video],
    ['从视频提取动作', ['video']],
    ['从视频中提取动作', ['video']],
    ['下一步做什么', ['story']],
  ]) {
    const result = agent.local({ message });
    assert.equal(result.project, null, message);
    assert.deepEqual(result.intents, steps.map(step => ({ type: 'step', step })), message);
    assert.equal(new Set(steps).size, steps.length);
  }
  const previous = draft();
  const r = agent.local({ message: '帮我规划整个工作流', project: previous });
  assert.equal(r.project, null);
  assert.deepEqual(r.intents.map(i => i.step), regular);
  assert.deepEqual(agent.local({ message: '我的工作流下一步做什么', project: previous }).intents, [{ type: 'step', step: 'play' }]);
  assert.deepEqual(previous, draft());
});

test('模型可提出 2 到 6 个连续不同步骤，不把夹杂其他操作的步骤或重复编号误当规划', () => {
  const ctx = { message: '帮我规划整个工作流', actions: [action] };
  const prompt = agent.requestBody(ctx, 'stub').messages[0].content;
  assert.match(prompt, /连续返回 2 至 6 个/);
  assert.match(prompt, /story → idea → actor → motion → play/);
  assert.match(prompt, /idea → actor → video → motion → story → play/);
  assert.match(prompt, /从视频提取动作/);
  const intents = ['story', 'idea', 'actor', 'video', 'motion', 'play'].map(step => ({ type: 'step', step }));
  for (let count = 2; count <= 6; count++) {
    const plan = model({ project: null, intents: intents.slice(0, count) }, ctx);
    assert.equal(plan.mode, 'model');
    assert.deepEqual(plan.intents, intents.slice(0, count));
    assert.equal(plan.project, null);
  }
  const select = { type: 'selectAction', id: action.id };
  assert.deepEqual(model({ intents: [intents[4], select] }, ctx).intents, [intents[4], select]);
  for (const invalid of [[...intents, select], [intents[0], intents[0]], [intents[0], select, intents[1]]])
    assert.throws(() => model({ intents: invalid }, ctx));
});

test('模型请求锁定已选资产，保留最近十二条上下文和当前场景，不伪造角色或动作', () => {
  const p = draft();
  const history = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '记录' + i }));
  const ctx = { message: '请改这一场。', history, project: p, nodeId: 'open' };
  const body = agent.requestBody(ctx, 'text-model');
  assert.equal(body.model, 'text-model');
  assert.deepEqual(body.messages.slice(1, -1), history.slice(2));
  const request = JSON.parse(body.messages.at(-1).content);
  assert.deepEqual(request.actions, p.actions);
  assert.equal(request.nodeId, 'open');
  assert.equal(request.project.actions, undefined);
  assert.match(body.messages[0].content, /并列支线/);
  const answer = model({ project: { ...p, actor: '虚构', actorId: 'alien' } });
  assert.equal(answer.mode, 'model');
  assert.deepEqual(answer.project, p);
  assert.ok(answer.warnings.length);
  assert.equal(model({ project: null, intents: [{ type: 'step', step: 'actor' }] }).project, null);
  assert.deepEqual(model({ intents: [{ type: 'focusNode', id: 'open' }] }, ctx).intents[0], { type: 'focusNode', id: 'open' });
});

test('模型局部修改可同时改结局、绑定真实动作、添加新场景和选项，整批校验失败不留脏写', () => {
  const project = draft();
  project.nodes[0].gestures = ['h1'];
  const ctx = { message: '加一个结局并调整开场。', project };
  const edits = [
    { op: 'rename', title: '最后一班' },
    { op: 'scene', id: 'end_wait', changes: { line: '星光闪了一下。' } },
    { op: 'branch', nodeId: 'open', id: 'trace_1', changes: { actionId: 'h1' } },
    { op: 'addScene', scene: { ...project.nodes.at(-1), id: 'extra', name: '明天' } },
    { op: 'addBranch', nodeId: 'open', branch: { ...project.nodes[0].branches[0], id: 'early', to: 'extra' } },
  ];
  const answer = model({ edits, intents: [{ type: 'focusNode', id: 'extra' }, { type: 'selectAction', id: 'h1' }] }, ctx);
  assert.deepEqual(check(answer.project), []);
  assert.equal(answer.project.nodes[0].branches[0].actionId, 'h1');
  assert.equal(answer.project.nodes[0].branches.at(-1).to, 'extra');
  assert.equal(answer.project.nodes.find(n => n.id === 'end_wait').line, '星光闪了一下。');
  assert.deepEqual(answer.project.nodes[0].gestures, ['h1']);
  assert.throws(() => model({ edits: edits.slice(0, -1) }, ctx));
  assert.equal(project.title, '回声');
  assert.equal(project.nodes.length, 7);
});

test('拒绝未知指令、伪造编号、非法资产、越权操作、注入字段、无效剧情和截断回复', () => {
  const p = draft(), ctx = { project: p, message: '改一处。' };
  for (const intent of [
    { type: 'openURL' }, { type: 'step', step: 'delete' }, { type: 'step', step: 'actor', cmd: 'upload' },
    { type: 'focusNode', id: 'fake' }, { type: 'selectAction', id: 'fake' },
  ]) assert.throws(() => model({ intents: [intent] }, ctx));
  for (const edit of [
    { op: 'removeProject' }, { op: 'scene', id: 'open', changes: { gestures: ['h1'] } },
    ...['fake', 'close', 'look'].map(actionId => ({ op: 'branch', nodeId: 'open', id: 'trace_1', changes: { actionId } })),
    { op: 'scene', id: 'open', changes: JSON.parse('{"__proto__":{"owned":true}}') },
  ]) assert.throws(() => model({ edits: [edit] }, ctx));
  assert.throws(() => model({ project: { ...p, actions: [] } }, ctx));
  assert.throws(() => model({ project: p, edits: [{ op: 'rename', title: '不明确' }] }, ctx));
  assert.throws(() => agent.decode({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }, ctx));
  for (const extra of [{ message: ' ' }, { actorId: 'x*' }, { apiKey: 'x' }, { nodeId: 'other' },
    { history: [{ role: 'system', content: '未知' }] }, { message: 'A'.repeat(4001) }, { actions: [action, action] }])
    assert.throws(() => agent.requestBody({ ...ctx, ...extra }, 'test'));
});

test('真实本机接口未配置时走本地，配置时多轮请求仅发往本机替身，拒绝跨站、密钥回显和非法提案', async () => {
  const { createServer } = require('./server.cjs');
  const dir = fs.mkdtempSync(path.join(__dirname, '.test-workflow-'));
  const servers = [];
  async function listen(server) {
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return 'http://127.0.0.1:' + server.address().port;
  }
  async function post(url, body, status = 200, origin = url) {
    const r = await fetch(url + '/api/workflow/chat', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Ying-Client': 'studio' },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    assert.equal(r.status, status, data.error);
    return data;
  }
  try {
    const local = await listen(createServer({ env: {}, dataDir: path.join(dir, 'local') }));
    const p = (await post(local, input)).project;
    assert.deepEqual(p, draft());
    const sent = [], secret = 'test-only-dummy-credential';
    let result = { reply: '结局已调整。', edits: [{ op: 'scene', id: 'end_wait', changes: { line: '明天见。' } }] };
    const mock = await listen(http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      sent.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks)) });
      res.end(JSON.stringify(envelope(result)));
    }));
    const env = { YING_LLM_URL: mock + '/v1/chat/completions', YING_LLM_MODEL: 'stub', YING_LLM_KEY: secret };
    const url = await listen(createServer({ env, dataDir: path.join(dir, 'stub') }));
    await post(url, input, 403, 'http://127.0.0.1:1');
    await post(url, { ...input, cmd: 'create' }, 422);
    assert.equal(sent.length, 0);
    const ctx = { ...input, project: p, message: '把最后一个结局改成明天见。' };
    const r = await post(url, ctx);
    assert.equal(sent[0].url, '/v1/chat/completions');
    assert.equal(sent[0].auth, 'Bearer ' + secret);
    assert.deepEqual(sent[0].body, agent.requestBody(ctx, 'stub'));
    assert.equal(r.mode, 'model');
    assert.equal(r.project.nodes.at(-1).line, '明天见。');
    result = { reply: '三章剧本提案。', project: p, intents: [{ type: 'focusNode', id: 'open' }] };
    assert.deepEqual((await post(url, input)).project, p);
    result = { reply: '建议打开角色。', project: null, intents: [{ type: 'step', step: 'actor' }] };
    assert.equal((await post(url, input)).project, null);
    result = { reply: secret };
    assert.equal(JSON.stringify(await post(url, input, 502)).includes(secret), false);
    result = { reply: '无效', intents: [{ type: 'payment' }] };
    await post(url, input, 502);
  } finally {
    await Promise.all(servers.map(s => new Promise(resolve => { s.close(resolve); s.closeAllConnections(); })));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
test('从对话请求新增支线会生成独立选择并保留旧出口',()=>{
 const project=require('./arrange').parse('第一场 电话\n林岚：喂。\n林岚：你还在吗？\n结局 最后\n风声。',{beatFlow:true}).project;
 const revised=agent.local({project,nodeId:project.nodes[0].id,message:'加一条寻找证人的支线'}).project;
 const q=revised.nodes.find(n=>n.id===revised.nodes[0].branches[0].to);
 assert.equal(q.kind,'choice');
 assert.equal(q.branches[0].to,project.nodes[1].id);
 assert.equal(q.branches.length,2);
});
