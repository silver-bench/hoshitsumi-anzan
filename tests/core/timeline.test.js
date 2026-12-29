import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimeline } from '../../src/core/timeline.js';

function run(options, delta) {
  const timeline = createTimeline(options);
  const log = [];
  for (let i = 0; i < 1e6 && timeline.current.phase !== 'done'; i++) {
    for (const e of timeline.tick(delta)) log.push({ ...e, at: timeline.elapsed });
  }
  return log;
}

const expected = (terms) => [
  ...Array.from({ length: terms }, (_, index) => [
    { phase: 'show', index },
    { phase: 'blank', index },
  ]).flat(),
  { phase: 'done', index: -1 },
];
const order = (log) => log.map(({ phase, index }) => ({ phase, index }));

test('表示72%・消灯28%の境界が最後の口までずれない', () => {
  const step = 0.001;
  for (const seconds of [0.25, 0.7, 1, 1.5, 2]) {
    const log = run({ terms: 15, seconds }, step);
    assert.deepEqual(order(log), expected(15));
    for (const { phase, index, at } of log) {
      const ideal =
        phase === 'done' ? 15 * seconds : (index + (phase === 'blank' ? 0.72 : 0)) * seconds;
      assert.ok(at - ideal > -1e-6 && at - ideal < step + 1e-6, `${seconds}秒 ${phase}${index}`);
    }
  }
});

test('60fpsでは境界との差が1フレーム以内', () => {
  for (const { phase, index, at } of run({ terms: 10, seconds: 0.7 }, 1 / 60)) {
    const ideal = phase === 'done' ? 7 : (index + (phase === 'blank' ? 0.72 : 0)) * 0.7;
    assert.ok(at - ideal > -1e-6 && at - ideal < 1 / 60 + 1e-6);
  }
});

test('最速設定で長時間止まっても、1回の更新で2区間以上進まない', () => {
  const timeline = createTimeline({ terms: 15, seconds: 0.25 });
  const log = [];
  while (timeline.current.phase !== 'done') {
    const entered = timeline.tick(30);
    assert.ok(entered.length <= 1);
    log.push(...entered);
  }
  assert.deepEqual(order(log), expected(15));
  assert.deepEqual(timeline.tick(1), []);
});
