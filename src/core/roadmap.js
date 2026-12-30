// 10,000m ロードマップ。空・解放物の高度はこの表だけを正とし、一覧はすべてここから作る。

/** 着せ替えの枠。先頭の id が「何も変えない」状態で、最初から使える */
export const PART_DEFAULTS = Object.freeze({ color: 'basic', hat: 'none', face: 'none', back: 'none' });
export const PART_SLOTS = Object.freeze(Object.keys(PART_DEFAULTS));

/** 特殊アイテムの枠。plus = 加算、boost = 倍率 */
export const ITEM_SLOTS = Object.freeze(['plus', 'boost']);

const part = (slot, id, label) => ({ type: 'part', slot, id, label });
/** actor: 動くキャラ。'all' は3体 */
const action = (actor, id, label) => ({ type: 'action', actor, id, label });
/** effect の読み方は items.js */
const plus = (id, label, effect) => ({ type: 'item', slot: 'plus', id, label, ...effect });
const boost = (id, label, effect) => ({ type: 'item', slot: 'boost', id, label, ...effect });
const trophy = (id, label) => ({ type: 'trophy', id, label });
const sky = (id, label) => ({ id, label });

const step = (altitude, newSky, ...unlocks) =>
  Object.freeze({
    altitude,
    /** null は直前の空を継続 */
    sky: newSky && Object.freeze(newSky),
    unlocks: Object.freeze(unlocks.map((u) => Object.freeze({ ...u, altitude }))),
  });

/** 高度の昇順。0〜1,000m は100m、以降は1,000m刻み */
export const ROADMAP = Object.freeze([
  step(0, sky('sunrise', '朝焼けクリーム')),
  step(100, sky('bluesky', 'あおぞら'), part('color', 'pastel', 'パステルカラー')),
  step(200, sky('sunset', 'ピーチの夕やけ'),
    part('hat', 'silkHat', 'シルクハット'),
    plus('starPebble', 'ほしの小石', { bonus: 3 })),
  step(300, sky('aurora', 'パステルオーロラ'), part('back', 'crystalRing', 'クリスタルリング')),
  step(400, sky('starSea', 'ほしの海'),
    part('face', 'roundGlasses', 'まるメガネ'),
    action('hoshinoko', 'spin', 'くるくるスピン')),
  step(500, sky('meteorBelt', 'ながれぼし帯'),
    part('color', 'mintSoda', 'ミントソーダ'),
    plus('boosterMagnet', 'ブースター磁石', { bonus: 5 })),
  step(600, null, part('hat', 'beret', 'ベレー帽')),
  step(700, null,
    part('back', 'angelWings', 'ちいさな天使の羽'),
    action('all', 'jumpParade', 'わくわくジャンプ隊列')),
  step(800, null, part('face', 'starShades', '星がたサングラス')),
  step(900, null,
    part('color', 'sunsetGold', 'サンセットゴールド'),
    plus('comboBell', 'コンボの鈴', { bonus: 0, comboFrom: 3, comboBonus: 8 })),
  step(1000, sky('saturnRing', '土星リングの海'),
    part('hat', 'miniCrown', 'ミニ王冠'),
    action('all', 'syncDance', 'シンクロダンス'),
    boost('starRocket', '星のロケット', { multiplier: 1.2 })),
  step(2000, sky('candyNebula', 'キャンディ星雲'),
    part('hat', 'wizardHat', '魔法使いのとんがり帽'),
    plus('zeroCharm', 'ぴったり幸運符', { bonus: 5, zeroBonus: 30 })),
  step(3000, sky('crystalGalaxy', 'クリスタル銀河'),
    part('back', 'doubleAuroraRing', 'ダブルオーロラリング'),
    action('tsumirobo', 'magnetBeam', '磁石ビーム積み')),
  step(4000, sky('rainbowWarp', '虹のワープ空間'),
    part('face', 'cyberVisor', 'サイバーバイザー'),
    plus('superCrystal', '超ブースト結晶', { bonus: 10 })),
  step(5000, sky('moonTemple', '月のしんでん'),
    part('color', 'galaxy', 'ギャラクシー'),
    part('hat', 'spaceCap', 'うちゅうキャップ'),
    boost('auroraFeather', 'オーロラの羽', { multiplier: 1.5 })),
  step(6000, sky('gemRain', '宝石のあめ空'),
    part('back', 'miniPlanet', 'ミニ惑星'),
    action('tobodori', 'turboFlap', '超高速羽ばたき旋回')),
  step(7000, sky('dreamBlackHole', '夢色ブラックホール'),
    part('hat', 'flowerTiara', 'フラワーティアラ'),
    boost('rareRadar', 'レア鉱石レーダー', { multiplier: 1.3, shortensRare: true })),
  step(8000, sky('timeCorridor', '時の結晶回廊'),
    part('back', 'rainbowMantle', 'レインボーマント'),
    action('hoshinoko', 'meteorAttack', '流星アタック')),
  step(9000, sky('prismEdge', 'プリズムの果て'),
    part('color', 'crystalPearl', 'クリスタルパール'),
    plus('galaxyEngine', '銀河エンジン', { bonus: 15 })),
  step(10000, sky('hoshitsumiSphere', 'ホシツミ天球'),
    part('hat', 'grandCrown', '10,000mグランドクラウン'),
    part('back', 'auraWings', '光のオーラ翼'),
    action('all', 'finaleParade', 'フィナーレ花火＆3体パレード'),
    trophy('reached10000', '10,000m とうたつ')),
]);

/** 空ステージ全16段階。{ id, label, altitude } */
export const STAGES = Object.freeze(
  ROADMAP.filter((s) => s.sky).map((s) => Object.freeze({ ...s.sky, altitude: s.altitude })),
);

const ALL = ROADMAP.flatMap((s) => s.unlocks);
const ofType = (type) => Object.freeze(ALL.filter((u) => u.type === type));
export const PARTS = ofType('part');
export const ACTIONS = ofType('action');
export const ITEMS = ofType('item');
export const TROPHIES = ofType('trophy');

/** 0〜15。10,000m 以降は最後の空を継続 */
export const stageIndex = (altitude) =>
  Math.max(0, STAGES.findLastIndex((s) => altitude >= s.altitude));

/** from より上、to 以下で解放されるもの（低い順） */
export const unlocksBetween = (from, to) =>
  ALL.filter((u) => u.altitude > from && u.altitude <= to);

/** その高度で解放済みの id 一覧 */
export function unlocksAt(altitude) {
  const ids = (list) => Object.freeze(list.filter((u) => altitude >= u.altitude).map((u) => u.id));
  return Object.freeze({
    parts: ids(PARTS),
    items: ids(ITEMS),
    actions: ids(ACTIONS),
    trophies: ids(TROPHIES),
  });
}

/** 進み具合の表示用。next は次の段（10,000m 到達後は null） */
export function roadmapProgress(altitude) {
  const at = Math.max(0, ROADMAP.findLastIndex((s) => altitude >= s.altitude));
  const current = ROADMAP[at];
  const next = ROADMAP[at + 1] ?? null;
  const ratio = next ? (altitude - current.altitude) / (next.altitude - current.altitude) : 1;
  return { current, next, ratio };
}
