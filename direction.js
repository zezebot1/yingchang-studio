'use strict';
// A direction belongs to one scene. Assets stay in the shared browser library.
const SceneDirection = (() => {
  function read(scene, flow = book?.flow) {
    return flow?.direction?.find((d) => d.id === scene?.id);
  }
  function actor(scene) {
    const d = read(scene);
    return d?.key
      ? { key: d.key, id: d.driver || d.key, name: d.name }
      : { key: project.actorId, id: project.actorId, name: project.actor };
  }
  function speaker(page) {
    if (!page.name) return {key:project.actorId,id:project.actorId,name:project.actor};
    return page.key ? {key:page.key,id:page.driver||page.key,name:page.name} :
      {key:'@text',id:'narrator',name:page.name,textOnly:true};
  }
  function gestures(scene, script = project, flow = book?.flow) {
    if (!scene || scene.ending) return [];
    const ids = new Set(read(scene, flow)?.moves);
    return script.actions.filter(
      (a) => ids.has(a.id) && a.use === 'gesture' && a.from === scene.pose && a.to === scene.pose,
    );
  }
  function select(scene) {
    const choices = gestures(scene);
    if (!choices.length) return '';
    return `<label class="chooseAct">${icon('run', 16)}<span>${esc(actor(scene).name)}的回应动作</span><select id="roundMotion" aria-label="本轮角色动作"><option value="">跟随剧情</option>${choices.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}</select></label>`;
  }
  function resolve(scene, plan, id, returning) {
    if (!id || returning || plan.kind === 'clarify') return null;
    const action = gestures(scene).find((x) => x.id === id);
    if (!action) throw Error('本场未开放该动作，请重新选择。');
    // The player can replace a cosmetic gesture, never a plot action or a change of pose.
    if ((plan.action && plan.action.use !== 'gesture') || project.nodes[plan.dest].pose !== scene.pose)
      return null;
    return action;
  }
  function put(f, script, d) {
    const ids = new Set(script.nodes.map((n) => n.id));
    f.direction = (f.direction || []).filter((x) => x.id !== d.id && ids.has(x.id));
    if (d.key || d.moves.length) f.direction.push(d);
  }
  return { read, actor, speaker, gestures, select, resolve, put };
})();
