// 高度・コンボ・レアブロック・解放の計算。すべて純粋関数。
import { CHARACTERS, LAYERS, MILESTONE, RARITIES, UNLOCKS } from './config.js';

const DIGIT_POINTS = { 1: 0, 2: 3, 3: 6 };

/** 難易度点 0〜10（はじめて0 / ふつう2 / はやい5 / 2桁5 / マスター10） */
export function difficultyPoints({ digits, terms, seconds }) {
  const raw =
    DIGIT_POINTS[digits] + Math.min(4, (terms - 3) * 0.4) + Math.max(0, 1.5 - seconds) * 3;
  return Math.min(10, Math.round(raw));
}

/** コンボ点 0〜10。combo は今回の正解を含む連続正解数。6連続で最大 */
export const comboPoints = (combo) => Math.min(10, Math.max(0, combo - 1) * 2);

/** 1問正解で伸びる高度(m)。ボーナスなしは10、ありは15〜30 */
export function altitudeGain(settings, combo) {
  const points = difficultyPoints(settings) + comboPoints(combo);
  return points === 0 ? 10 : 15 + Math.round(((points - 1) * 15) / 19);
}

/** 5連続ごとにレア確定。難易度点 + コンボ数(最大10) が 10以上でaurora、15以上でgalaxy */
export function blockRarity(settings, combo) {
  if (combo <= 0 || combo % 5 !== 0) return RARITIES[0];
  const score = difficultyPoints(settings) + Math.min(10, combo);
  return RARITIES[score >= 15 ? 3 : score >= 10 ? 2 : 1];
}

/** 0〜4。500m以上は最後の宇宙を継続 */
export const layerIndex = (altitude) =>
  Math.min(LAYERS.length - 1, Math.floor(altitude / MILESTONE));

export const unlockedParts = (altitude) =>
  UNLOCKS.filter((u) => altitude >= u.altitude).map((u) => u.id);

/** 着せ替えをキャラ×パーツの真偽値にそろえ、未解放のものは外す */
export function normalizeEquipped(input, unlocked) {
  const result = {};
  for (const character of CHARACTERS) {
    result[character] = Object.freeze(
      Object.fromEntries(
        UNLOCKS.map(({ id }) => [id, unlocked.includes(id) && input?.[character]?.[id] === true]),
      ),
    );
  }
  return Object.freeze(result);
}

/** 正解を反映した新しいスロットデータと、発生した出来事を返す（元データは変更しない） */
export function applyCorrect(slot, settings) {
  const combo = slot.combo + 1;
  const block = Object.freeze({
    rarity: blockRarity(settings, combo),
    mode: settings.mode,
    gain: altitudeGain(settings, combo),
  });
  const altitude = slot.altitude + block.gain;
  const layer = layerIndex(altitude);
  const unlocked = Object.freeze(unlockedParts(altitude));

  const milestones = [];
  for (let m = Math.floor(slot.altitude / MILESTONE) + 1; m * MILESTONE <= altitude; m++) {
    milestones.push(m * MILESTONE);
  }
  return {
    slot: Object.freeze({
      ...slot,
      tower: Object.freeze([...slot.tower, block]),
      altitude,
      combo,
      layer,
      unlocked,
    }),
    block,
    milestones,
    layerChanged: layer !== slot.layer,
    newParts: unlocked.filter((id) => !slot.unlocked.includes(id)),
  };
}

/** 不正解。タワーと高度はそのまま、コンボだけ0に戻す */
export const applyIncorrect = (slot) => Object.freeze({ ...slot, combo: 0 });
