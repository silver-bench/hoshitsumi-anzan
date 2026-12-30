import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEED_OPS } from '../../src/core/config.js';
import { createGame } from '../../src/core/game.js';
import { createSaveStore } from '../../src/core/save.js';
import { createSpeedSession, speedBaseGain, speedRecord } from '../../src/core/speed.js';
import { generateSpeedQuestion } from '../../src/core/speedQuestions.js';
import { gameAt, playFlash, seeded } from './helpers.js';

const LEVELS = [1, 2, 3, 4, 5];
const DT = 0.05;
const wait = (target, seconds) => {
  const happened = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) happened.push(...(target.tick(DT) ?? []));
  return happened;
};
const right = (s) => s.submit(s.state.question.answer);
const wrong = (s) => s.submit(s.state.question.answer + 1);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≒ ${b}`);
const answerSpeed = (game, ok = true) => game.submitSpeed(game.speed.question.answer + (ok ? 0 : 1));

test('全演算×全難易度で、答えは0以上の整数で式と一致する', () => {
  const compute = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b };
  for (const op of SPEED_OPS) {
    for (const level of LEVELS) {
      const rng = seeded(level * 31);
      let previous = null;
      const seen = new Set();
      for (let i = 0; i < 2000; i++) {
        const q = generateSpeedQuestion({ op, level }, rng, previous);
        assert.ok(Number.isInteger(q.answer) && q.answer >= 0, q.expression);
        assert.equal(compute[q.op](q.left, q.right), q.answer, q.expression);
        assert.equal(q.digits, String(q.answer).length);
        assert.notEqual(q.text, previous?.text);
        seen.add(q.op);
        previous = q;
      }
      assert.deepEqual([...seen].sort(), op === 'mix' ? ['add', 'div', 'mul', 'sub'] : [op]);
    }
  }
});

test('わりざんは割り切れ、商は1以上、0で割らない', () => {
  for (const level of LEVELS) {
    const edges = [() => 0, () => 0.999999];
    for (const rng of [seeded(level), ...edges]) {
      for (let i = 0; i < 3000; i++) {
        const { left, right: divisor, answer } = generateSpeedQuestion({ op: 'div', level }, rng);
        assert.ok(divisor >= 1 && answer >= 1);
        assert.equal(left % divisor, 0);
      }
    }
  }
});

test('ひきざんは答え0が適度に混ざる', () => {
  for (const level of LEVELS) {
    const rng = seeded(level + 5);
    let zero = 0;
    for (let i = 0; i < 4000; i++) zero += generateSpeedQuestion({ op: 'sub', level }, rng).exactZero;
    assert.ok(zero / 4000 > 0.08 && zero / 4000 < 0.28, `${level}: ${zero / 4000}`);
  }
});

test('かけざんは九九の一部 → 全段 → 2桁×1桁', () => {
  const tables = (level) => {
    const rng = seeded(level);
    return Array.from({ length: 3000 }, () => generateSpeedQuestion({ op: 'mul', level }, rng));
  };
  assert.ok(tables(1).every((q) => [2, 3, 5].some((t) => q.left === t || q.right === t)));
  assert.equal(new Set(tables(3).map((q) => q.text)).size, 81);
  for (const level of [4, 5]) assert.ok(tables(level).every((q) => q.left >= 10 && q.left <= 99 && q.right <= 9));
});

test('基本高度は3〜8m。難しいほど、速いほど高い', () => {
  assert.deepEqual(LEVELS.map((l) => speedBaseGain(l, 0)), [5, 6, 6, 7, 8]);
  assert.deepEqual(LEVELS.map((l) => speedBaseGain(l, 60)), [3, 4, 4, 5, 6]);
  assert.deepEqual([1.5, 1.6, 3, 3.1].map((s) => speedBaseGain(1, s)), [5, 4, 4, 3]);
});

test('60秒ちょうどで終わり、バーストの延長では伸びない', () => {
  const s = createSpeedSession({}, seeded(1));
  assert.deepEqual(wait(s, 30), []);
  for (let i = 0; i < 20; i++) right(s);
  close(s.state.remaining, 30);
  assert.deepEqual(wait(s, 29.95), ['burst:end']);
  assert.equal(s.finished, false);
  assert.deepEqual(s.tick(DT), ['end']);
  assert.equal(s.state.remaining, 0);
  assert.equal(right(s), null, '終了後の回答は無効');
  assert.deepEqual(s.tick(DT), []);
});

test('停止中は時間も回答も進まず、長い中断後も1回で大きく進まない', () => {
  const s = createSpeedSession({}, seeded(2));
  for (let i = 0; i < 5; i++) right(s);
  wait(s, 1);
  s.setPaused(true);
  const before = s.state;
  assert.deepEqual(wait(s, 100), []);
  assert.equal(right(s), null);
  assert.deepEqual(s.state, before);
  s.setPaused(false);
  s.tick(300);
  close(s.state.remaining, 58.95);
  close(s.state.burst.remaining, 8.95);
  for (const bad of [0, -5, NaN, undefined]) s.tick(bad);
  close(s.state.remaining, 58.95);
});

test('5連続でゲージ満タン → 10秒のバースト。不正解でゲージは0に戻る', () => {
  const s = createSpeedSession({}, seeded(3));
  for (let i = 1; i <= 4; i++) {
    right(s);
    assert.equal(s.state.gauge, i);
  }
  assert.equal(wrong(s).lostCombo, 4);
  assert.deepEqual([s.state.gauge, s.state.combo, s.state.burst], [0, 0, null]);
  for (let i = 0; i < 4; i++) assert.equal(right(s).burstStarted, false);
  const fifth = right(s);
  assert.deepEqual([fifth.burstStarted, fifth.inBurst], [true, false]);
  assert.deepEqual(s.state.burst, { remaining: 10, extended: 0 });
  assert.deepEqual(wait(s, 9.95), []);
  assert.deepEqual(s.tick(DT), ['burst:end']);
  assert.equal(s.state.burst, null);
  assert.equal(right(s).inBurst, false);
  assert.equal(s.state.gauge, 1, '終わったあとは、またためられる');
});

test('バースト延長は正解ごとに+0.5秒、1回につき合計+5秒まで', () => {
  const s = createSpeedSession({}, seeded(4));
  for (let i = 0; i < 5; i++) right(s);
  const extended = Array.from({ length: 13 }, () => right(s).extended);
  assert.deepEqual(extended, [...Array(10).fill(0.5), 0, 0, 0]);
  assert.deepEqual(s.state.burst, { remaining: 15, extended: 5 });
  assert.equal(s.state.gauge, 0, 'バースト中はたまらない');
  const miss = wrong(s);
  assert.deepEqual([miss.inBurst, miss.extended], [true, 0]);
  close(s.state.burst.remaining, 15);
  assert.equal(s.state.combo, 0);
  assert.deepEqual(wait(s, 15), ['burst:end']);
  close(s.state.remaining, 45);
  for (let i = 0; i < 5; i++) right(s);
  assert.deepEqual(s.state.burst, { remaining: 10, extended: 0 }, '2回目は延長枠も戻る');
});

test('autoSubmit は桁数がそろったときだけ判定し、OFFなら submit を待つ', () => {
  const find = (settings) => {
    const s = createSpeedSession({ op: 'mul', level: 5, ...settings }, seeded(5));
    while (s.state.question.digits !== 3) right(s);
    return s;
  };
  const on = find({ autoSubmit: true });
  const text = String(on.state.question.answer);
  for (const partial of ['', text[0], text.slice(0, 2), `0${text.slice(0, 2)}`, 'abc']) assert.equal(on.input(partial), null);
  assert.equal(on.input(text).isCorrect, true);
  const off = find({ autoSubmit: false });
  const { answer } = off.state.question;
  assert.equal(off.input(answer), null);
  for (const bad of ['', '-5', '1.5', null, undefined]) assert.equal(off.submit(bad), null);
  assert.equal(off.submit(answer).isCorrect, true);
});

test('フラッシュ暗算とスピード計算のコンボは互いに影響しない', () => {
  const { game, storage } = gameAt(0);
  for (let i = 0; i < 3; i++) playFlash(game);
  game.next();
  game.startSpeed({ op: 'add', level: 1 });
  assert.equal(game.phase, 'speed');
  assert.equal(game.speed.combo, 0);
  answerSpeed(game);
  answerSpeed(game);
  answerSpeed(game, false);
  assert.equal(game.slot.combo, 3, 'スピード計算の不正解でも保存コンボは残る');
  for (let i = 0; i < 6; i++) answerSpeed(game);
  assert.equal(game.speed.combo, 6);
  game.startSpeed();
  assert.deepEqual([game.speed.combo, game.speed.gauge, game.speed.burst, game.speed.answered], [0, 0, null, 0]);
  answerSpeed(game);
  game.endSet();
  assert.equal(createGame({ store: createSaveStore(storage) }).slot.combo, 3);
  playFlash(game);
  assert.equal(game.slot.combo, 4);
  assert.equal(game.slot.tower.length, 3 + 2 + 6 + 1 + 1, '塔は共通');
});

test('バースト中だけ高度1.5倍・3連続ごとにレア。発動した問題には効かない', () => {
  const { game, log, record } = gameAt(0);
  record('speed:correct', 'speed:burst:start', 'speed:burst:end');
  game.startSpeed({ op: 'add', level: 1 });
  for (let i = 0; i < 9; i++) answerSpeed(game);
  const answers = log.filter((e) => e.type === 'speed:correct');
  assert.deepEqual(answers.map((e) => e.breakdown.burst), [1, 1, 1, 1, 1, 1.5, 1.5, 1.5, 1.5]);
  assert.deepEqual(answers.map((e) => e.block.gain), [5, 5, 5, 5, 5, 8, 8, 8, 8]);
  assert.deepEqual(answers.map((e) => e.block.rarity !== 'glass'), [0, 0, 0, 0, 1, 1, 0, 0, 1].map(Boolean));
  assert.equal(game.slot.altitude, 25 + 32);
  assert.equal(log.filter((e) => e.type === 'speed:burst:start').length, 1);
  wait(game, 12);
  assert.equal(log.at(-1).type, 'speed:burst:end');
});

test('レーダー装備時のバースト中は2連続ごとにレア。アイテムと解放も共通', () => {
  const { game, log, record } = gameAt(6998, { items: { plus: 'boosterMagnet', boost: null } });
  record('reward', 'stage');
  game.startSpeed();
  answerSpeed(game);
  assert.deepEqual(log.map((e) => e.id), ['dreamBlackHole', 'flowerTiara', 'rareRadar']);
  assert.equal(game.slot.items.boost, 'rareRadar');
  for (let i = 0; i < 8; i++) answerSpeed(game);
  assert.deepEqual(game.slot.tower.map((b) => b.rarity !== 'glass'), [0, 0, 1, 0, 0, 1, 0, 1, 0].map(Boolean));
  assert.equal(game.slot.tower[1].gain, 13); // (5 + 5) × 1.3
  assert.equal(game.slot.tower[5].gain, 20); // (5 + 5) × 1.3 × 1.5 = 19.5
});

test('不正解の直後に正解を見せる0.6秒は、次の問題の速さに数えない', () => {
  const s = createSpeedSession({}, seeded(6));
  wrong(s);
  wait(s, 0.6);
  close(right(s).seconds, 0);
  wait(s, 0.6);
  close(right(s).seconds, 0.6);
});

test('結果の獲得高度は、アイテムとバーストを含む今回ぶんの合計', () => {
  const { game, log, record } = gameAt(300, { items: { plus: 'pebble', boost: null } });
  record('speed:end');
  for (const n of [8, 3]) {
    const before = game.slot.altitude;
    game.startSpeed({ op: 'add', level: 1 });
    for (let i = 0; i < n; i++) answerSpeed(game);
    answerSpeed(game, false);
    game.endSet();
    assert.ok(log.at(-1).gained > n * 3);
    assert.equal(log.at(-1).gained, game.slot.altitude - before);
  }
});

test('60秒で終わり、演算×難易度別の自己ベストをスロット別に保存する', () => {
  const { game, storage, log, record } = gameAt(0);
  record('speed:end');
  const play = (settings, answers) => {
    game.startSpeed(settings);
    for (const ok of answers) answerSpeed(game, ok);
    wait(game, 60);
    assert.equal(game.phase, 'complete');
    assert.equal(game.speed, null);
    return log.at(-1);
  };
  const first = play({ op: 'div', level: 3 }, [true, true, false, true]);
  assert.deepEqual(
    [first.answered, first.correct, first.maxCombo, first.completed, first.isBestCorrect, first.isBestCombo],
    [4, 3, 2, true, true, true],
  );
  const second = play({}, [true, true, true]);
  assert.deepEqual(second.settings, first.settings, '前回の設定を引き継ぐ');
  assert.deepEqual([second.isBestCorrect, second.isBestCombo], [false, true]);
  assert.deepEqual(second.best, { correct: 3, combo: 3 });
  play({ op: 'mix' }, [true]);

  const loaded = createSaveStore(storage).load(1);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.data, game.slot);
  assert.deepEqual(speedRecord(loaded.data.speed, { op: 'div', level: 3 }), { correct: 3, combo: 3 });
  assert.deepEqual(speedRecord(loaded.data.speed, { op: 'mix', level: 3 }), { correct: 1, combo: 1 });
  assert.deepEqual(speedRecord(loaded.data.speed, { op: 'add', level: 3 }), { correct: 0, combo: 0 });
  game.selectSlot(2);
  assert.deepEqual(game.slot.speed.records, {});
});

test('ゲーム側の停止・切替・中断', () => {
  const { game, log, record } = gameAt(0);
  record('speed:end');
  assert.equal(game.setSpeedPaused(true), false);
  assert.equal(game.submitSpeed('5'), null);
  assert.equal(game.inputSpeed('5'), null);
  game.startSpeed({ autoSubmit: true });
  assert.equal(game.submitAnswer('5'), null, 'フラッシュ暗算の回答は受け付けない');
  assert.equal(game.next(), false);
  assert.equal(game.setSpeedPaused(true), true);
  wait(game, 5);
  assert.equal(game.speed.remaining, 60);
  assert.equal(game.inputSpeed(game.speed.question.answer), null);
  game.setSpeedPaused(false);
  assert.equal(game.inputSpeed(game.speed.question.answer), true);
  assert.equal(game.endSet(), true);
  assert.equal(log.at(-1).completed, false);
  assert.equal(game.endSet(), false);
  game.startSpeed();
  game.selectSlot(3);
  assert.deepEqual([game.phase, game.speed], ['idle', null]);
  game.startSpeed();
  game.startSet();
  assert.deepEqual([game.phase, game.speed], ['ready', null]);
});
