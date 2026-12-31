// 3スロットのセーブ。ストレージが壊れていても使えなくても例外を外へ出さない。
import { normalizeClockData } from './clock.js';
import { BLOCK_MODES, CHAR_DISPLAYS, RARITIES, SLOT_COUNT } from './config.js';
import { autoEquipItems, NO_ITEMS, normalizeItems } from './items.js';
import { legacyEquipped, normalizeAction, normalizeOutfit, outfitFromLegacy } from './outfit.js';
import { deriveProgress } from './progress.js';
import { normalizeSettings } from './settings.js';
import { normalizeSpeedData } from './speed.js';

/** 1 = Phase 2（旧3パーツ）、2 = Phase 3A（アイテム・着せ替え4枠・スピード計算） */
export const SAVE_VERSION = 2;
const ACTIVE_KEY = 'hoshitsumi:active';
const PROBE_KEY = 'hoshitsumi:probe';
export const slotKey = (n) => `hoshitsumi:slot:${n}`;
export const backupKey = (n) => `hoshitsumi:slot:${n}:backup`;
/** 版1から移行する前の原本 */
export const legacyKey = (n) => `hoshitsumi:slot:${n}:v1`;

const isSlot = (n) => Number.isInteger(n) && n >= 1 && n <= SLOT_COUNT;
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;

// 版2のブロックは1個3文字: 種別×6+レア度（36進1桁）と高度（36進2桁）。1万個で約30KB
const KINDS = 6;
/** 1ブロックの高度の上限。計算上の最大は とけいよみ Lv.5 の 113m */
const MAX_GAIN = 200;

const encodeTower = (tower) =>
  tower
    .map(({ rarity, mode, gain }) => {
      const kind = BLOCK_MODES.indexOf(mode) * KINDS + RARITIES.indexOf(rarity);
      return kind.toString(36) + gain.toString(36).padStart(2, '0');
    })
    .join('');

function decodeBlock(code) {
  if (!/^[0-9a-z]{3}$/.test(code)) return null;
  const kind = parseInt(code[0], 36);
  const rarity = RARITIES[kind % KINDS];
  const mode = BLOCK_MODES[Math.floor(kind / KINDS)];
  const gain = parseInt(code.slice(1), 36);
  return rarity && mode && gain >= 1 && gain <= MAX_GAIN ? { rarity, mode, gain } : null;
}

// 版1: レア度・モード（たし/ひき/ミックス）・高度の36進1桁
const encodeTowerV1 = (tower) =>
  tower
    .map((b) => `${RARITIES.indexOf(b.rarity)}${BLOCK_MODES.indexOf(b.mode)}${b.gain.toString(36)}`)
    .join('');

function decodeBlockV1(code) {
  if (!/^[0-3][0-2][a-u]$/.test(code)) return null; // a〜u = 10〜30m
  return { rarity: RARITIES[code[0]], mode: BLOCK_MODES[code[1]], gain: parseInt(code[2], 36) };
}

/** 読めないブロックは飛ばす */
function decodeTower(text, decode) {
  const tower = [];
  if (typeof text !== 'string') return tower;
  for (let i = 0; i + 3 <= text.length; i += 3) {
    const block = decode(text.slice(i, i + 3));
    if (block) tower.push(Object.freeze(block));
  }
  return tower;
}

const asObject = (raw) => (raw !== null && typeof raw === 'object' ? raw : {});

/** 任意の値から、読める項目だけを拾って正しいスロットデータを作る */
function normalizeSlot(raw) {
  const src = asObject(raw);
  const isV1 = src.version === 1;
  const tower = decodeTower(src.tower, isV1 ? decodeBlockV1 : decodeBlock);
  const total = tower.reduce((sum, b) => sum + b.gain, 0);
  // タワーの合計が基準。ブロックが欠けて合計が減っていても、到達した高度は守る
  const altitude = isCount(src.altitude) ? Math.max(src.altitude, total) : total;
  const derived = deriveProgress(altitude);
  const { parts, items, actions } = derived.unlocks;
  const outfit = normalizeOutfit(isV1 ? outfitFromLegacy(src.equipped) : src.outfit, parts);
  return Object.freeze({
    altitude,
    ...derived,
    /** フラッシュ暗算のコンボ。スピード計算のコンボは保存しない */
    combo: isCount(src.combo) ? Math.min(src.combo, tower.length) : 0,
    tower: Object.freeze(tower),
    outfit,
    equipped: legacyEquipped(outfit),
    // 旧セーブは「その高度まで遊んできた」ものとして、空の枠に自動装備する
    items: isV1 ? autoEquipItems(NO_ITEMS, 0, altitude) : normalizeItems(src.items, items),
    action: normalizeAction(src.action, actions),
    charDisplay: CHAR_DISPLAYS.includes(src.charDisplay) ? src.charDisplay : 'all',
    settings: normalizeSettings(src.settings),
    speed: normalizeSpeedData(src.speed),
    clock: normalizeClockData(src.clock),
  });
}

