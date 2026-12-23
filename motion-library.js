// Planning may inspect existing assets. It never starts playback or mutates the project.
(function () {
  'use strict';
  const preview = [
    ['yc_preview_nod', '轻轻点头', 950],
    ['yc_preview_shake', '缓慢摇头', 1100],
    ['yc_preview_lower', '低头沉思', 1400],
    ['yc_preview_look', '抬眼看向对方', 1150],
  ];
  const neutral =
    /点头|颔首|低头|摇头|偏头|歪头|抬头|沉思|垂眼|眨眼|扬眉|皱眉|眼神|抬眼|注视|微笑|挥手|叹气|深呼吸|摊手|耸肩|扶额|停顿|沉默|nod|shake[_ -]?head|shrug|sigh|smile|glance|look[_ -]?away/i;
  const consequence =
    /按下|按键|取出|拿起|推开|开门|关门|打开|关上|合上|放下|播放|装入|寄出|签字|交给|递给|扔掉|离开|删除|关灯|开灯|取走|撕开|放入|抽屉|信封|press|play|door|mail|drawer|delete/i;
  function usage(a) {
    if (a.use) return a.use;
    if (a.from !== a.to || a.shot !== 'face' || consequence.test(a.label)) return 'plot';
    // Old unclassified clips are opt-in unless their labels identify familiar reactions.
    return neutral.test(a.label + ' ' + a.id) ? 'gesture' : 'plot';
  }
  function candidates(
    project,
    node,
    { allowPreview = false, input = '', previous = '', ready = () => false } = {},
  ) {
    const automatic = !Object.hasOwn(node, 'gestures');
    const compatible = (a) =>
      a.from === node.pose && a.to === node.pose && a.use !== 'plot' && (allowPreview || a.use !== 'preview');
    let items = [];
    if (!node.ending && ['free', 'guided'].includes(node.mode)) {
      if (!automatic) {
        items = project.actions.filter((a) => node.gestures.includes(a.id) && compatible(a));
      } else {
        items = project.actions.filter((a) => compatible(a) && usage(a) === 'gesture');
        if (!items.length && allowPreview) {
          items = project.actions.filter((a) => compatible(a) && usage(a) === 'preview');
          items = items.concat(
            preview
              .filter(([id]) => !project.actions.some((a) => a.id === id))
              .map(([id, label, ms]) => ({
                id,
                label,
                ms,
                use: 'preview',
                shot: 'face',
                from: node.pose,
                to: node.pose,
              })),
          );
        }
        // Reduce large catalogs before the single generation call, preserving relevant and playable assets.
        const words = (s) =>
          String(s || '')
            .toLowerCase()
            .replace(/[的了一下个轻请着\s，。？！,!?._]/gu, '');
        const inputKey = words(input);
        const contextKey = words([node.name, node.goal, node.line].join(' '));
        const score = (a) => {
          const label = words(a.label),
            terms = Array.from(label);
          let value = (ready(a) ? 6 : 0) - (previous === a.id ? 4 : 0);
          if (label && inputKey.includes(label)) value += 150;
          for (let i = 1; i < terms.length; i++) {
            const term = terms[i - 1] + terms[i];
            value += inputKey.includes(term) ? 24 : contextKey.includes(term) ? 2 : 0;
          }
          return value;
        };
        items = items
          .map((a) => ({ a, rank: score(a) }))
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 12)
          .map((x) => x.a);
      }
    }
    const generated = items.filter((a) => a.use === 'preview' && !project.actions.includes(a));
    return { automatic, items, ids: items.map((a) => a.id), generated };
  }
  function forPlan(project, turn) {
    if (!turn?.generated?.length) return project;
    return { ...project, actions: [...project.actions, ...turn.generated] };
  }
  const api = { usage, candidates, forPlan };
  if (typeof window !== 'undefined') window.MotionLibrary = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
