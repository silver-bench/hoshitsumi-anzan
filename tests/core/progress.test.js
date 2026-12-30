import test from 'node:test';
import assert from 'node:assert/strict';
import { ENDLESS, PRESETS } from '../../src/core/config.js';
import { altitudeGain, blockRarity, difficultyPoints, layerIndex, unlockedParts } from '../../src/core/progress.js';
import { createGame } from '../../src/core/game.js';
import { createSaveStore } from '../../src/core/save.js';
import { fakeStorage, seeded } from './helpers.js';

const EVENTS = ['answer:correct', 'answer:incorrect', 'milestone', 'layer', 'unlock', 'set:end'];

function setup(storage = fakeStorage()) {
  const game = createGame({ store: createSaveStore(storage), rng: seeded(7) });
  const log = [];
  for (const type of EVENTS) game.on(type, (detail) => log.push({ type, ...detail }));
  return { game, log, storage };
}
function flash(game) {
  game.beginFlash();
  while (game.phase === 'flashing') game.tick(0.05);
}
function answer(game, correct = true) {
  flash(game);
  return game.submitAnswer(game.question.answer + (correct ? 0 : 1));
}

test('難易度点と高度の代表値', () => {
  assert.deepEqual(Object.values(PRESETS).map(difficultyPoints), [0, 2, 5, 5, 10]);
  const row = (p) => [1, 2, 3, 4, 5, 6, 99].map((c) => altitudeGain(PRESETS[p], c));
  assert.deepEqual(row('hajimete'), [10, 16, 17, 19, 21, 22, 22]);
  assert.deepEqual(row('master'), [22, 24, 25, 27, 28, 30, 30]);
});

test('高度は10または15〜30の整数で、コンボが伸びて減ることはない', () => {
  for (let digits = 1; digits <= 3; digits++) {
    for (let terms = 3; terms <= 15; terms++) {
      for (const seconds of [0.25, 0.5, 1, 1.5, 2]) {
        let previous = 0;
        for (let combo = 1; combo <= 12; combo++) {
          const gain = altitudeGain({ digits, terms, seconds }, combo);
          assert.ok(Number.isInteger(gain) && (gain === 10 || (gain >= 15 && gain <= 30)));
          assert.ok(gain >= previous);
          previous = gain;
        }
      }
    }
  }
});

test('レアブロックは5連続ごと、難易度とコンボで変わる', () => {
  const rare = (p, c) => blockRarity(PRESETS[p], c);
  assert.deepEqual([1, 4, 6].map((c) => rare('master', c)), ['glass', 'glass', 'glass']);
  assert.deepEqual([rare('hajimete', 5), rare('hajimete', 10)], ['crystal', 'aurora']);
  assert.deepEqual([rare('hayai', 5), rare('hayai', 10)], ['aurora', 'galaxy']);
  assert.equal(rare('master', 5), 'galaxy');
});

test('レイヤーと解放の境界', () => {
  assert.deepEqual([0, 99, 100, 399, 400, 500, 9999].map(layerIndex), [0, 0, 1, 3, 4, 4, 4]);
  assert.deepEqual(
    [99, 100, 199, 200, 299, 300].map((a) => unlockedParts(a).join()),
    ['', 'color', 'color', 'color,hat', 'color,hat', 'color,hat,ring'],
  );
});

test('正解で1ブロック・高度・コンボが増え、100m突破と解放が1回ずつ起きる', () => {
  const { game, log } = setup();
  game.startSet({ setSize: ENDLESS });
  let expectedAltitude = 0;
  for (let i = 1; i <= 30; i++) {
    assert.equal(answer(game), true);
    // 200m で自動装備される「ほしの小石」(+3m) は、その次の正解から効く
    expectedAltitude += altitudeGain(PRESETS.hajimete, i) + (expectedAltitude >= 200 ? 3 : 0);
    assert.equal(game.slot.tower.length, i);
    assert.equal(game.slot.combo, i);
    assert.equal(game.slot.altitude, expectedAltitude);
    assert.equal(game.submitAnswer(game.question.answer), null, '二重回答は無効');
    game.next();
  }
  assert.ok(expectedAltitude > 500);
  assert.deepEqual(
    log.filter((e) => e.type === 'milestone').map((e) => e.altitude),
    Array.from({ length: Math.floor(expectedAltitude / 100) }, (_, i) => (i + 1) * 100),
  );
  assert.deepEqual(log.filter((e) => e.type === 'unlock').map((e) => e.id), ['color', 'hat', 'ring']);
  assert.deepEqual(log.filter((e) => e.type === 'layer').map((e) => e.layer), [1, 2, 3, 4]);
});

