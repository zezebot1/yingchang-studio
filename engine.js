// 对接播放器时，speak 和 act 必须等真实播放结束才兑现 Promise。收到 abort 时停止播放并解绑事件。
(function () {
  'use strict';

  class StageEngine {
    constructor(adapter, { speechTimeout = 20000, motionTimeout = 15000 } = {}) {
      this.adapter = adapter;
      this.timeouts = { speech: speechTimeout, motion: motionTimeout };
      this.current = null;
    }

    get busy() {
      return this.current !== null;
    }

    run(cue, onPhase = () => {}) {
      if (this.busy) return Promise.resolve({ ok: false, status: 'busy' });
      return new Promise((resolve) => {
        const job = { controller: new AbortController(), resolve, onPhase };
        this.current = job;
        this._play(job, cue);
      });
    }

    cancel() {
      if (this.current) this._finish(this.current, 'cancelled');
    }

    async _play(job, cue) {
      try {
        const { line, emotion, actor } = cue;
        const action = cue.action == null ? null : { ...cue.action };
        if (!cue.direct) await this._step(job, 'speech', 'speak', { line, emotion, actor });
        if (job !== this.current) return;
        if (action) await this._step(job, 'motion', 'act', { action, actor });
        this._finish(job, 'done');
      } catch (error) {
        this._finish(job, 'failed', error);
      }
    }

    async _step(job, phase, method, payload) {
      job.onPhase(phase);
      if (job !== this.current) return;
      const name = phase === 'speech' ? '语音' : '动作';
      job.timer = setTimeout(() => {
        this._finish(job, 'failed', new Error(name + '播放超时'));
      }, this.timeouts[phase]);
      const playback = this.adapter[method](payload, job.controller.signal);
      if (!playback || typeof playback.then !== 'function') {
        throw new Error(name + '接口未返回播放完成的 Promise');
      }
      const result = await playback;
      if (job !== this.current) return;
      clearTimeout(job.timer);
      if (result === false || (result && result.ok === false)) {
        throw new Error(result.error || name + '播放失败');
      }
    }

    _finish(job, status, error) {
      // 只有当前轮次可以结算。先关闭旧播放器，再允许回调发起新轮次。
      if (job !== this.current || job.controller.signal.aborted) return;
      clearTimeout(job.timer);
      if (status !== 'done') job.controller.abort();
      this.current = null;
      const result = { ok: status === 'done', status };
      if (status === 'failed') result.error = String((error && error.message) || error || '播放失败');
      job.resolve(result);
      try {
        job.onPhase(status);
      } catch (observerError) {
        console.error('演出结束回调异常', observerError);
      }
    }
  }

  if (typeof window !== 'undefined') window.StageEngine = StageEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = StageEngine;
})();
