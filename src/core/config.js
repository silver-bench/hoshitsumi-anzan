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
export const LAYERS = Object.freeze(['sunrise', 'bluesky', 'sunset', 'aurora', 'galaxy']);

/** 解放順。増やすときは末尾に足す */
export const UNLOCKS = Object.freeze([
  Object.freeze({ id: 'color', label: '色変え', altitude: 100 }),
  Object.freeze({ id: 'hat', label: '帽子', altitude: 200 }),
  Object.freeze({ id: 'ring', label: 'リング', altitude: 300 }),
]);

/** 並び順はセーブデータの番号に対応する。並べ替え禁止、追加は末尾へ */
export const RARITIES = Object.freeze(['glass', 'crystal', 'aurora', 'galaxy']);

export const SLOT_COUNT = 3;
