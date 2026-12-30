import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateGain, rareInterval } from '../../src/core/items.js';
import { createGame } from '../../src/core/game.js';
import { createSaveStore } from '../../src/core/save.js';
import { ITEMS } from '../../src/core/roadmap.js';
import { gameAt, playFlash } from './helpers.js';

const total = (o) => calculateGain({ base: 10, combo: 1, answer: 7, ...o }).total;
const withPlus = (plus, o) => total({ items: { plus, boost: null }, ...o });

test('プラス枠6種', () => {
  assert.equal(total({}), 10);
  assert.equal(withPlus('starPebble'), 13);
  assert.equal(withPlus('boosterMagnet'), 15);
  assert.equal(withPlus('superCrystal'), 20);
  assert.equal(withPlus('galaxyEngine'), 25);
  assert.deepEqual([1, 2, 3, 4].map((combo) => withPlus('comboBell', { combo })), [10, 10, 18, 18]);
  assert.deepEqual([0, 1, null].map((answer) => withPlus('zeroCharm', { answer })), [40, 15, 15]);
});

test('ブースト枠3種とバースト倍率、内訳', () => {
  const items = { plus: 'boosterMagnet', boost: 'auroraFeather' };
  assert.deepEqual(calculateGain({ base: 8, items, combo: 1, answer: 5, burst: 1.5 }), {
    base: 8,
    itemBonus: 5,
    boost: 1.5,
    burst: 1.5,
    total: 29, // 13 × 2.25 = 29.25
    activeItems: [
      { id: 'boosterMagnet', label: 'ブースター磁石', slot: 'plus' },
      { id: 'auroraFeather', label: 'オーロラの羽', slot: 'boost' },
    ],
  });
  assert.equal(total({ items: { plus: null, boost: 'starRocket' } }), 12);
  assert.equal(total({ items: { plus: null, boost: 'rareRadar' } }), 13);
  const idle = calculateGain({ base: 10, items: { plus: 'comboBell', boost: null }, combo: 2 });
  assert.deepEqual(idle.activeItems, [], '効いていないアイテムは内訳に出ない');
});

test('ちょうど .5 は必ず切り上げ（小数の誤差に左右されない）', () => {
  for (const { id, multiplier } of ITEMS.filter((i) => i.slot === 'boost')) {
    for (const burst of [1, 1.5]) {
      for (let base = 1; base <= 60; base++) {
        const hundredths = base * Math.round(multiplier * 10) * Math.round(burst * 10);
        const expected = Math.floor((hundredths + 50) / 100);
        assert.equal(total({ base, burst, items: { plus: null, boost: id } }), expected, `${id} ${base} ${burst}`);
      }
    }
  }
});

test('レア確定間隔', () => {
  const radar = { plus: null, boost: 'rareRadar' };
  assert.deepEqual(
    [rareInterval(), rareInterval(radar), rareInterval(undefined, true), rareInterval(radar, true)],
    [5, 3, 3, 2],
  );
  const { game } = gameAt(7000, { items: radar });
  for (let i = 0; i < 6; i++) playFlash(game);
  assert.deepEqual(game.slot.tower.map((b) => b.rarity !== 'glass'), [false, false, true, false, false, true]);
});

test('コンボの鈴は今回正解後のコンボ数で効き、内訳が回答イベントに載る', () => {
  const { game, log, record } = gameAt(900, { items: { plus: 'comboBell', boost: null } });
  record('answer:correct');
  for (let i = 0; i < 3; i++) playFlash(game);
  playFlash(game, false);
  playFlash(game);
  assert.deepEqual(log.map((e) => e.breakdown.itemBonus), [0, 0, 8, 0]);
  assert.deepEqual(log.map((e) => e.breakdown.burst), [1, 1, 1, 1]);
  for (const e of log) assert.equal(e.block.gain, e.breakdown.total);
});

test('ぴったり幸運符はフラッシュ暗算の答え0で効く', () => {
  const { game, log, record } = gameAt(2000, { items: { plus: 'zeroCharm', boost: null } });
  record('answer:correct');
  for (let i = 0; i < 80; i++) playFlash(game, true, { mode: 'sub', setSize: 'endless' });
  assert.ok(log.some((e) => e.answer === 0));
  for (const e of log) assert.equal(e.breakdown.itemBonus, e.answer === 0 ? 30 : 5);
});

test('初回解放は空き枠だけ自動装備し、通知する。効くのは次の正解から', () => {
  const { game, log, record } = gameAt(195);
  record('answer:correct', 'reward');
  playFlash(game);
  assert.equal(log[0].breakdown.itemBonus, 0);
  assert.deepEqual(log.slice(1).map((e) => [e.id, e.autoEquipped]), [['silkHat', false], ['starPebble', true]]);
  assert.equal(game.slot.items.plus, 'starPebble');
  playFlash(game);
  assert.equal(log.at(-1).breakdown.itemBonus, 3);

  const full = gameAt(495, { items: { plus: 'starPebble', boost: null } });
  full.record('reward');
  playFlash(full.game);
  assert.equal(full.log.find((e) => e.id === 'boosterMagnet').autoEquipped, false);
  assert.equal(full.game.slot.items.plus, 'starPebble');
});

test('アイテムはスロット別に保存され、未解放・枠違いは装備できない', () => {
  const { game, storage } = gameAt(1000);
  assert.equal(game.setItem('plus', 'boosterMagnet'), true);
  assert.equal(game.setItem('boost', 'starRocket'), true);
  for (const bad of [['plus', 'starRocket'], ['boost', 'auroraFeather'], ['plus', 'zzz'], ['plus', undefined], ['x', null]]) {
    assert.equal(game.setItem(...bad), false, bad.join());
  }
  assert.deepEqual(game.slot.items, { plus: 'boosterMagnet', boost: 'starRocket' });
  game.selectSlot(2);
  assert.deepEqual(game.slot.items, { plus: null, boost: null });
  const again = createGame({ store: createSaveStore(storage) });
  again.selectSlot(1);
  assert.deepEqual(again.slot.items, { plus: 'boosterMagnet', boost: 'starRocket' });
  assert.equal(again.setItem('plus', null), true);
  assert.equal(again.slot.items.plus, null);
});

test('最大の組み合わせでも保存した高度が読み込みで変わらない', () => {
  const { game, storage } = gameAt(9000, { items: { plus: 'zeroCharm', boost: 'auroraFeather' } });
  for (let i = 0; i < 40; i++) playFlash(game, true, { mode: 'sub', preset: 'master', setSize: 'endless' });
  assert.ok(Math.max(...game.slot.tower.map((b) => b.gain)) === 90);
  const loaded = createSaveStore(storage).load(1);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.data, game.slot);
});
