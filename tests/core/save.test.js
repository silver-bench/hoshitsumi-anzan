import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { applyCorrect } from '../../src/core/progress.js';
import { backupKey, createSaveStore, createSlotData, slotKey } from '../../src/core/save.js';
import { createGame } from '../../src/core/game.js';
import { normalizeSettings } from '../../src/core/settings.js';
import { fakeStorage, seeded } from './helpers.js';

function grown(count, preset = 'hayai') {
  let slot = createSlotData();
  const settings = normalizeSettings({ mode: 'mix', preset, setSize: 10 });
  for (let i = 0; i < count; i++) ({ slot } = applyCorrect(slot, settings));
  return Object.freeze({ ...slot, settings });
}

test('3スロットが独立して保存・読込できる', () => {
  const storage = fakeStorage();
  const slots = [grown(3), grown(12, 'master'), grown(25, 'hajimete')];
  const store = createSaveStore(storage);
  slots.forEach((data, i) => assert.equal(store.save(i + 1, data), true));
  store.setActiveSlot(3);

  const reopened = createSaveStore(storage);
  assert.equal(reopened.getActiveSlot(), 3);
  slots.forEach((data, i) => assert.deepEqual(reopened.load(i + 1), { data, status: 'ok' }));
  reopened.remove(2);
  assert.deepEqual(reopened.list().map((s) => [s.status, s.blocks]), [['ok', 3], ['empty', 0], ['ok', 25]]);
  assert.throws(() => reopened.load(4), RangeError);
});

test('ゲーム側のスロット切替で進行と前回設定が混ざらない', () => {
  const storage = fakeStorage();
  const game = createGame({ store: createSaveStore(storage), rng: seeded(9) });
  game.startSet({ mode: 'sub', preset: 'custom', digits: 2, terms: 4, seconds: 0.5, setSize: 3 });
  game.beginFlash();
  while (game.phase === 'flashing') game.tick(0.05);
  game.submitAnswer(game.question.answer);
  const first = game.slot;
  game.selectSlot(2);
  assert.equal(game.phase, 'idle');
  assert.equal(game.slot.tower.length, 0);
  assert.equal(game.settings.mode, 'add');

  const reopened = createGame({ store: createSaveStore(storage) });
  assert.equal(reopened.slotNumber, 2);
  reopened.selectSlot(1);
  assert.deepEqual(reopened.slot, first);
  assert.equal(reopened.settings.terms, 4);
  reopened.deleteSlot(1);
  assert.equal(reopened.slot.tower.length, 0);
});

test('壊れたデータでも落ちず、原本を退避し、他のスロットに影響しない', () => {
  const good = grown(5);
  for (const broken of ['', '{', 'null', '[]', '42', '"x"', '{"tower":5}', '{"version":1,"equipped":null,"settings":[]}']) {
    const storage = fakeStorage({ [slotKey(1)]: broken, 'hoshitsumi:active': '99' });
    const store = createSaveStore(storage);
    store.save(2, good);
    assert.equal(store.getActiveSlot(), 1);
    const { data, status } = store.load(1);
    assert.equal(status, 'recovered', broken);
    assert.deepEqual(data, createSlotData());
    assert.equal(storage.getItem(backupKey(1)), broken);
    assert.equal(store.load(2).status, 'ok');
    store.save(1, data);
    assert.equal(store.load(1).status, 'ok');
  }
});

test('一部だけ壊れたデータは読める部分を残す', () => {
  const data = grown(10);
  const storage = fakeStorage();
  const store = createSaveStore(storage);
  store.save(1, data);
  const raw = JSON.parse(storage.getItem(slotKey(1)));
  const put = (changes) => storage.setItem(slotKey(1), JSON.stringify({ ...raw, ...changes }));

  put({ altitude: 'abc', layer: 99, unlocked: ['zzz'], charDisplay: 1, combo: -5 });
  let loaded = store.load(1);
  assert.equal(loaded.status, 'recovered');
  assert.equal(loaded.data.altitude, data.altitude);
  assert.deepEqual(loaded.data.unlocked, data.unlocked);
  assert.equal(loaded.data.charDisplay, 'all');
  assert.equal(loaded.data.combo, 0);

  put({ tower: raw.tower.slice(0, -4) });
  loaded = store.load(1);
  assert.equal(loaded.data.tower.length, 8);
  assert.equal(loaded.data.altitude, data.altitude, '高度は減らさない');
});

test('旧版・新版のデータは読める項目を引き継ぎ、原本を退避する', () => {
  for (const version of [undefined, 0, 99]) {
    const storage = fakeStorage();
    const store = createSaveStore(storage);
    store.save(1, grown(4));
    const old = JSON.stringify({ ...JSON.parse(storage.getItem(slotKey(1))), version, extra: true });
    storage.setItem(slotKey(1), old);
    const { data, status } = store.load(1);
    assert.equal(status, 'recovered');
    assert.deepEqual(data, grown(4));
    assert.equal(storage.getItem(backupKey(1)), old);
  }
});

test('ストレージが使えなくても、その場の進行は保持される', () => {
  const fail = () => {
    throw new Error('denied');
  };
  const full = { ...fakeStorage(), setItem: fail };
  for (const storage of [null, {}, { getItem: fail, setItem: fail, removeItem: fail }, full]) {
    const store = createSaveStore(storage);
    assert.equal(store.persistent, false);
    const data = grown(6);
    assert.equal(store.save(1, data), false);
    store.setActiveSlot(2);
    assert.equal(store.getActiveSlot(), 2);
    assert.deepEqual(store.load(1), { data, status: 'ok' });
    store.remove(1);
    assert.equal(store.load(1).status, 'empty');
  }
});

test('途中で容量不足になっても最新の状態を返し、回復後は保存される', () => {
  const storage = fakeStorage();
  const store = createSaveStore(storage);
  store.save(1, grown(1));
  const original = storage.setItem;
  storage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  assert.equal(store.save(1, grown(2)), false);
  assert.equal(store.load(1).data.tower.length, 2);
  storage.setItem = original;
  assert.equal(store.save(1, grown(3)), true);
  assert.equal(createSaveStore(storage).load(1).data.tower.length, 3);
});

test('localStorage の参照自体が例外になる環境でも起動できる', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError');
    },
  });
  try {
    assert.equal(createGame().persistent, false);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved);
    else delete globalThis.localStorage;
  }
});

test('core は DOM・Three.js・Tone.js に依存しない', () => {
  const dir = new URL('../../src/core/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    for (const [, from] of source.matchAll(/from '([^']+)'/g)) assert.match(from, /^\.\//, file);
    assert.doesNotMatch(source, /\b(document|window)\./, file);
  }
});
