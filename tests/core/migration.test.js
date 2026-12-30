import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../src/core/game.js';
import { backupKey, createSaveStore, legacyKey, SAVE_VERSION, slotKey } from '../../src/core/save.js';
import { fakeStorage, playFlash } from './helpers.js';

// Phase 2 のコードで実際に書き出したセーブ（17問正解・着せ替えあり）
const V1 = '{"version":1,"altitude":347,"layer":3,"combo":17,"tower":"02a02g02h02j12l02m02m02m02m22m02m02m02m02m22m02m02m","unlocked":["color","hat","ring"],"equipped":{"hoshinoko":{"color":true,"hat":false,"ring":true},"tsumirobo":{"color":false,"hat":false,"ring":false},"tobodori":{"color":false,"hat":true,"ring":false}},"charDisplay":"tsumirobo","settings":{"mode":"mix","preset":"hajimete","digits":1,"terms":3,"seconds":1.5,"setSize":"endless","allowNegative":false}}';

test('Phase 2 のセーブを、進行・着せ替え・設定を保って移行する', () => {
  const storage = fakeStorage({ [slotKey(1)]: V1 });
  const old = JSON.parse(V1);
  const { data, status } = createSaveStore(storage).load(1);
  assert.equal(status, 'migrated');
  for (const key of ['altitude', 'layer', 'combo', 'unlocked', 'equipped', 'charDisplay', 'settings']) {
    assert.deepEqual(data[key], old[key], key);
  }
  assert.equal(data.tower.length, 17);
  assert.deepEqual(data.tower[4], { rarity: 'crystal', mode: 'mix', gain: 21 });
  assert.deepEqual(data.outfit.hoshinoko, { color: 'pastel', hat: 'none', face: 'none', back: 'crystalRing' });
  assert.equal(data.outfit.tobodori.hat, 'silkHat');
  assert.deepEqual(data.unlocks.items, ['starPebble']);
  assert.deepEqual(data.items, { plus: 'starPebble', boost: null });
  assert.equal(data.action, 'random');
  assert.deepEqual(data.speed.records, {});
  assert.equal(storage.getItem(legacyKey(1)), V1, '原本を残す');
  assert.equal(storage.getItem(backupKey(1)), null);
});

test('移行後はそのまま遊べ、保存し直すと新しい版になる', () => {
  const storage = fakeStorage({ [slotKey(1)]: V1 });
  const game = createGame({ store: createSaveStore(storage) });
  assert.equal(game.loadStatus, 'migrated');
  assert.equal(playFlash(game), true);
  assert.equal(game.slot.tower.length, 18);
  assert.equal(game.slot.combo, 18);
  assert.equal(JSON.parse(storage.getItem(slotKey(1))).version, SAVE_VERSION);
  const again = createGame({ store: createSaveStore(storage) });
  assert.equal(again.loadStatus, 'ok');
  assert.deepEqual(again.slot, game.slot);
  again.deleteSlot(1);
  assert.equal(storage.getItem(legacyKey(1)), null);
});

test('到達高度に応じて、過去の解放物がすべて使える', () => {
  const v1At = (blocks) => JSON.stringify({ version: 1, altitude: blocks * 30, combo: 0, tower: '30u'.repeat(blocks) });
  const load = (blocks) => createSaveStore(fakeStorage({ [slotKey(1)]: v1At(blocks) })).load(1).data;
  const at = (blocks) => {
    const { altitude, stage, unlocks, items } = load(blocks);
    return [altitude, stage, unlocks.parts.length, unlocks.items.length, unlocks.actions.length, items.boost];
  };
  assert.deepEqual(at(3), [90, 0, 0, 0, 0, null]);
  assert.deepEqual(at(40), [1200, 6, 10, 4, 3, 'starRocket']);
  assert.deepEqual(at(400), [12000, 15, 21, 9, 7, 'starRocket']);
  assert.equal(load(400).unlocks.trophies.length, 1);
});

test('壊れた Phase 2 セーブも、読める分を残して復旧する', () => {
  const old = JSON.parse(V1);
  const put = (changes) => {
    const text = JSON.stringify({ ...old, ...changes });
    const storage = fakeStorage({ [slotKey(1)]: text });
    const loaded = createSaveStore(storage).load(1);
    assert.equal(loaded.status, 'recovered');
    assert.equal(storage.getItem(backupKey(1)), text);
    return loaded.data;
  };
  assert.equal(put({ tower: old.tower.slice(0, 7) }).altitude, 347);
  assert.equal(put({ tower: null }).unlocks.parts.length, 3);
  assert.deepEqual(put({ equipped: 'x' }).outfit.hoshinoko.color, 'basic');
  assert.equal(put({ altitude: 'x' }).altitude, 347);
});

test('壊れた新項目は初期値に戻し、ほかは残す', () => {
  const storage = fakeStorage({
    [slotKey(1)]: JSON.stringify({
      version: SAVE_VERSION, altitude: 600, combo: 9, tower: '00a!!!zzz00000a',
      outfit: { hoshinoko: { color: 'mintSoda', hat: 'grandCrown', face: 5 }, tsumirobo: null },
      items: { plus: 'galaxyEngine', boost: 'starPebble' }, action: 'finaleParade',
      speed: { settings: { op: 'pow', level: 9, autoSubmit: 'x' }, records: { 'add:1': { correct: 4, combo: 99 }, 'add:2': { correct: -1 }, bad: {} } },
    }),
  });
  const { data, status } = createSaveStore(storage).load(1);
  assert.equal(status, 'recovered');
  assert.equal(data.altitude, 600);
  assert.equal(data.tower.length, 2);
  assert.equal(data.combo, 2);
  assert.deepEqual(data.outfit.hoshinoko, { color: 'mintSoda', hat: 'none', face: 'none', back: 'none' });
  assert.deepEqual(data.items, { plus: null, boost: null });
  assert.equal(data.action, 'random');
  assert.deepEqual(data.speed, {
    settings: { op: 'add', level: 1, autoSubmit: true },
    records: { 'add:1': { correct: 4, combo: 4 } },
  });
});
