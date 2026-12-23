'use strict';
const fs = require('node:fs');
const path = require('node:path');
const check = require('./schema.js');
const brand = require('./brand.cjs');
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const stories = ['story.json', 'lost-and-found.json', 'season-story.json', 'routes-story.json'].map((file) =>
  JSON.parse(read(file)),
);
for (const story of stories) {
  const errors = check(story);
  if (errors.length) throw Error(errors.join('\n'));
}
const art = fs.readFileSync(path.join(__dirname, 'frames.png')).toString('base64');
const media = (file) =>
  fs.existsSync(path.join(__dirname, file))
    ? 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, file)).toString('base64')
    : '';
const mistFrames = Object.fromEntries(['operator','wire','visitor','ferry','call','dawn'].map(key=>[key,media('mist-'+key+'.jpg')]));
const guardianFrames = Object.fromEntries(['ship','teahouse','lib','basement','newsroom','banquet','wharf','screen','train','villa','escape','dawn'].map(key=>[key,media('guardian-'+key+'.jpg')]));
const mistDraft = require('./mist-harbor.js')(mistFrames);
const guardianDraft = require('./guardian-chronicle.js')(guardianFrames);
const sakuraDraft = require('./sakura-gal.js')(mistFrames);
for (const draft of [mistDraft, guardianDraft, sakuraDraft]) {
  const issues = check(draft.project);
  if (issues.length) throw Error(issues.join('\n'));
}
const codes = {
  FAVICON: brand.tab,
  BRAND: 'const YingBrand=' + JSON.stringify(brand) + ';',
  ROOM: media('lan-room.jpg'),
  STYLE: (
    read('style.css') +
    read('studio.css') +
    read('season.css') +
    read('importer.css') +
    read('story-view.css') +
    read('craft.css') +
    read('route-board.css') +
    read('detour.css') +
    read('avatar.css') + read('workflow.css') + read('single-board.css') + read('direct.css') + read('workspace.css') + read('story-tools.css') + read('motion-shelf.css') + read('canvas-home.css') + read('chapter-editor.css') + read('dialogue-pages.css') + read('story-desk.css')
  )
    .replace('var(--av-portrait)', 'url("' + media('lan-thumb.jpg') + '")')
    .replace('var(--av-room)', 'url("' + media('lan-room.jpg') + '")')
    .replace(
      'var(--atlas2)',
      'url("data:image/png;base64,' +
        fs.readFileSync(path.join(__dirname, 'moments.png')).toString('base64') +
        '")',
    )
    .replace('var(--atlas)', 'url("data:image/png;base64,' + art + '")'),
  STORY: 'const MistFrames='+JSON.stringify(mistFrames)+';const GuardianFrames='+JSON.stringify(guardianFrames)+';const WorkflowArt='+JSON.stringify(Object.fromEntries(fs.readdirSync(__dirname).filter(f=>/^wf-.*\.jpg$/.test(f)).map(f=>[f.slice(3,-4),media(f)])))+';const samples=' + JSON.stringify(stories).replace(/</g, '\\u003c') + ';',
  ENGINE: read('engine.js'),
  SCHEMA: read('schema.js'),
  BRIDGE: read('bridge.js'),
  MAIN: [
    'arrange.js',
    'model.js',
    'vault.js',
    'video-library.js',
    'chapter-flow.js',
    'motion-library.js',
    'action-catalog.js',
    'clip-session.js',
    'story-runtime.js',
    'story-graph.js',
    'player.js',
    'importer.js',
    'runtime-ai.js',
    'detour.js',
    'avatar.js',
    'motion-assets.js',
    'workflow-agent.js',
    'workflow-pack.js',
    'mist-harbor.js', 'guardian-chronicle.js', 'sakura-gal.js', 'direction.js', 'creator.js', 'canvas-home.js', 'motion-shelf.js', 'dialogue-pages.js', 'story-tools.js', 'node-editor.js', 'chapter-editor.js', 'graph-wires.js', 'story-desk.js', 'single-board.js', 'workflow.js',
    'app.js',
    'season.js',
    'story-view.js',
    'route-board.js',
  ]
    .map(read)
    .join('\n;\n')
    .replaceAll('<!--', '\\x3c!--'),
  STUDIO: read('studio.js'),
  VIEWER:
    '/*!\n' +
    ['three', '@mkkellogg/gaussian-splats-3d']
      .map((lib) => fs.readFileSync(path.join(__dirname, 'node_modules', lib, 'LICENSE'), 'utf8'))
      .join('\n') +
    '\n*/\n' +
    require('esbuild')
      .buildSync({
        entryPoints: [path.join(__dirname, 'avatar-viewer.mjs')],
        write: false,
        bundle: true,
        minify: true,
        format: 'iife',
        target: 'es2021',
        legalComments: 'inline',
      })
      .outputFiles[0].text.replace(/<\/script/gi, '<\\/script'),
  LAN: fs.existsSync(path.join(__dirname, 'lan.glb'))
    ? fs.readFileSync(path.join(__dirname, 'lan.glb')).toString('base64')
    : '',
};
const html = read('index.html').replace(/\/\*([A-Z]+)\*\//g, (_, k) => codes[k]);
fs.writeFileSync(process.argv[2] || path.join(__dirname, 'yingchang.html'), html);
