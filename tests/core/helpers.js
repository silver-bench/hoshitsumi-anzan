import { createGame } from '../../src/core/game.js';
import { createSaveStore, SAVE_VERSION, slotKey } from '../../src/core/save.js';

/** 再現できる乱数（mulberry32） */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** localStorage の代用 */
export function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

/** 指定の高度まで進んだゲーム。extra で items などのセーブ項目を上書きする */
export function gameAt(altitude, extra = {}, seed = 7) {
  const storage = fakeStorage({ [slotKey(1)]: JSON.stringify({ version: SAVE_VERSION, altitude, ...extra }) });
  const game = createGame({ store: createSaveStore(storage), rng: seeded(seed) });
  const log = [];
  const record = (...types) => {
    for (const type of types) game.on(type, (detail) => log.push({ type, ...detail }));
  };
  return { game, storage, log, record };
}

/** フラッシュ暗算を1問、正解か不正解で終える（出題中でなければセットを始める） */
export function playFlash(game, correct = true, settings = { setSize: 'endless' }) {
  if (game.phase === 'correct' || game.phase === 'confirm') game.next();
  if (game.phase !== 'ready') game.startSet(settings);
  game.beginFlash();
  while (game.phase === 'flashing') game.tick(0.05);
  return game.submitAnswer(game.question.answer + (correct ? 0 : 1));
}
