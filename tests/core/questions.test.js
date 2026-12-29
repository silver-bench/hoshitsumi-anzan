import test from 'node:test';
import assert from 'node:assert/strict';
import { BASES, formatExpression, generateQuestion } from '../../src/core/questions.js';
import { normalizeSettings } from '../../src/core/settings.js';
import { MODES, PRESETS } from '../../src/core/config.js';
import { seeded } from './helpers.js';

const range = (d) => [d === 1 ? 1 : 10 ** (d - 1), 10 ** d - 1];

function check(q, s) {
  const label = `${s.mode} ${s.digits}桁${s.terms}口: ${q.expression}`;
  assert.equal(q.terms.length, s.terms, label);
  assert.equal(q.answer, q.terms.reduce((a, b) => a + b, 0), label);
  assert.ok(q.answer >= 0, label);
  assert.ok(q.terms[0] > 0, label);
  const [lo, hi] = range(s.digits);
  q.terms.forEach((v, i) => {
    assert.ok(Number.isInteger(v), label);
    if (s.mode === 'sub' && i === 0) assert.ok(BASES.includes(v), label);
    else assert.ok(Math.abs(v) >= lo && Math.abs(v) <= hi, label);
  });
  const rest = q.terms.slice(1);
  if (s.mode === 'add') assert.ok(rest.every((v) => v > 0), label);
  if (s.mode === 'sub') assert.ok(rest.every((v) => v < 0), label);
  if (s.mode === 'mix') assert.ok(rest.some((v) => v > 0) && rest.some((v) => v < 0), label);
  if (!(s.mode === 'mix' && s.allowNegative)) {
    let total = 0;
    for (const v of q.terms) assert.ok((total += v) >= 0, label);
  }
  // 式の文字列を別経路で計算し直して照合
  const [left, right] = q.expression.split(' = ');
  const tokens = left.split(' ');
  let value = Number(tokens[0]);
  for (let i = 1; i < tokens.length; i += 2) {
    value += (tokens[i] === '-' ? -1 : 1) * Number(tokens[i + 1]);
  }
  assert.equal(value, q.answer, label);
  assert.equal(Number(right), q.answer, label);
}

test('全プリセット×全モードで不変条件を満たす', () => {
  const rng = seeded(1);
  for (const preset of Object.keys(PRESETS)) {
    for (const mode of MODES) {
      for (const allowNegative of [false, true]) {
        const s = normalizeSettings({ mode, preset, allowNegative });
        for (let i = 0; i < 300; i++) check(generateQuestion(s, rng), s);
      }
    }
  }
});

test('カスタムの全桁数×全口数で不変条件を満たす', () => {
  const rng = seeded(2);
  for (let digits = 1; digits <= 3; digits++) {
    for (let terms = 3; terms <= 15; terms++) {
      for (const mode of MODES) {
        for (const allowNegative of [false, true]) {
          const s = normalizeSettings({ mode, preset: 'custom', digits, terms, seconds: 1, allowNegative });
          for (let i = 0; i < 60; i++) check(generateQuestion(s, rng), s);
        }
      }
    }
  }
});

test('乱数が両端に張り付いても終了し、条件を満たす', () => {
  for (const rng of [() => 0, () => 1 - 2 ** -32]) {
    for (let digits = 1; digits <= 3; digits++) {
      for (let terms = 3; terms <= 15; terms++) {
        for (const mode of MODES) {
          for (const allowNegative of [false, true]) {
            const s = normalizeSettings({ mode, preset: 'custom', digits, terms, seconds: 1, allowNegative });
            check(generateQuestion(s, rng), s);
          }
        }
      }
    }
  }
});

test('ひきざんの「ぴったり0」は全プリセットで適度に出る', () => {
  const rng = seeded(3);
  for (const preset of Object.keys(PRESETS)) {
    let zero = 0;
    for (let i = 0; i < 2000; i++) {
      const q = generateQuestion({ mode: 'sub', preset }, rng);
      assert.equal(q.exactZero, q.answer === 0);
      if (q.exactZero) zero++;
    }
    assert.ok(zero / 2000 > 0.14 && zero / 2000 < 0.35, `${preset}: ${zero / 2000}`);
  }
});

test('マイナス許容のときだけ途中経過が負になりうる', () => {
  const rng = seeded(4);
  const s = { mode: 'mix', preset: 'futsuu', allowNegative: true };
  const dips = Array.from({ length: 500 }, () => generateQuestion(s, rng)).filter((q) => {
    let total = 0;
    return q.terms.some((v) => (total += v) < 0);
  });
  assert.ok(dips.length > 20, `${dips.length}件`);
});

test('数式の文字列', () => {
  assert.equal(formatExpression([10, -2, -3]), '10 - 2 - 3 = 5');
  assert.equal(formatExpression([4, 7, -1]), '4 + 7 - 1 = 10');
});

test('設定の正規化', () => {
  const s = normalizeSettings({ preset: 'custom', digits: 9, terms: 1, seconds: 0.01, setSize: 7 });
  assert.deepEqual([s.digits, s.terms, s.seconds, s.setSize], [3, 3, 0.25, 5]);
  for (const bad of [null, 'x', 3, [], { preset: 'constructor' }, { preset: 'custom', digits: NaN }]) {
    assert.doesNotThrow(() => check(generateQuestion(bad, seeded(5)), normalizeSettings(bad)));
  }
  const master = normalizeSettings({ preset: 'master', digits: 1, terms: 3 });
  assert.deepEqual([master.digits, master.terms, master.seconds], [3, 10, 0.7]);
});
