// あそびかた3択と、スピード計算・とけいよみの設定項目。開始画面とメニューの両方で使う。
import { CLOCK_LEVELS, SPEED_LEVELS, SPEED_OP_LABELS, SPEED_OPS } from '../core/index.js';
import { choices, h } from './dom.js';

const KEY = 'hoshitsumi:play';
export const KINDS = [
  { id: 'flash', icon: '⚡', label: 'フラッシュ暗算', note: 'きえる かずを おぼえて たす' },
  { id: 'speed', icon: '🌸', label: 'スピード計算', note: '60びょう 花咲バースト' },
  { id: 'clock', icon: '🕒', label: 'とけいよみ', note: 'じかん せいげん なし' },
];
const OP_NAMES = { add: 'たし', sub: 'ひき', mul: 'かけ', div: 'わり', mix: 'ミックス' };

/** 前回えらんだあそびかた（セーブデータではなく、この端末の好み） */
export function readKind() {
  try {
    const saved = localStorage.getItem(KEY);
    return KINDS.some((k) => k.id === saved) ? saved : 'flash';
  } catch {
    return 'flash';
  }
}
export function saveKind(kind) {
  try {
    localStorage.setItem(KEY, kind);
  } catch {
    // 保存できない環境ではこのタブの中だけで有効
  }
}

export const kindSwitch = (current, pick) =>
  h('div', { class: 'kinds', role: 'group', 'aria-label': 'あそびかた' }, KINDS.map((k) =>
    h('button', { type: 'button', class: k.id, 'aria-pressed': String(k.id === current), onclick: () => pick(k.id) },
      h('strong', {}, h('span', { 'aria-hidden': 'true' }, k.icon), k.label), h('small', {}, k.note))));

export const speedTitle = ({ op, level }) => `${SPEED_OP_LABELS[op]} ・ ${SPEED_LEVELS[level].label}`;

export const opChoices = (speed, change) =>
  choices('けいさん', SPEED_OPS.map((op) => [op, OP_NAMES[op]]), speed.op, (op) => change({ op }), 'ops');

export const levelChoices = (speed, change) =>
  choices('むずかしさ', Object.entries(SPEED_LEVELS).map(([n, l]) => [Number(n), [h('b', {}, n), h('small', {}, l.label)]]),
    speed.level, (level) => change({ level }), 'speed-levels');

export const clockChoices = (current, change) =>
  choices('むずかしさ', Object.entries(CLOCK_LEVELS).map(([n, l]) => [Number(n), [h('b', {}, n), h('small', {}, l.label)]]),
    current, change, 'speed-levels clock-levels');

export const autoSwitch = (speed, change) =>
  h('button', {
    type: 'button', class: 'auto', role: 'switch', 'aria-checked': String(speed.autoSubmit), 'aria-label': 'オート判定',
    onclick: () => change({ autoSubmit: !speed.autoSubmit }),
  }, h('span', {}, 'オート判定'), h('b', {}, speed.autoSubmit ? 'ON' : 'OFF'));
