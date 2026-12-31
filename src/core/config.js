// ゲーム全体の定数。仕様の根拠は CONTEXT.md。

export const MODES = Object.freeze(['add', 'sub', 'mix']);
export const MODE_LABELS = Object.freeze({
  add: 'たしざん',
  sub: 'ひきざん',
  mix: 'たしひきミックス',
});

const preset = (label, digits, terms, seconds) =>
  Object.freeze({ label, digits, terms, seconds });

/** seconds は1口の合計（表示72% + 消灯28%） */
export const PRESETS = Object.freeze({
  hajimete: preset('はじめて', 1, 3, 1.5),
  futsuu: preset('ふつう', 1, 5, 1.0),
  hayai: preset('はやい', 1, 8, 0.5),
  futaketa: preset('2桁', 2, 5, 1.2),
  master: preset('マスター', 3, 10, 0.7),
});

export const LIMITS = Object.freeze({
  digits: Object.freeze([1, 3]),
  terms: Object.freeze([3, 15]),
  seconds: Object.freeze([0.25, 2]),
});

export const ENDLESS = 'endless';
export const SET_SIZES = Object.freeze([3, 5, 10, ENDLESS]);

export const SHOW_RATIO = 0.72;
export const MAX_DELTA = 0.05;

export const CHARACTERS = Object.freeze(['hoshinoko', 'tsumirobo', 'tobodori']);
export const CHAR_DISPLAYS = Object.freeze(['all', ...CHARACTERS]);

export const MILESTONE = 100;
/** 旧5レイヤー（render / ui の互換用）。全16段階は roadmap.js の STAGES */
export const LAYERS = Object.freeze(['sunrise', 'bluesky', 'sunset', 'aurora', 'galaxy']);

/** 旧3パーツ（render / ui の互換用）。新しい解放物は roadmap.js に足す */
export const UNLOCKS = Object.freeze([
  Object.freeze({ id: 'color', label: '色変え', altitude: 100 }),
  Object.freeze({ id: 'hat', label: '帽子', altitude: 200 }),
  Object.freeze({ id: 'ring', label: 'リング', altitude: 300 }),
]);

/** 並び順はセーブデータの番号に対応する。並べ替え禁止、追加は末尾へ */
export const RARITIES = Object.freeze(['glass', 'crystal', 'aurora', 'galaxy']);

export const SLOT_COUNT = 3;

/** ブロックの出題種別。並び順はセーブデータの番号に対応する。並べ替え禁止、追加は末尾へ（6種まで） */
export const BLOCK_MODES = Object.freeze(['add', 'sub', 'mix', 'mul', 'div', 'clock']);

/** レア確定の間隔（連続正解数）。radar はレア鉱石レーダー装備時 */
export const RARE_INTERVALS = Object.freeze({
  base: Object.freeze({ normal: 5, radar: 3 }),
  burst: Object.freeze({ normal: 3, radar: 2 }),
});

/** スピード計算の演算。mix は1問ごとに4種から選ぶ */
export const SPEED_OPS = Object.freeze(['add', 'sub', 'mul', 'div', 'mix']);
export const SPEED_OP_LABELS = Object.freeze({
  add: 'たしざん',
  sub: 'ひきざん',
  mul: 'かけざん',
  div: 'わりざん',
  mix: 'ぜんぶミックス',
});

const speedLevel = (label, points, bonus, fast) => Object.freeze({ label, points, bonus, fast });
/**
 * 難易度 1〜5。points = レア度の難易度点、bonus = 基本高度への加算、
 * fast = 「はやい」とみなす回答秒数（2倍以内なら「ふつう」）
 */
export const SPEED_LEVELS = Object.freeze({
  1: speedLevel('かんたん', 0, 0, 1.5),
  2: speedLevel('ふつう', 2, 1, 2),
  3: speedLevel('むずかしい', 5, 1, 2.5),
  4: speedLevel('たつじん', 7, 2, 3.5),
  5: speedLevel('マスター', 10, 3, 5),
});

/** 秒数はスピード計算の60秒タイマーと、花咲バーストの持続時間 */
export const SPEED_TIME = 60;
/** 不正解のとき、正解を見せて入力を止める秒数。次の問題の「はやさ」には数えない */
export const SPEED_MISS_PAUSE = 0.6;
export const BURST = Object.freeze({
  gauge: 5,
  duration: 10,
  extend: 0.5,
  maxExtend: 5,
  multiplier: 1.5,
});
