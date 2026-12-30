import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../../src/core/index.js';
import { gameAt, playFlash, seeded } from './helpers.js';

const { ACTIONS, ITEMS, PARTS, ROADMAP, STAGES, TROPHIES, roadmapProgress, stageIndex, unlocksAt } = core;

test('ロードマップは指定の高度・段階数・解放物の数', () => {
  const hundreds = Array.from({ length: 11 }, (_, i) => i * 100);
  const thousands = Array.from({ length: 9 }, (_, i) => (i + 2) * 1000);
  assert.deepEqual(ROADMAP.map((s) => s.altitude), [...hundreds, ...thousands]);
  assert.equal(STAGES.length, 16);
  assert.deepEqual(STAGES.map((s) => s.altitude), [0, 100, 200, 300, 400, 500, 1000, ...thousands]);
  const count = (list, slot) => list.filter((x) => x.slot === slot).length;
  assert.deepEqual(['color', 'hat', 'face', 'back'].map((s) => count(PARTS, s)), [5, 7, 3, 6]);
  assert.deepEqual(['plus', 'boost'].map((s) => count(ITEMS, s)), [6, 3]);
  assert.equal(ACTIONS.length, 7);
  assert.equal(TROPHIES.length, 1);
  const ids = [...PARTS, ...ITEMS, ...ACTIONS, ...TROPHIES].map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length, 'id は重複しない');
});

test('全解放物の高度は仕様どおり', () => {
  const at = (list) => Object.fromEntries(list.map((u) => [u.label, u.altitude]));
  assert.deepEqual(at(PARTS), {
    パステルカラー: 100, シルクハット: 200, クリスタルリング: 300, まるメガネ: 400, ミントソーダ: 500,
    ベレー帽: 600, ちいさな天使の羽: 700, 星がたサングラス: 800, サンセットゴールド: 900, ミニ王冠: 1000,
    魔法使いのとんがり帽: 2000, ダブルオーロラリング: 3000, サイバーバイザー: 4000, ギャラクシー: 5000,
    うちゅうキャップ: 5000, ミニ惑星: 6000, フラワーティアラ: 7000, レインボーマント: 8000,
    クリスタルパール: 9000, '10,000mグランドクラウン': 10000, 光のオーラ翼: 10000,
  });
  assert.deepEqual(at(ITEMS), {
    ほしの小石: 200, ブースター磁石: 500, コンボの鈴: 900, 星のロケット: 1000, ぴったり幸運符: 2000,
    超ブースト結晶: 4000, オーロラの羽: 5000, レア鉱石レーダー: 7000, 銀河エンジン: 9000,
  });
  assert.deepEqual(ACTIONS.map((a) => [a.altitude, a.actor]), [
    [400, 'hoshinoko'], [700, 'all'], [1000, 'all'], [3000, 'tsumirobo'], [6000, 'tobodori'],
    [8000, 'hoshinoko'], [10000, 'all'],
  ]);
});

test('空の境界。600〜900m は継続し、10,000m 以降も最後の空のまま', () => {
  assert.deepEqual(
    [0, 99, 100, 499, 500, 600, 999, 1000, 1999, 2000, 9999, 10000, 123456].map(stageIndex),
    [0, 0, 1, 4, 5, 5, 5, 6, 6, 7, 14, 15, 15],
  );
});

test('次の目標までの進み具合', () => {
  assert.equal(roadmapProgress(650).next.altitude, 700);
  assert.equal(roadmapProgress(650).ratio, 0.5);
  assert.equal(roadmapProgress(1500).ratio, 0.5);
  assert.deepEqual([roadmapProgress(10000).next, roadmapProgress(20000).ratio], [null, 1]);
});

