// 3スロットのセーブ。ストレージが壊れていても使えなくても例外を外へ出さない。
import { CHAR_DISPLAYS, MODES, RARITIES, SLOT_COUNT } from './config.js';
import { layerIndex, normalizeEquipped, unlockedParts } from './progress.js';
import { normalizeSettings } from './settings.js';

export const SAVE_VERSION = 1;
const ACTIVE_KEY = 'hoshitsumi:active';
const PROBE_KEY = 'hoshitsumi:probe';
export const slotKey = (n) => `hoshitsumi:slot:${n}`;
export const backupKey = (n) => `hoshitsumi:slot:${n}:backup`;

const isSlot = (n) => Number.isInteger(n) && n >= 1 && n <= SLOT_COUNT;
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;

// ブロックは1個3文字（レア度・モード・高度の36進1桁）。1万個でも約30KBに収まる
const encodeTower = (tower) =>
  tower
    .map((b) => `${RARITIES.indexOf(b.rarity)}${MODES.indexOf(b.mode)}${b.gain.toString(36)}`)
    .join('');

function decodeTower(text) {
  if (typeof text !== 'string') return { tower: [], intact: false };
  const tower = [];
  let intact = text.length % 3 === 0;
  for (let i = 0; i + 3 <= text.length; i += 3) {
    const rarity = RARITIES[text[i]];
    const mode = MODES[text[i + 1]];
    const gain = parseInt(text[i + 2], 36);
    if (rarity && mode && gain >= 10 && gain <= 30) {
      tower.push(Object.freeze({ rarity, mode, gain }));
    } else {
      intact = false;
    }
  }
  return { tower, intact };
}

/** 任意の値から、読める項目だけを拾って正しいスロットデータを作る */
function normalizeSlot(raw) {
  const src = raw !== null && typeof raw === 'object' ? raw : {};
  const { tower, intact } = decodeTower(src.tower);
  const total = tower.reduce((a, b) => a + b.gain, 0);
  // タワーが無傷なら合計が正。欠けていれば、保存されていた高度を優先して守る
  const altitude = !intact && isCount(src.altitude) ? Math.max(src.altitude, total) : total;
  const unlocked = Object.freeze(unlockedParts(altitude));
  return Object.freeze({
    altitude,
    layer: layerIndex(altitude),
    combo: isCount(src.combo) ? Math.min(src.combo, tower.length) : 0,
    tower: Object.freeze(tower),
    unlocked,
    equipped: normalizeEquipped(src.equipped, unlocked),
    charDisplay: CHAR_DISPLAYS.includes(src.charDisplay) ? src.charDisplay : 'all',
    settings: normalizeSettings(src.settings),
  });
}

export const createSlotData = () => normalizeSlot({ tower: '' });

const serialize = (data) =>
  JSON.stringify({ version: SAVE_VERSION, ...data, tower: encodeTower(data.tower) });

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
    /** status: 'empty' 未使用 / 'ok' / 'recovered' 破損・別バージョンから復旧（原本は退避） */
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
      write(backupKey(n), text);
      return { data, status: 'recovered' };
    },
    save(n, data) {
      assertSlot(n);
      return write(slotKey(n), serialize(data));
    },
    remove(n) {
      assertSlot(n);
      write(backupKey(n), null);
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
          blocks: data.tower.length,
        };
      });
    },
  };
}
