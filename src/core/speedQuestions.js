// スピード計算の出題。すべて「□ 演算 □」の2項で、答えは0以上の整数。
import { SPEED_LEVELS, SPEED_OPS } from './config.js';

/** ひきざんで「答え0」を狙って出す確率 */
export const SPEED_ZERO_RATE = 0.12;
/** 直前と同じ問題になったときの引き直し上限。使い切ったらそのまま出す */
const MAX_REDRAWS = 8;

const SYMBOLS = Object.freeze({ add: '+', sub: '−', mul: '×', div: '÷' });
const BASIC_OPS = Object.freeze(SPEED_OPS.filter((op) => op !== 'mix'));

const ONE = [1, 9];
const TWO = [10, 99];
const THREE = [100, 999];
/** 難易度ごとの [左, 右] の範囲。ひきざんは左が右より必ず大きいか、同じ範囲 */
const PLUS_MINUS = { 1: [ONE, ONE], 2: [TWO, ONE], 3: [TWO, TWO], 4: [THREE, TWO], 5: [THREE, THREE] };
/** 難易度ごとの [何の段(1桁), かける数]。わりざんは [割る数, 商] として使う */
const TIMES = {
  1: [[2, 3, 5], ONE],
  2: [[2, 3, 4, 5, 6], ONE],
  3: [[1, 2, 3, 4, 5, 6, 7, 8, 9], ONE],
  4: [[2, 3, 4, 5], [11, 49]],
  5: [[2, 3, 4, 5, 6, 7, 8, 9], TWO],
};

const randInt = (rng, [min, max]) => min + Math.floor(rng() * (max - min + 1));
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

const BUILDERS = {
  add(rng, level) {
    const [left, right] = PLUS_MINUS[level];
    const a = randInt(rng, left);
    const b = randInt(rng, right);
    return [a, b, a + b];
  },
  sub(rng, level) {
    const [left, right] = PLUS_MINUS[level];
    if (rng() < SPEED_ZERO_RATE) {
      const same = randInt(rng, right);
      return [same, same, 0];
    }
    const x = randInt(rng, left);
    const y = randInt(rng, right);
    const a = Math.max(x, y);
    const b = Math.min(x, y);
    return [a, b, a - b];
  },
  mul(rng, level) {
    const [tables, range] = TIMES[level];
    const table = pick(rng, tables);
    const n = randInt(rng, range);
    // 九九は順番も混ぜる。2桁×1桁は2桁を左に固定
    return n > 9 || rng() < 0.5 ? [n, table, n * table] : [table, n, n * table];
  },
  // 商から逆算するので必ず割り切れ、割る数も商も1以上
  div(rng, level) {
    const [tables, range] = TIMES[level];
    const divisor = pick(rng, tables);
    const quotient = randInt(rng, range);
    return [divisor * quotient, divisor, quotient];
  },
};

/**
 * @param settings { op, level }（正規化済み）
 * @param previous 直前の問題。同じ式の連続を避ける
 * @returns op は実際の演算（ミックスでも4種のどれか）、digits は autoSubmit が待つ桁数
 */
export function generateSpeedQuestion({ op, level }, rng = Math.random, previous = null) {
  if (!SPEED_OPS.includes(op) || !SPEED_LEVELS[level]) {
    throw new RangeError(`スピード計算の設定が不正です: ${op} / ${level}`);
  }
  let actual;
  let left;
  let right;
  let answer;
  let text;
  for (let i = 0; i <= MAX_REDRAWS; i++) {
    actual = op === 'mix' ? pick(rng, BASIC_OPS) : op;
    [left, right, answer] = BUILDERS[actual](rng, level);
    text = `${left} ${SYMBOLS[actual]} ${right}`;
    if (text !== previous?.text) break;
  }
  return Object.freeze({
    op: actual,
    left,
    right,
    answer,
    text,
    expression: `${text} = ${answer}`,
    digits: String(answer).length,
    exactZero: answer === 0,
  });
}
