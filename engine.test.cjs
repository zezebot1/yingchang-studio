'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const StageEngine = require('./engine.js');
const turn = () => new Promise((resolve) => setImmediate(resolve));
const action = { id: 'sit', label: '坐下', from: 'stand', to: 'seat', shot: 'wide', ms: 600 };
const cue = { actor: '林', line: '等等。', emotion: '犹豫', action };

function setup(options) {
  const plays = [];
  const record = (payload, signal) =>
    new Promise((resolve, reject) => {
      plays.push({ payload, signal, resolve, reject });
    });
  const engine = new StageEngine({ speak: record, act: record }, options);
  const phases = [];
  const start = (input = cue) => engine.run(input, (phase) => phases.push(phase));
  return { engine, plays, phases, start };
}

test('语音和动作串行，只有动作结束后才成功，占用期间拒绝新请求', async () => {
  const { engine, plays, phases, start } = setup();
  const request = { ...cue, action: { ...action } };
  const pending = start(request);
  request.action.id = 'changed';
  assert.equal(engine.busy, true);
  assert.deepEqual(await start(), { ok: false, status: 'busy' });
  assert.deepEqual(phases, ['speech']);
  assert.deepEqual(plays[0].payload, { actor: '林', line: '等等。', emotion: '犹豫' });
  assert.ok(plays[0].signal instanceof AbortSignal);
  plays[0].resolve();
  await turn();
  assert.deepEqual(plays[1].payload, { actor: '林', action });
  assert.deepEqual(phases, ['speech', 'motion']);
  assert.equal(engine.busy, true);
  plays[1].resolve();
  assert.deepEqual(await pending, { ok: true, status: 'done' });
  assert.deepEqual(phases, ['speech', 'motion', 'done']);
  assert.equal(engine.busy, false);
});

test('没有动作时直接结束', async () => {
  const { plays, phases, start } = setup();
  const pending = start({ ...cue, action: null });
  plays[0].resolve();
  assert.equal((await pending).ok, true);
  assert.deepEqual(phases, ['speech', 'done']);
  assert.equal(plays.length, 1);
});

for (const step of [0, 1]) {
  const name = step === 0 ? '语音' : '动作';
  const prefix = ['speech', 'motion'].slice(0, step + 1);

  test(name + '被取消后立即释放，旧回调不污染新任务', async () => {
    const { engine, plays, phases, start } = setup();
    const first = start();
    if (step) {
      plays[0].resolve();
      await turn();
    }
    engine.cancel();
    engine.cancel();
    assert.equal(engine.busy, false);
    assert.equal(plays[step].signal.aborted, true);
    const second = start({ ...cue, action: null });
    assert.deepEqual(await first, { ok: false, status: 'cancelled' });
    if (step) plays[step].reject(new Error('过期错误'));
    else plays[step].resolve();
    await turn();
    assert.equal(engine.busy, true);
    assert.deepEqual(phases, [...prefix, 'cancelled', 'speech']);
    plays[step + 1].resolve();
    assert.equal((await second).ok, true);
    assert.deepEqual(phases, [...prefix, 'cancelled', 'speech', 'done']);
  });

  test(name + '超时不等待播放器响应，过期结果无效', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { engine, plays, phases, start } = setup({ speechTimeout: 50, motionTimeout: 80 });
    const first = start();
    if (step) {
      plays[0].resolve();
      await turn();
    }
    t.mock.timers.tick(step ? 79 : 49);
    assert.equal(engine.busy, true);
    t.mock.timers.tick(1);
    assert.equal(plays[step].signal.aborted, true);
    const second = start({ ...cue, action: null });
    assert.deepEqual(await first, { ok: false, status: 'failed', error: name + '播放超时' });
    plays[step].resolve();
    await turn();
    assert.deepEqual(phases, [...prefix, 'failed', 'speech']);
    plays[step + 1].resolve();
    assert.equal((await second).ok, true);
    t.mock.timers.tick(1000);
    assert.deepEqual(phases, [...prefix, 'failed', 'speech', 'done']);
  });

  test(name + '播放报错后中止', async () => {
    const { engine, plays, phases, start } = setup();
    const pending = start();
    if (step) {
      plays[0].resolve();
      await turn();
    }
    plays[step].reject(new Error('播放中断'));
    assert.deepEqual(await pending, { ok: false, status: 'failed', error: '播放中断' });
    assert.deepEqual(phases, [...prefix, 'failed']);
    assert.equal(engine.busy, false);
  });
}

test('阶段回调内取消，不启动对应播放器', async () => {
  const { engine, plays } = setup();
  const observed = [];
  const pending = engine.run(cue, (phase) => {
    observed.push(phase);
    if (phase === 'motion') engine.cancel();
  });
  plays[0].resolve();
  assert.equal((await pending).status, 'cancelled');
  assert.equal(plays.length, 1);
  assert.deepEqual(observed, ['speech', 'motion', 'cancelled']);
});

test('同步异常、无完成信号及明确失败均不能触发动作', async () => {
  for (const speak of [
    () => {
      throw new Error('断开');
    },
    () => {},
    async () => ({ ok: false }),
  ]) {
    const engine = new StageEngine({ speak });
    const phases = [];
    const result = await engine.run(cue, (phase) => phases.push(phase));
    assert.deepEqual(phases, ['speech', 'failed']);
    assert.equal(result.status, 'failed');
    assert.ok(result.error);
  }
});
