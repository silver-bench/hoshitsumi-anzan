import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMinutes, CLOCK_DELTAS, classifyClockMistake, clockAdvice, formatTime, generateClockQuestion, hourAngle, minuteAngle,
} from '../../src/core/clock.js';
import { createClockInput, isHourPending, pressClockKey, selectClockField } from '../../src/core/clockInput.js';
import { createGame } from '../../src/core/game.js';
import { createSaveStore, slotKey } from '../../src/core/save.js';
import { fakeStorage, gameAt, playFlash, seeded } from './helpers.js';

const sample = (level, n = 4000) => {
  const rng = seeded(level);
  const list = [];
  let previous = null;
  for (let i = 0; i < n; i++) list.push((previous = generateClockQuestion(level, rng, previous)));
  return list;
};
const values = (list, pick) => [...new Set(list.map(pick))].sort((a, b) => a - b);
const range = (n, step = 1, from = 0) => Array.from({ length: n }, (_, i) => from + i * step);

test('5レベルの出題範囲と、同じ時刻が続かないこと', () => {
  const minutes = { 1: [0], 2: [0, 30], 3: range(12, 5), 4: range(60), 5: range(12, 5) };
  for (let level = 1; level <= 5; level++) {
    const list = sample(level);
    assert.deepEqual(values(list, (q) => q.hour), range(12, 1, 1));
    assert.deepEqual(values(list, (q) => q.minute), minutes[level]);
    assert.deepEqual(values(list, (q) => q.delta), level === 5 ? [...CLOCK_DELTAS] : [0]);
    list.slice(1).forEach((q, i) => assert.ok(q.hour !== list[i].hour || q.minute !== list[i].minute, `Lv.${level} が連続`));
    for (const q of list) assert.deepEqual(q.answer, addMinutes(q, q.delta));
  }
  const near = sample(3).filter((q) => q.minute >= 45).length / 4000;
  assert.ok(near > 0.35 && near < 0.55, `短針が次の数字に近い問題の割合 ${near}`);
});

test('乱数が同じ値ばかりでも、直前と同じ時刻にならない', () => {
  for (const r of [0, 0.5, 0.999999]) {
    const first = generateClockQuestion(1, () => r);
    const second = generateClockQuestion(1, () => r, first);
    assert.notEqual(second.hour, first.hour);
    assert.ok(second.hour >= 1 && second.hour <= 12);
  }
});

test('針の角度（短針は分に連動）', () => {
  assert.deepEqual([hourAngle(12, 0), hourAngle(3, 0), hourAngle(3, 50), hourAngle(12, 30), hourAngle(11, 55)], [0, 90, 115, 15, 357.5]);
  assert.deepEqual([minuteAngle(0), minuteAngle(15), minuteAngle(59)], [0, 90, 354]);
});

test('Lv.5 の12時またぎは1時に戻る', () => {
  assert.deepEqual(addMinutes({ hour: 12, minute: 50 }, 15), { hour: 1, minute: 5 });
  assert.deepEqual(addMinutes({ hour: 11, minute: 50 }, 10), { hour: 12, minute: 0 });
  assert.deepEqual(addMinutes({ hour: 12, minute: 0 }, 30), { hour: 12, minute: 30 });
});

test('ふん・ぷんの読み分け', () => {
  assert.deepEqual([0, 3, 5, 10, 15, 30, 50].map((minute) => formatTime({ hour: 1, minute })),
    ['1じ 00ふん', '1じ 03ぷん', '1じ 05ふん', '1じ 10ぷん', '1じ 15ふん', '1じ 30ぷん', '1じ 50ぷん']);
});

const type = (keys, fixed = false) => {
  let state = createClockInput(fixed);
  let submit = null;
  for (const key of keys) ({ state, submit } = pressClockKey(state, key));
  return { state, submit };
};
const submitted = (keys, fixed) => type(keys, fixed).submit;

