'use strict';
const path = require('node:path'),
  fs = require('node:fs');
const out = path.resolve(__dirname, '../../outputs');
const art = Object.fromEntries(
  ['operator', 'wire', 'visitor', 'ferry', 'call', 'dawn'].map((key) => [
    key,
    'data:image/jpeg;base64,' +
      fs.readFileSync(path.resolve(__dirname, 'mist-' + key + '.jpg')).toString('base64'),
  ]),
);
const draft = require('./mist-harbor.js')(art);
const { project: p, stills } = draft;
const errors = require('./schema.js')(p);
if (errors.length) throw Error(errors.join('\n'));
const pack = JSON.stringify(draft);
if (Buffer.byteLength(pack) > 8150000) throw Error('工程过大');
const html = require('./player.js').html(p, { stills });
fs.writeFileSync(path.join(out, '雾港末班电-映场工程.json'), pack);
fs.writeFileSync(path.join(out, '雾港末班电-离线试玩.html'), html);
const md = [
  '# EP001 雾港末班电',
  '',
  '你在海棠港引航台值夜班，沈萤守着对岸报房。末班船夜渡号就要靠岸，七名女工要在明早出庭指认船厂失火时锁住厂门的人。',
  '',
];
const ref = (t) => p.nodes.find((n) => n.id === t)?.name;
const label = (k) => p.variables.find((v) => v.id === k).name;
for (const [index, c] of p.chapters.entries()) {
  md.push(
    '## EP001-SC00' +
      (index + 1) +
      ' ' +
      ['内 · 引航台 · 雨夜', '内 · 港务报房 · 深夜', '外 · 旧盐仓水道 · 浓雾', '内 · 港务报房 · 清晨'][index],
    '',
    '**' + c.title + '**',
    '',
  );
  md.push(
    [
      '红灯亮着。耳机里传来压低的女声，报房窗外，渡轮的灯从浓雾中浮出来。',
      '玻璃门上映出一顶湿帽子。沈萤悄悄把耳机压到桌边。',
      '沈萤抱着备用话机，靠在窗框下。探照灯扫过水面，照白了她半边脸。',
      '沈萤按住桌上散开的纸带。窗玻璃上的雨痕渐渐清晰起来。',
    ][index],
    '',
  );
  for (const n of p.nodes.filter((n) => n.chapterId === c.id)) {
    md.push('### ' + n.name + (n.ending ? ' · 结局' : ''), '');
    if (n.pages) for (const page of n.pages) md.push('**' + (page.name || p.actor) + '**　' + page.line, '');
    else if (n.kind !== 'condition') md.push((n.ending ? '[画面文字] ' : '[OS] 沈萤：') + n.line, '');
    for (const b of n.branches) {
      const cond = [
        b.requires ? '到过「' + ref(b.requires) + '」' : '',
        b.gate ? label(b.gate.key) + ' ≥ ' + b.gate.min : '',
        b.effect ? label(b.effect.key) + (b.effect.delta > 0 ? ' + ' : ' − ') + Math.abs(b.effect.delta) : '',
      ].filter(Boolean);
      md.push('- ' + b.example + (cond.length ? '（' + cond.join('，') + '）' : '') + ' → ' + ref(b.to));
    }
    md.push('');
  }
}
fs.writeFileSync(path.join(out, '雾港末班电-分支剧本.md'), md.join('\n'));
console.log(
  p.nodes.length,
  p.nodes.filter((n) => n.ending).length,
  Buffer.byteLength(pack),
  Buffer.byteLength(html),
);