test('9,999m → 10,000m で帽子・背中・アクション・称号が1回だけ解放され、その後も積める', () => {
  const { game, log, record } = gameAt(9999);
  record('stage', 'reward');
  assert.equal(game.slot.unlocks.trophies.length, 0);
  playFlash(game);
  assert.equal(log[0].type, 'stage');
  assert.deepEqual([log[0].stage, log[0].id], [15, 'hoshitsumiSphere']);
  assert.deepEqual(log.slice(1).map((e) => e.id), ['grandCrown', 'auraWings', 'finaleParade', 'reached10000']);
  assert.equal(game.slot.unlocks.parts.length, 21);
  assert.equal(game.slot.unlocks.items.length, 9);
  assert.equal(game.slot.unlocks.actions.length, 7);
  log.length = 0;
  const before = game.slot.altitude;
  for (let i = 0; i < 20; i++) assert.equal(playFlash(game), true);
  assert.ok(game.slot.altitude > before + 200);
  assert.equal(game.slot.tower.length, 21);
  assert.deepEqual(log, []);
});

test('9,999m では 10,000m の解放物を使えない', () => {
  const { game } = gameAt(9999);
  assert.equal(game.setOutfit('hoshinoko', 'hat', 'grandCrown'), false);
  assert.equal(game.setAction('finaleParade'), false);
  assert.equal(unlocksAt(9999).parts.length, 19);
});

test('着せ替え4枠はキャラ別に保存され、枠違い・未解放は拒否する', () => {
  const { game, storage } = gameAt(1000);
  assert.equal(game.setOutfit('tsumirobo', 'color', 'mintSoda'), true);
  assert.equal(game.setOutfit('tsumirobo', 'hat', 'miniCrown'), true);
  assert.equal(game.setOutfit('tsumirobo', 'face', 'starShades'), true);
  assert.equal(game.setOutfit('tsumirobo', 'back', 'angelWings'), true);
  for (const bad of [
    ['tsumirobo', 'hat', 'mintSoda'], ['tsumirobo', 'hat', 'wizardHat'], ['tsumirobo', 'hat', undefined],
    ['tsumirobo', 'shoes', 'none'], ['nobody', 'hat', 'none'],
  ]) assert.equal(game.setOutfit(...bad), false, bad.join());
  const again = core.createGame({ store: core.createSaveStore(storage) }).slot;
  assert.deepEqual(again.outfit.tsumirobo, { color: 'mintSoda', hat: 'miniCrown', face: 'starShades', back: 'angelWings' });
  assert.deepEqual(again.outfit.hoshinoko, { color: 'basic', hat: 'none', face: 'none', back: 'none' });
  assert.equal(game.setOutfit('tsumirobo', 'hat', 'none'), true);
  assert.equal(game.slot.outfit.tsumirobo.hat, 'none');
});

test('旧3パーツのAPIと新しい4枠が食い違わない', () => {
  const { game, log, record } = gameAt(1000);
  record('appearance');
  assert.equal(game.setEquipped('hoshinoko', 'ring', true), true);
  assert.equal(game.slot.outfit.hoshinoko.back, 'crystalRing');
  assert.equal(log[0].equipped.hoshinoko.ring, true);
  game.setOutfit('hoshinoko', 'back', 'angelWings');
  assert.equal(game.slot.equipped.hoshinoko.ring, false);
  game.setEquipped('hoshinoko', 'ring', false);
  assert.equal(game.slot.outfit.hoshinoko.back, 'angelWings', '旧リングのOFFで別の背中は外れない');
  assert.deepEqual(Object.keys(game.slot.equipped.hoshinoko), ['color', 'hat', 'ring']);
  assert.deepEqual(core.UNLOCKS.map((u) => u.id), ['color', 'hat', 'ring']);
  assert.equal(core.LAYERS.length, 5);
  assert.equal(gameAt(10000).game.slot.layer, 4, 'render が知っている番号に収まる');
});

test('アクションは「おまかせ」と「お気に入り固定」', () => {
  assert.equal(gameAt(399).game.pickAction(), null);
  const { game, storage } = gameAt(1000);
  assert.equal(game.slot.action, 'random');
  const seen = new Set(Array.from({ length: 100 }, () => game.pickAction().id));
  assert.deepEqual([...seen].sort(), ['jumpParade', 'spin', 'syncDance']);
  assert.equal(game.setAction('magnetBeam'), false);
  assert.equal(game.setAction('jumpParade'), true);
  const again = core.createGame({ store: core.createSaveStore(storage), rng: seeded(1) });
  for (let i = 0; i < 10; i++) assert.equal(again.pickAction().id, 'jumpParade');
  assert.equal(game.setAction('random'), true);
});
