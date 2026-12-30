// 高度・コンボ・レアブロック・解放の計算。すべて純粋関数。
import { BURST, LAYERS, MILESTONE, RARE_INTERVALS, RARITIES, UNLOCKS } from './config.js';
import { autoEquipItems, calculateGain, rareInterval } from './items.js';
import { stageIndex, unlocksAt, unlocksBetween } from './roadmap.js';

const DIGIT_POINTS = { 1: 0, 2: 3, 3: 6 };

/** 難易度点 0〜10（はじめて0 / ふつう2 / はやい5 / 2桁5 / マスター10） */
export function difficultyPoints({ digits, terms, seconds }) {
  const raw =
    DIGIT_POINTS[digits] + Math.min(4, (terms - 3) * 0.4) + Math.max(0, 1.5 - seconds) * 3;
  return Math.min(10, Math.round(raw));
}

/** コンボ点 0〜10。combo は今回の正解を含む連続正解数。6連続で最大 */
export const comboPoints = (combo) => Math.min(10, Math.max(0, combo - 1) * 2);

/** フラッシュ暗算の基本高度(m)。アイテム加算の前。ボーナスなしは10、ありは15〜30 */
export function altitudeGain(settings, combo) {
  const points = difficultyPoints(settings) + comboPoints(combo);
  return points === 0 ? 10 : 15 + Math.round(((points - 1) * 15) / 19);
}

/** interval 連続ごとにレア確定。難易度点 + コンボ数(最大10) が 10以上でaurora、15以上でgalaxy */
function rarityFor(points, combo, interval) {
  if (combo <= 0 || combo % interval !== 0) return RARITIES[0];
  const score = points + Math.min(10, combo);
  return RARITIES[score >= 15 ? 3 : score >= 10 ? 2 : 1];
}

export const blockRarity = (settings, combo, interval = RARE_INTERVALS.base.normal) =>
  rarityFor(difficultyPoints(settings), combo, interval);

/** 旧レイヤー 0〜4（互換用）。500m以上は最後の宇宙を継続。新しい空は stageIndex */
export const layerIndex = (altitude) =>
  Math.min(LAYERS.length - 1, Math.floor(altitude / MILESTONE));

export const unlockedParts = (altitude) =>
  UNLOCKS.filter((u) => altitude >= u.altitude).map((u) => u.id);

/** 高度だけから決まる項目。layer と unlocked は旧形式（render / ui の互換用） */
export const deriveProgress = (altitude) => ({
  layer: layerIndex(altitude),
  stage: stageIndex(altitude),
  unlocked: Object.freeze(unlockedParts(altitude)),
  unlocks: unlocksAt(altitude),
});

/**
 * 正解1問ぶんのブロックを積む（両モード共通）。元データは変更しない。
 * @param base 基本高度  @param points 難易度点  @param combo 今回の正解を含む連続正解数
 * @param changes 同時に書き換えるスロット項目（モード別のコンボや記録）
 */
export function applyBlock(slot, { mode, base, points, combo, answer, inBurst = false, changes }) {
  const breakdown = calculateGain({
    base,
    items: slot.items,
    combo,
    answer,
    burst: inBurst ? BURST.multiplier : 1,
  });
  const block = Object.freeze({
    rarity: rarityFor(points, combo, rareInterval(slot.items, inBurst)),
    mode,
    gain: breakdown.total,
  });
  const altitude = slot.altitude + block.gain;
  const derived = deriveProgress(altitude);
  // 新しく解放したアイテムが効くのは次の問題から
  const items = autoEquipItems(slot.items, slot.altitude, altitude);

  const milestones = [];
  for (let m = Math.floor(slot.altitude / MILESTONE) + 1; m * MILESTONE <= altitude; m++) {
    milestones.push(m * MILESTONE);
  }
  return {
    slot: Object.freeze({
      ...slot,
      ...changes,
      ...derived,
      tower: Object.freeze([...slot.tower, block]),
      altitude,
      items,
    }),
    block,
    breakdown,
    milestones,
    layerChanged: derived.layer !== slot.layer,
    stageChanged: derived.stage !== slot.stage,
    newParts: derived.unlocked.filter((id) => !slot.unlocked.includes(id)),
    rewards: unlocksBetween(slot.altitude, altitude).map((u) =>
      Object.freeze({
        ...u,
        autoEquipped: u.type === 'item' && slot.items[u.slot] === null && items[u.slot] === u.id,
      }),
    ),
  };
}

/** フラッシュ暗算の正解。answer を渡すと「ぴったり0」の判定に使う */
export function applyCorrect(slot, settings, answer = null) {
  const combo = slot.combo + 1;
  return applyBlock(slot, {
    mode: settings.mode,
    base: altitudeGain(settings, combo),
    points: difficultyPoints(settings),
    combo,
    answer,
    changes: { combo },
  });
}

/** 不正解。タワーと高度はそのまま、コンボだけ0に戻す */
export const applyIncorrect = (slot) => Object.freeze({ ...slot, combo: 0 });