test('テンキー: じ と ふん の2枠', () => {
  assert.deepEqual(submitted(['1', 'ok', '0', '5', 'ok']), { hour: 1, minute: 5 }, '1じ05ふん（つぎへ）');
  assert.deepEqual(submitted(['1', 'ok', '5', 'ok']), { hour: 1, minute: 5 }, '5 でも 5分');
  assert.deepEqual(submitted(['1', '2', '3', '0', 'ok']), { hour: 12, minute: 30 });
  assert.deepEqual(submitted(['3', '0', '5', 'ok']), { hour: 3, minute: 5 });
  assert.deepEqual(submitted(['0', '3', '0', 'ok']), { hour: 3, minute: 0 }, '先頭の0は無視、0分は 0 でよい');
  assert.deepEqual(submitted(['1', '0', '0', '0', 'ok']), { hour: 10, minute: 0 });
  assert.deepEqual(submitted(['1', '1', '4', '5', 'ok']), { hour: 11, minute: 45 });
  assert.deepEqual(submitted(['1', '4', '5', 'ok']), { hour: 1, minute: 45 }, '1 のあとの 3〜9 は ふん');
  assert.equal(submitted(['3', 'ok']), null, 'ふん が空なら判定しない');
  assert.equal(submitted(['ok']), null);
  assert.equal(isHourPending(type(['1']).state), true);
  assert.equal(isHourPending(type(['1', 'ok']).state), false);
  assert.equal(type(['3', '6', '0']).state.minute, '6', '59 を超える数字は入らない');
  assert.equal(type(['3', '1', '2', '3']).state.minute, '12', '2桁まで');
});

test('テンキー: Lv.1 は ふん が 00 固定', () => {
  assert.deepEqual(submitted(['7', 'ok'], true), { hour: 7, minute: 0 });
  assert.deepEqual(submitted(['1', 'ok'], true), { hour: 1, minute: 0 });
  assert.deepEqual(submitted(['1', '2', 'ok'], true), { hour: 12, minute: 0 });
  assert.deepEqual(submitted(['1', '5', 'ok'], true), { hour: 5, minute: 0 }, 'うちなおし');
  const { state } = type(['4', 'del'], true);
  assert.deepEqual([state.hour, state.minute, state.field], ['', '00', 'hour']);
  assert.equal(selectClockField(state, 'minute'), state);
});

test('テンキー: けす と 枠のタップ', () => {
  const back = type(['3', '4', 'del']).state;
  assert.deepEqual([back.hour, back.minute, back.field], ['3', '', 'minute']);
  const toHour = type(['3', '4', 'del', 'del']).state;
  assert.deepEqual([toHour.hour, toHour.minute, toHour.field], ['', '', 'hour'], 'ふん が空なら じ に戻って消す');
  assert.equal(type(['1', '2', 'del']).state.hour, '1');
  let state = selectClockField(type(['3', '1', '5']).state, 'hour');
  ({ state } = pressClockKey(state, '8'));
  assert.deepEqual([state.hour, state.minute, state.field], ['8', '15', 'minute'], '選び直すと書き換え');
  state = selectClockField(state, 'minute');
  ({ state } = pressClockKey(state, '4'));
  assert.equal(state.minute, '4');
  assert.equal(selectClockField(type(['1']).state, 'minute').hour, '1');
});

test('つまずきの種類', () => {
  const at = (hour, minute) => ({ hour, minute });
  assert.equal(classifyClockMistake(at(4, 50), at(3, 50)), 'hourAhead');
  assert.equal(classifyClockMistake(at(1, 55), at(12, 55)), 'hourAhead');
  assert.equal(classifyClockMistake(at(4, 10), at(3, 10)), 'other', '短針が次の数字に近くない');
  assert.equal(classifyClockMistake(at(3, 3), at(3, 15)), 'faceNumber');
  assert.equal(classifyClockMistake(at(3, 12), at(3, 0)), 'faceNumber');
  assert.equal(classifyClockMistake(at(2, 3), at(3, 15)), 'other');
  const question = { answer: at(3, 50), delta: 0 };
  assert.equal(clockAdvice(question, at(4, 50)), 'おしい！ みじかい針は 3 と 4 のあいだだから『3じ』だよ！');
  assert.equal(clockAdvice({ answer: at(3, 15), delta: 0 }, at(3, 3)), 'ながい針は 5ふんずつ かぞえるよ！（3 のところは 15ふん）');
  assert.equal(clockAdvice(question, at(1, 1)), 'せいかいは 3じ 50ぷん だよ！ 針のばしょを みてみよう');
});

