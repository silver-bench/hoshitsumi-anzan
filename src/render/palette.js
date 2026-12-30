// 空16段階の見た目。src/core/roadmap.js の STAGES と同じ id で引く。
import { Color } from 'three';
import { STAGES } from '../core/index.js';

const COLOR_KEYS = ['top', 'mid', 'low', 'cloudLit', 'cloudShade', 'light', 'ground'];
/** 量 0〜1（crystals だけは2まで。1を超えると粒が増える）。clouds = もこもこ雲、crystals = 漂うクリスタル、fall = その落下、orbs = キャンディ玉。残りは sky.js の模様 */
export const PATTERNS = ['sun', 'aurora', 'galaxy', 'meteor', 'nebula', 'spiral', 'warp', 'moon', 'hole', 'corridor', 'prism', 'sphere'];
const AMOUNTS = ['clouds', 'crystals', 'fall', 'orbs', ...PATTERNS];

/** colors = 空の [上, 中, 下]、雲の [明, 影]、キャラを照らす [空, 地面] の色 */
const stage = (sky, cloud, light, amounts) => {
  const s = {};
  [...sky, ...cloud, ...light].forEach((c, i) => { s[COLOR_KEYS[i]] = new Color(c); });
  for (const k of AMOUNTS) s[k] = amounts[k] ?? 0;
  return s;
};

const LOOKS = {
  sunrise: stage(['#bfe0f5', '#fff1d2', '#ffd0b0'], ['#fffaf0', '#ffcfb8'], ['#fff3df', '#ffd9c2'], { clouds: 0.6, sun: 1 }),
  bluesky: stage(['#6dbcf3', '#aee0fb', '#eefaff'], ['#ffffff', '#b9d9f5'], ['#ffffff', '#cfe6ff'], { clouds: 1, sun: 0.35 }),
  sunset: stage(['#b79be6', '#ffb7b2', '#ffe0a3'], ['#ffe9d6', '#ee9fb8'], ['#ffe6cf', '#f7b9c4'], { clouds: 0.75, crystals: 0.15, sun: 0.9 }),
  aurora: stage(['#6c86d8', '#9fb7f0', '#e2d0fa'], ['#eef0ff', '#a9a6e4'], ['#eef2ff', '#c3c0f0'], { clouds: 0.35, crystals: 0.55, aurora: 1, galaxy: 0.12 }),
  starSea: stage(['#2c2c6e', '#5a4ba6', '#c493d6'], ['#d9c9ff', '#8570c9'], ['#f1ebff', '#a48fe0'], { clouds: 0.2, crystals: 1, aurora: 0.22, galaxy: 1 }),
  meteorBelt: stage(['#22306f', '#4767ba', '#b3d2f2'], ['#dfeaff', '#7f9fdc'], ['#eef4ff', '#9fb8ea'], { clouds: 0.2, crystals: 0.3, galaxy: 0.6, meteor: 1 }),
  saturnRing: stage(['#3b2b70', '#a3659f', '#ffcb9b'], ['#ffe6d2', '#c98bb0'], ['#fff0e2', '#e0a5b4'], { clouds: 0.2, crystals: 0.3, galaxy: 0.55 }),
  candyNebula: stage(['#f293c6', '#ffc0dc', '#fff0cb'], ['#fff6fb', '#f7a9cf'], ['#fff4f8', '#ffc9dd'], { clouds: 0.4, orbs: 1, nebula: 1 }),
  crystalGalaxy: stage(['#1f3b7a', '#3f8cc4', '#b7f0ee'], ['#e6fffd', '#7cc4dc'], ['#efffff', '#94d4e0'], { crystals: 1.35, galaxy: 0.7, spiral: 1 }),
  rainbowWarp: stage(['#574cce', '#8d7df2', '#ffc8ee'], ['#fff2fd', '#b79bf0'], ['#f8f2ff', '#cdb4f5'], { clouds: 0.1, crystals: 0.25, warp: 1 }),
  moonTemple: stage(['#1f2b5e', '#5768aa', '#ebe4ca'], ['#fff9e4', '#9aa3cf'], ['#fffbec', '#b3b8dc'], { clouds: 0.15, galaxy: 0.6, moon: 1 }),
  gemRain: stage(['#4bb0c8', '#a6e6dc', '#ffe4f1'], ['#ffffff', '#a2dcd8'], ['#f6ffff', '#c4ebe6'], { clouds: 0.15, crystals: 2, fall: 1, aurora: 0.2 }),
  dreamBlackHole: stage(['#2a1752', '#6b3b9e', '#f49cc2'], ['#ffe1f3', '#a873c8'], ['#fff0fa', '#c690d8'], { crystals: 0.4, galaxy: 0.7, hole: 1 }),
  timeCorridor: stage(['#1e5068', '#50a9a9', '#f7e4aa'], ['#fffbe6', '#8cc6bd'], ['#fffcee', '#abd8cc'], { crystals: 0.6, galaxy: 0.25, corridor: 1 }),
  prismEdge: stage(['#a9b9ff', '#eadfff', '#fffafc'], ['#ffffff', '#cfc9f7'], ['#ffffff', '#ddd8fa'], { clouds: 0.3, crystals: 0.7, prism: 1 }),
  hoshitsumiSphere: stage(['#1c2164', '#7c50c4', '#ffd38a'], ['#fff3d2', '#c78fd2'], ['#fff6e2', '#dba6d6'], { clouds: 0.1, crystals: 1.15, galaxy: 0.8, sphere: 1 }),
};
export const STAGE_IDS = STAGES.map((s) => s.id);

/** 現在の見た目。setStage で目標を変え、update で滑らかに近づける */
export function createLook() {
  const now = { stage: 0 };
  let target = LOOKS[STAGE_IDS[0]];
  const snap = () => {
    for (const k of COLOR_KEYS) now[k] = (now[k] ?? new Color()).copy(target[k]);
    for (const k of AMOUNTS) now[k] = target[k];
  };
  snap();
  return {
    now,
    setStage(index, immediate) {
      now.stage = index;
      target = LOOKS[STAGE_IDS[index]] ?? LOOKS.sunrise;
      if (immediate) snap();
    },
    update(dt) {
      const k = 1 - Math.exp(-dt * 1.1); // 約3秒で移り変わる
      for (const key of COLOR_KEYS) now[key].lerp(target[key], k);
      for (const key of AMOUNTS) now[key] += (target[key] - now[key]) * k;
    },
  };
}

/** 通常ブロックの色。積むごとに順番に使う */
export const BLOCK_TINTS = ['#ff8fbd', '#ffc65c', '#7be3b4', '#5fc6fb', '#a994ff'].map((c) => new Color(c));
