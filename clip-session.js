// Saved bindings and a reversible working copy. Object URLs stay alive while undo can still restore them.
(function () {
  'use strict';
  function createClipSession(keyOf, release) {
    const clips = new Map(),
      draftClips = new Map(),
      owned = new Set();
    let dirty = false;
    function begin(draft) {
      draftClips.clear();
      dirty = false;
      if (draft)
        for (const a of draft.actions) {
          const clip = clips.get(keyOf(draft, a));
          if (clip) draftClips.set(a, clip);
        }
    }
    function set(action, clip) {
      dirty = true;
      if (clip) {
        owned.add(clip);
        draftClips.set(action, clip);
      } else draftClips.delete(action);
    }
    function restore(next) {
      clips.clear();
      for (const [k, v] of next) clips.set(k, v);
      begin(null);
    }
    function apply(project) {
      const next = new Map();
      for (const a of project.actions) {
        if (draftClips.has(a)) next.set(keyOf(project, a), draftClips.get(a));
      }
      restore(next);
    }
    function collect(history) {
      const inUse = new Set([...clips.values(), ...draftClips.values()]);
      for (const snapshot of history)
        if (snapshot.clipMap) for (const clip of snapshot.clipMap.values()) inUse.add(clip);
      for (const clip of owned)
        if (!inUse.has(clip)) {
          release(clip.url);
          owned.delete(clip);
        }
    }
    function reset() {
      restore([]);
      collect([]);
    }
    return {
      clips,
      begin,
      set,
      get: (a) => draftClips.get(a),
      changed: () => dirty,
      apply,
      restore,
      collect,
      reset,
    };
  }
  if (typeof window !== 'undefined') window.createClipSession = createClipSession;
  if (typeof module !== 'undefined' && module.exports) module.exports = createClipSession;
})();
