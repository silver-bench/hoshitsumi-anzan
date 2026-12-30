// 着せ替え4枠とアクション設定。旧3パーツ（色変え・帽子・リング）の互換変換もここ。
import { CHARACTERS } from './config.js';
import { ACTIONS, PART_DEFAULTS, PART_SLOTS, PARTS } from './roadmap.js';

export const ACTION_RANDOM = 'random';

/** 旧3パーツ → 新しい枠とパーツ */
const LEGACY_PARTS = Object.freeze({
  color: Object.freeze({ slot: 'color', id: 'pastel' }),
  hat: Object.freeze({ slot: 'hat', id: 'silkHat' }),
  ring: Object.freeze({ slot: 'back', id: 'crystalRing' }),
});

/** その枠に着けられるか。「基本」「なし」は常に可 */
export const canWear = (slot, id, unlockedParts) =>
  PART_SLOTS.includes(slot) &&
  (id === PART_DEFAULTS[slot] ||
    (unlockedParts.includes(id) && PARTS.some((p) => p.slot === slot && p.id === id)));

/** キャラ × 4枠にそろえ、未解放・不明なものは「基本」「なし」に戻す */
export function normalizeOutfit(input, unlockedParts) {
  return Object.freeze(
    Object.fromEntries(
      CHARACTERS.map((c) => [
        c,
        Object.freeze(
          Object.fromEntries(
            PART_SLOTS.map((slot) => {
              const id = input?.[c]?.[slot];
              return [slot, canWear(slot, id, unlockedParts) ? id : PART_DEFAULTS[slot]];
            }),
          ),
        ),
      ]),
    ),
  );
}

/** 旧形式の1パーツのON/OFFを反映する。OFFは、その旧パーツを着けているときだけ外す */
export function applyLegacyPart(wear, part, on) {
  const { slot, id } = LEGACY_PARTS[part];
  if (on) return { ...wear, [slot]: id };
  return wear[slot] === id ? { ...wear, [slot]: PART_DEFAULTS[slot] } : wear;
}

/** 旧セーブの真偽値 → 4枠 */
export const outfitFromLegacy = (equipped) =>
  Object.fromEntries(
    CHARACTERS.map((c) => [
      c,
      Object.keys(LEGACY_PARTS).reduce(
        (wear, part) => applyLegacyPart(wear, part, equipped?.[c]?.[part] === true),
        PART_DEFAULTS,
      ),
    ]),
  );

/** 4枠 → 旧形式の真偽値（Phase 3B/3C まで render / ui が読む） */
export const legacyEquipped = (outfit) =>
  Object.freeze(
    Object.fromEntries(
      CHARACTERS.map((c) => [
        c,
        Object.freeze(
          Object.fromEntries(
            Object.entries(LEGACY_PARTS).map(([part, { slot, id }]) => [part, outfit[c][slot] === id]),
          ),
        ),
      ]),
    ),
  );

export const normalizeAction = (input, unlockedActions) =>
  unlockedActions.includes(input) ? input : ACTION_RANDOM;

/** 今回演じるアクション。おまかせは解放済みから抽選。1つも解放していなければ null */
export function pickAction({ action, unlocks }, rng = Math.random) {
  const pool = action === ACTION_RANDOM ? unlocks.actions : [action];
  const id = pool[Math.floor(rng() * pool.length)];
  return ACTIONS.find((a) => a.id === id) ?? null;
}