const answer = (game, ok = true) => {
  if (game.phase === 'clockCorrect' || game.phase === 'clockConfirm') game.next();
  const { hour, minute } = game.clock.question.answer;
  return game.submitClock({ hour, minute: ok ? minute : (minute + 1) % 60 });
};

test('レベルごとの基本高度。時間制限はない', () => {
  for (const [level, base] of [[1, 25], [2, 30], [3, 40], [4, 50], [5, 60]]) {
    const { game } = gameAt(0);
    game.startClock({ level });
    for (let i = 0; i < 2000; i++) game.tick(0.05);
    assert.equal(game.phase, 'clock');
    assert.equal(answer(game), true);
    assert.equal(game.slot.tower[0].gain, base);
  }
});

test('アイテムの加算・乗算と、5連続のレア確定は共通。100m超のブロックも保存できる', () => {
  const { game, storage } = gameAt(9500, { items: { plus: 'galaxyEngine', boost: 'auroraFeather' } });
  game.startClock({ level: 5 });
  for (let i = 0; i < 5; i++) answer(game);
  assert.equal(game.slot.tower[0].gain, 113); // (60 + 15) × 1.5
  assert.notEqual(game.slot.tower[4].rarity, 'glass');
  assert.equal(game.slot.tower[4].mode, 'clock');
  const loaded = createSaveStore(storage).load(1);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.data, game.slot);
});

test('コンボはモード別。とけいよみの不正解はフラッシュ暗算のコンボを消さない', () => {
  const { game, storage } = gameAt(0);
  for (let i = 0; i < 3; i++) playFlash(game);
  game.startClock({ level: 2 });
  answer(game);
  answer(game);
  assert.equal(answer(game, false), false);
  assert.deepEqual([game.phase, game.slot.combo, game.slot.clock.combo], ['clockConfirm', 3, 0]);
  assert.equal(game.slot.tower.length, 5, 'タワーは崩れない');
  answer(game);
  game.endSet();
  assert.equal(game.phase, 'complete');
  playFlash(game);
  assert.deepEqual([game.slot.combo, game.slot.clock.combo], [4, 1]);
  assert.equal(createGame({ store: createSaveStore(storage) }).slot.clock.level, 2);
});

test('回答の受け付けと、ほかのモードへの切り替え', () => {
  const { game } = gameAt(0);
  assert.equal(game.submitClock({ hour: 1, minute: 0 }), null);
  game.startClock();
  for (const bad of [null, {}, { hour: 0, minute: 0 }, { hour: 13, minute: 0 }, { hour: 1, minute: 60 }]) assert.equal(game.submitClock(bad), null);
  assert.equal(game.submitAnswer('1'), null);
  game.startSpeed();
  assert.equal(game.clock, null);
  game.startClock();
  assert.equal(game.speed, null);
  game.startSet();
  assert.deepEqual([game.phase, game.clock], ['ready', null]);
  game.startClock();
  game.selectSlot(2);
  assert.deepEqual([game.phase, game.clock], ['idle', null]);
});

test('とけいよみ追加前のセーブは、そのまま読めて書き換わらない', () => {
  const { game, storage } = gameAt(0);
  for (let i = 0; i < 3; i++) playFlash(game);
  const before = storage.getItem(slotKey(1));
  assert.ok(!before.includes('"clock"'), '使っていなければ clock は書かない');
  const store = createSaveStore(fakeStorage({ [slotKey(1)]: before }));
  const { status, data } = store.load(1);
  assert.equal(status, 'ok');
  assert.deepEqual(data.clock, { level: 1, combo: 0 });
  assert.equal(data.combo, 3);
});
