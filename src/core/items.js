// 特殊アイテム（プラス枠・ブースト枠）と獲得高度の計算。すべて純粋関数。
import { RARE_INTERVALS } from './config.js';
import { ITEM_SLOTS, ITEMS, unlocksBetween } from './roadmap.js';

export const NO_ITEMS = Object.freeze({ plus: null, boost: null });

const findItem = (slot, id) => ITEMS.find((i) => i.slot === slot && i.id === id) ?? null;

/** 未解放・不明・枠違いは空にする */
export function normalizeItems(input, unlockedItems) {
  return Object.freeze(
    Object.fromEntries(
      ITEM_SLOTS.map((slot) => {
        const id = input?.[slot];
        return [slot, findItem(slot, id) && unlockedItems.includes(id) ? id : null];
      }),
    ),
  );
}

/** from→to で初めて解放されるアイテムを、空いている枠にだけ装備する */
export function autoEquipItems(items, from, to) {
  const result = { ...items };
  for (const u of unlocksBetween(from, to)) {
    if (u.type === 'item') result[u.slot] ??= u.id;
  }
  return Object.freeze(result);
}

/** combo は今回の正解を含む連続正解数、answer は問題の答え */
function plusBonus(item, { combo, answer }) {
  if (!item) return 0;
  if (item.zeroBonus && answer === 0) return item.zeroBonus;
  if (item.comboFrom && combo >= item.comboFrom) return item.comboBonus;
  return item.bonus;
}

const tenths = (v) => Math.round(v * 10);

/**
 * 獲得高度 = Math.round((基本高度 + プラス枠) × ブースト枠 × バースト倍率)
 * activeItems は今回実際に効いたアイテムだけ。
 */
export function calculateGain({ base, items = NO_ITEMS, combo, answer = null, burst = 1 }) {
  const plus = findItem('plus', items.plus);
  const booster = findItem('boost', items.boost);
  const itemBonus = plusBonus(plus, { combo, answer });
  const boost = booster?.multiplier ?? 1;
  const active = [itemBonus > 0 && plus, booster].filter(Boolean);
  return Object.freeze({
    base,
    itemBonus,
    boost,
    burst,
    // 倍率は0.1刻み。整数どうしで掛け、1.3 × 1.5 などの誤差で四捨五入がずれるのを防ぐ
    total: Math.round(((base + itemBonus) * tenths(boost) * tenths(burst)) / 100),
    activeItems: Object.freeze(
      active.map(({ id, label, slot }) => Object.freeze({ id, label, slot })),
    ),
  });
}

/** レアブロックが確定する連続正解の間隔 */
export function rareInterval(items = NO_ITEMS, inBurst = false) {
  const { normal, radar } = RARE_INTERVALS[inBurst ? 'burst' : 'base'];
  return findItem('boost', items.boost)?.shortensRare ? radar : normal;
}
