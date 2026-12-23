'use strict';

// node lan-player.cjs [林岚素材目录] [输出文件]
const fs = require('node:fs');
const path = require('node:path');
const FilmPlayer = require('./player.js');
const checkProject = require('./schema.js');
const project = structuredClone(require('./routes-story.json'));
const folder = path.resolve(process.argv[2] || (fs.existsSync(path.join(__dirname,'lan','idle.png')) ? path.join(__dirname,'lan') : path.join(__dirname,'..','lan')));
const output = path.resolve(process.argv[3] || path.join(folder, '第七秒-动作试玩.html'));
const embed = (file, mime) => 'data:' + mime + ';base64,' + fs.readFileSync(file).toString('base64');

// Keep the scripted tape, envelope and drawer inserts. Match reactions to individual lines.
const cues = [
  ['look_down', '垂眼沉思', 2500, ['call.photo', 'rules.recall', 'night_call.unfold', 'stay.silence']],
  ['nod_soft', '轻轻点头', 1500, ['station.slow', 'listen_rain.awake', 'night_call.my_words', 'tomorrow.portrait', 'confide.hug']],
  ['shake_soft', '缓慢摇头', 2000, ['station.insist', 'fold.settle', 'tomorrow.write']],
  ['tap_twice', '轻敲两下桌面', 2000, ['eighth.answer', 'truth.heard']],
  ['look_side', '侧头望向窗外', 2000, ['eighth.brush', 'rules.tomorrow_only', 'empty_seat.sit', 'confide.voice']],
];
const actionClips = {};
for (const [id, label, ms, bindings] of cues) {
  project.actions.push({ id, label, ms, use: 'gesture', from: '桌前', to: '桌前', shot: 'face' });
  actionClips[id] = embed(path.join(folder, id + '.mp4'), 'video/mp4');
  for (const binding of bindings) {
    const [scene, choice] = binding.split('.');
    const branch = project.nodes.find(n => n.id === scene)?.branches.find(b => b.id === choice);
    if (!branch || branch.actionId) throw Error('请核对动作绑定 ' + binding);
    branch.actionId = id;
  }
}
const errors = checkProject(project);
if (errors.length) throw Error(errors.join('\n'));
const result = FilmPlayer.html(project, {
  idle: embed(path.join(folder, 'idle.png'), 'image/png'),
  atlas: embed(path.join(__dirname, 'frames.png'), 'image/png'),
  actionClips,
});
// Keep hands and props visible in these silent reaction shots.
const presentation = `
#frame.video .caption{opacity:0}
#choices button:before,#choices button:after{flex:none;white-space:nowrap}
@media(max-width:530px){
  h1{font-size:15px;gap:9px;line-height:1.32}
  .caption{padding:12% 5% 3%}
  #speaker{font-size:11px;margin-bottom:2px}
  #line{font-size:15.5px}
}
`;
const page = result.replace('</style>', presentation + '</style>');
fs.writeFileSync(output, page, 'utf8');
console.log('已导出', output, Buffer.byteLength(page), 'bytes');