export const createSlotData = () => normalizeSlot(null);

/** 高度から計算できる項目は書かない（解放表を増やしても、既存セーブが別物扱いにならない） */
const serialize = (d) =>
  JSON.stringify({
    version: SAVE_VERSION,
    altitude: d.altitude,
    combo: d.combo,
    tower: encodeTower(d.tower),
    outfit: d.outfit,
    items: d.items,
    action: d.action,
    charDisplay: d.charDisplay,
    settings: d.settings,
    speed: d.speed,
    // 既定値のままなら書かない（とけいよみ追加前のセーブと同じ文字列になり、復旧扱いにしない）
    clock: d.clock.level === 1 && d.clock.combo === 0 ? undefined : d.clock,
  });

/** 版1の書き出し。読み込んだ版1が無傷だったかの照合にだけ使う */
const serializeV1 = (d) =>
  JSON.stringify({
    version: 1,
    altitude: d.altitude,
    layer: d.layer,
    combo: d.combo,
    tower: encodeTowerV1(d.tower),
    unlocked: d.unlocked,
    equipped: d.equipped,
    charDisplay: d.charDisplay,
    settings: d.settings,
  });

function detectStorage() {
  try {
    return globalThis.localStorage ?? null; // Safari の設定によっては参照だけで例外になる
  } catch {
    return null;
  }
}

/** @param storage localStorage 互換オブジェクト。省略時は自動検出、null ならメモリのみ */
export function createSaveStore(storage = detectStorage()) {
  const memory = new Map(); // 書き込めなかった値。null は削除済みを表す
  let persistent = false;

  const read = (key) => {
    if (memory.has(key)) return memory.get(key);
    try {
      const value = storage.getItem(key);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      if (value === null) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, value);
        persistent = true; // 容量不足でも削除は成功するため、保存できたときだけ true に戻す
      }
      memory.delete(key);
      return true;
    } catch {
      memory.set(key, value);
      persistent = false;
      return false;
    }
  };

  const assertSlot = (n) => {
    if (!isSlot(n)) throw new RangeError(`スロット番号が不正です: ${n}`);
  };

  write(PROBE_KEY, '1');
  write(PROBE_KEY, null);

  return {
    /** 直近の書き込みがストレージに残ったか。false の間はこのタブの中だけで保持 */
    get persistent() {
      return persistent;
    },
    getActiveSlot() {
      const n = Number(read(ACTIVE_KEY));
      return isSlot(n) ? n : 1;
    },
    setActiveSlot(n) {
      assertSlot(n);
      return write(ACTIVE_KEY, String(n));
    },
    /**
     * status: 'empty' 未使用 / 'ok' / 'migrated' 版1から移行 /
     * 'recovered' 破損・不明な版から復旧。移行と復旧では原本を退避する
     */
    load(n) {
      assertSlot(n);
      const text = read(slotKey(n));
      if (text === null) return { data: createSlotData(), status: 'empty' };
      let raw = null;
      try {
        raw = JSON.parse(text);
      } catch {
        // 下で初期データとして復旧する
      }
      const data = normalizeSlot(raw);
      if (serialize(data) === text) return { data, status: 'ok' };
      const migrated = raw?.version === 1 && serializeV1(data) === text;
      const key = migrated ? legacyKey(n) : backupKey(n);
      if (read(key) !== text) write(key, text);
      return { data, status: migrated ? 'migrated' : 'recovered' };
    },
    save(n, data) {
      assertSlot(n);
      return write(slotKey(n), serialize(data));
    },
    remove(n) {
      assertSlot(n);
      write(backupKey(n), null);
      write(legacyKey(n), null);
      return write(slotKey(n), null);
    },
    /** スロット選択画面用の一覧 */
    list() {
      return Array.from({ length: SLOT_COUNT }, (_, i) => {
        const { data, status } = this.load(i + 1);
        return {
          slot: i + 1,
          status,
          altitude: data.altitude,
          layer: data.layer,
          stage: data.stage,
          blocks: data.tower.length,
        };
      });
    },
  };
}
