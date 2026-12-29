// 高度レイヤー5段階の配色。src/core/config.js の LAYERS と同じ順番。
import { Color } from 'three';

const layer = (o) => ({
  top: new Color(o.top),
  mid: new Color(o.mid),
  low: new Color(o.low),
  cloudLit: new Color(o.cloudLit),
  cloudShade: new Color(o.cloudShade),
  light: new Color(o.light),
  ground: new Color(o.ground),
  clouds: o.clouds, // もこもこ雲の量 0〜1
  crystals: o.crystals, // 漂うクリスタルの量 0〜1
  sun: o.sun,
  aurora: o.aurora,
  galaxy: o.galaxy,
});

export const LAYER_LOOKS = [
  layer({ top: '#bfe0f5', mid: '#fff1d2', low: '#ffd0b0', cloudLit: '#fffaf0', cloudShade: '#ffcfb8', light: '#fff3df', ground: '#ffd9c2', clouds: 0.6, crystals: 0, sun: 1, aurora: 0, galaxy: 0 }),
  layer({ top: '#6dbcf3', mid: '#aee0fb', low: '#eefaff', cloudLit: '#ffffff', cloudShade: '#b9d9f5', light: '#ffffff', ground: '#cfe6ff', clouds: 1, crystals: 0, sun: 0.35, aurora: 0, galaxy: 0 }),
  layer({ top: '#b79be6', mid: '#ffb7b2', low: '#ffe0a3', cloudLit: '#ffe9d6', cloudShade: '#ee9fb8', light: '#ffe6cf', ground: '#f7b9c4', clouds: 0.75, crystals: 0.15, sun: 0.9, aurora: 0, galaxy: 0 }),
  layer({ top: '#6c86d8', mid: '#9fb7f0', low: '#e2d0fa', cloudLit: '#eef0ff', cloudShade: '#a9a6e4', light: '#eef2ff', ground: '#c3c0f0', clouds: 0.35, crystals: 0.55, sun: 0, aurora: 1, galaxy: 0.12 }),
  layer({ top: '#2c2c6e', mid: '#5a4ba6', low: '#c493d6', cloudLit: '#d9c9ff', cloudShade: '#8570c9', light: '#f1ebff', ground: '#a48fe0', clouds: 0.2, crystals: 1, sun: 0, aurora: 0.22, galaxy: 1 }),
];

const COLOR_KEYS = ['top', 'mid', 'low', 'cloudLit', 'cloudShade', 'light', 'ground'];
const NUMBER_KEYS = ['clouds', 'crystals', 'sun', 'aurora', 'galaxy'];

/** 現在の見た目。setLayer で目標を変え、update で滑らかに近づける */
export function createLook() {
  const now = {};
  let target = LAYER_LOOKS[0];
  const snap = () => {
    for (const k of COLOR_KEYS) now[k] = (now[k] ?? new Color()).copy(target[k]);
    for (const k of NUMBER_KEYS) now[k] = target[k];
  };
  snap();
  return {
    now,
    setLayer(index, immediate) {
      target = LAYER_LOOKS[index] ?? LAYER_LOOKS[0];
      if (immediate) snap();
    },
    update(dt) {
      const k = 1 - Math.exp(-dt * 1.1); // 約3秒で移り変わる
      for (const key of COLOR_KEYS) now[key].lerp(target[key], k);
      for (const key of NUMBER_KEYS) now[key] += (target[key] - now[key]) * k;
    },
  };
}

/** 通常ブロックの色。積むごとに順番に使う */
export const BLOCK_TINTS = ['#ff8fbd', '#ffc65c', '#7be3b4', '#5fc6fb', '#a994ff'].map((c) => new Color(c));
