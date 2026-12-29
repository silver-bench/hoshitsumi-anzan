// 出題エンジン。条件に合うまで引き直す方式は使わず、必ず有限回で組み立てる。
import { normalizeSettings } from './settings.js';

/** ひきざんで「ぴったり0」を狙って出す確率 */
export const EXACT_ZERO_RATE = 0.2;

/** 切りのよいベース数。最大は 3桁15口（引く数の合計 13,986 以下）を覆う 20,000 */
export const BASES = Object.freeze([10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]);

const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

function shuffle(rng, list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randInt(rng, 0, i);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const digitRange = (digits) => [digits === 1 ? 1 : 10 ** (digits - 1), 10 ** digits - 1];

const drawMany = (rng, count, [lo, hi]) =>
  Array.from({ length: count }, () => randInt(rng, lo, hi));

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** 合計がちょうど total になる count 個の数。count*lo <= total <= count*hi が前提 */
function splitExactly(rng, total, count, [lo, hi]) {
  const parts = [];
  let rest = total;
  for (let left = count; left > 1; left--) {
    // 残りの平均を中心に対称な幅で引くと、残りも必ず lo〜hi で分けられる
    const mean = rest / left;
    const span = Math.min(mean - lo, hi - mean);
    const value = randInt(rng, Math.ceil(mean - span), Math.floor(mean + span));
    parts.push(value);
    rest -= value;
  }
  parts.push(rest);
  return shuffle(rng, parts);
}

function subtraction(rng, { digits, terms }) {
  const range = digitRange(digits);
  const count = terms - 1;
  let base;
  let parts;
  if (rng() < EXACT_ZERO_RATE) {
    // 平均が範囲の20〜80%に来るベース数。上下比が2.5を超えるため必ず1つ以上ある
    const [lo, hi] = range;
    const at = (ratio) => count * (lo + (hi - lo) * ratio);
    const candidates = BASES.filter((b) => b >= at(0.2) && b <= at(0.8));
    base = candidates[randInt(rng, 0, candidates.length - 1)];
    parts = splitExactly(rng, base, count, range);
  } else {
    parts = drawMany(rng, count, range);
    const total = sum(parts);
    base = BASES.find((b) => b >= total);
  }
  return [base, ...parts.map((v) => -v)];
}

/** 2口目以降に + と − が必ず1つ以上入る符号列（1口目は +、− は全体の半分以下） */
function mixedSigns(rng, terms) {
  const minus = randInt(rng, 1, Math.floor(terms / 2));
  const rest = Array.from({ length: terms - 1 }, (_, i) => (i < minus ? -1 : 1));
  return [1, ...shuffle(rng, rest)];
}

function mixNonNegative(rng, { digits, terms }) {
  const [lo, hi] = digitRange(digits);
  let total = 0;
  return mixedSigns(rng, terms).map((sign) => {
    // 引ける数が残っていなければ足す（その時点で − は既に1回以上出ている）
    const value =
      sign < 0 && total >= lo ? -randInt(rng, lo, Math.min(hi, total)) : randInt(rng, lo, hi);
    total += value;
    return value;
  });
}

/** 途中経過はマイナス可。テンキーに − がないため、答えは0以上にそろえる */
function mixAllowNegative(rng, { digits, terms }) {
  const signs = mixedSigns(rng, terms);
  const values = drawMany(rng, terms, digitRange(digits));
  const signed = signs.map((s, i) => s * values[i]);
  if (sum(signed) >= 0) return signed;
  // + の個数 >= − の個数なので、大きい数を + に回せば必ず0以上になる
  values.sort((a, b) => b - a);
  const plusCount = signs.filter((s) => s > 0).length;
  const plus = shuffle(rng, values.slice(0, plusCount));
  const minus = shuffle(rng, values.slice(plusCount));
  return signs.map((s) => (s > 0 ? plus.pop() : -minus.pop()));
}

/** 例: [10, -2, -3] → "10 - 2 - 3 = 5" */
export function formatExpression(terms) {
  const body = terms
    .map((v, i) => (i === 0 ? String(v) : `${v < 0 ? '-' : '+'} ${Math.abs(v)}`))
    .join(' ');
  return `${body} = ${sum(terms)}`;
}

/**
 * terms は符号付き。ひきざんの terms[0] はベース数（口数に含む）。
 * @param {() => number} rng 0以上1未満を返す乱数
 */
export function generateQuestion(settings, rng = Math.random) {
  const s = normalizeSettings(settings);
  let terms;
  if (s.mode === 'sub') terms = subtraction(rng, s);
  else if (s.mode === 'mix') terms = s.allowNegative ? mixAllowNegative(rng, s) : mixNonNegative(rng, s);
  else terms = drawMany(rng, s.terms, digitRange(s.digits));
  const answer = sum(terms);
  return Object.freeze({
    mode: s.mode,
    terms: Object.freeze(terms),
    answer,
    expression: formatExpression(terms),
    exactZero: s.mode === 'sub' && answer === 0,
  });
}