test('不正解はコンボだけ戻し、つぎへ待ちになる', () => {
  const { game, log } = setup();
  game.startSet({ mode: 'sub', setSize: ENDLESS });
  answer(game);
  game.next();
  answer(game);
  game.next();
  const before = game.slot;
  const { expression } = game.question;
  assert.equal(answer(game, false), false);
  assert.equal(game.phase, 'confirm');
  assert.equal(game.slot.combo, 0);
  assert.equal(game.slot.tower, before.tower);
  assert.equal(game.slot.altitude, before.altitude);
  assert.equal(log.at(-1).expression, expression);
  assert.equal(log.at(-1).lostCombo, 2);
  for (let i = 0; i < 100; i++) game.tick(0.05);
  assert.equal(game.phase, 'confirm', '自動では進まない');
  assert.equal(game.next(), true);
  assert.equal(game.phase, 'ready');
});

test('出題中の回答と空欄は受け付けず、表示順はもとの式どおり', () => {
  const { game } = setup();
  const shown = [];
  game.on('flash:show', (e) => shown.push(e));
  game.startSet({ mode: 'sub', preset: 'futsuu' });
  assert.equal(game.submitAnswer(game.question.answer), null);
  game.beginFlash();
  game.tick(0);
  assert.equal(game.submitAnswer(game.question.answer), null);
  while (game.phase === 'flashing') game.tick(0.05);
  assert.deepEqual(shown.map((e) => e.value), game.question.terms);
  assert.deepEqual(shown.map((e) => e.isBase), [true, false, false, false, false]);
  for (const bad of ['', ' ', 'abc', null, undefined, '1.5']) assert.equal(game.submitAnswer(bad), null);
  assert.equal(game.phase, 'answering');
  assert.equal(game.submitAnswer(String(game.question.answer)), true);
});

test('セットは規定の問題数で終わり、途中終了もできる', () => {
  for (const setSize of [3, 5, 10]) {
    const { game, log } = setup();
    game.startSet({ setSize });
    for (let i = 0; i < setSize; i++) {
      assert.notEqual(game.phase, 'complete');
      answer(game, i !== 0);
      game.next();
    }
    assert.equal(game.phase, 'complete');
    assert.deepEqual(log.at(-1), { type: 'set:end', answered: setSize, correct: setSize - 1, completed: true });
  }
  const { game, log } = setup();
  game.startSet({ setSize: ENDLESS });
  answer(game);
  game.next();
  assert.equal(game.endSet(), true);
  assert.equal(game.slot.combo, 1);
  assert.equal(log.at(-1).completed, false);
});

test('着せ替えは解放後だけ装着でき、キャラ別に保存される', () => {
  const { game, storage } = setup();
  assert.equal(game.setEquipped('hoshinoko', 'color', true), false);
  game.startSet({ setSize: ENDLESS });
  while (game.slot.altitude < 100) {
    answer(game);
    game.next();
  }
  assert.equal(game.setEquipped('hoshinoko', 'color', true), true);
  assert.equal(game.setEquipped('hoshinoko', 'hat', true), false);
  assert.equal(game.setEquipped('nobody', 'color', true), false);
  assert.equal(game.setCharDisplay('tobodori'), true);
  assert.equal(game.setCharDisplay('nobody'), false);
  const again = createGame({ store: createSaveStore(storage) });
  assert.deepEqual(again.slot, game.slot);
  assert.equal(again.slot.equipped.hoshinoko.color, true);
  assert.equal(again.slot.equipped.tobodori.color, false);
  assert.equal(again.slot.charDisplay, 'tobodori');
});
