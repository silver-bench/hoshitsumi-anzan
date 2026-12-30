// 追加アクション7種の振り付け。actors.js が「いつもの お祝い」の姿勢を作った後に、上から重ねる。
// t はお祝い開始からの秒。0〜0.98 はブロックを足元に積む宙返りなので、ホシノコの振り付けはその後から始める。
import { clamp01, lerp, ramp } from './util.js';

const TAU = Math.PI * 2;
const START = 1.0;

/** a で立ち上がり b で消える 0〜1 の窓 */
const during = (t, a, b, fade = 0.25) => ramp(t, a, a + fade) * (1 - ramp(t, b - fade, b));
/** 手（翼）を k の割合で開く。0 = 下げる、2 = 真上 */
const raise = (body, k, left, right = left) => {
  const L = body.parts.Arm_L ?? body.parts.Wing_L;
  const R = body.parts.Arm_R ?? body.parts.Wing_R;
  // ツミロボの左手（帽子のある側）は、帽子に当たらない高さで止める
  const max = body.parts.Magnet && body.root.userData.wear.hat ? 1.75 : 9;
  L.rotation.z = lerp(L.rotation.z, Math.min(left, max), k);
  R.rotation.z = lerp(R.rotation.z, -right, k);
};

/** 塔のまわりを turns 周する。角度 0 = 自分の定位置 */
function orbit(body, { t, solo, x0 }, from, to, turns, radius) {
  const k = during(t, from, to, 0.35);
  const a = TAU * turns * ramp(t, from, to);
  const { pose } = body;
  if (solo) {
    pose.x = Math.sin(a) * radius * k;
    pose.z = (1 - Math.cos(a)) * -radius * 0.5 * k;
  } else {
    pose.x = x0 * Math.cos(a);
    pose.z += x0 * Math.sin(a) * 0.92; // 2体が同じ円の反対側を回る
  }
  return { k, a };
}

/**
 * time: 演出の長さ（秒）
 * star / robo / bird(body, ctx): 姿勢を重ねる。ctx = { t, top, solo, x0, time }
 * beam(ctx): 光の筋。{ from, to, r0, r1, k, hue } を返す
 * cues: [秒, (effects, tower, top) => …]
 */
export const SHOWS = {
  spin: {
    time: 3.1,
    star(body, { t }) {
      const k = during(t, START, 2.8, 0.3);
      body.pose.ry += TAU * 5 * ramp(t, START, 2.75);
      body.pose.y += 0.42 * k;
      body.pose.rz += Math.sin(t * 5) * 0.12 * k;
      body.pose.squash += 0.07 * k;
      raise(body, k, 1.45);
      body.parts.Leg_L.rotation.x = -0.4 * k;
      body.parts.Leg_R.rotation.x = 0.4 * k;
    },
    cues: [1.15, 1.5, 1.85, 2.2, 2.55].map((s) => [s, (fx, _, top) => fx.ring([0, top + 0.75, 0], 16, 3.1)]),
  },

  meteorAttack: {
    time: 3.6,
    star(body, { t, top }) {
      const up = ramp(t, 1.35, 1.9);
      const down = clamp01((t - 2.05) / 0.34) ** 2;
      const away = up * (1 - down);
      const { pose } = body;
      pose.squash -= 0.2 * during(t, START, 1.42, 0.18);
      pose.x -= 2.5 * away;
      pose.y = lerp(pose.y, top, up) + 4.4 * away;
      pose.z -= 1.6 * away;
      pose.rz += 0.52 * up * (1 - down);
      pose.ry += TAU * 2 * down;
      raise(body, up * (1 - ramp(t, 3, 3.4)), 2);
      if (t > 2.39) pose.squash -= 0.26 * Math.exp(-(t - 2.39) * 5) * Math.cos((t - 2.39) * 16);
    },
    beam({ t, top }, star) {
      const k = during(t, 1.95, 2.55, 0.12);
      const { x, y, z } = star.pose;
      return k > 0.01 && { from: [x, y + 0.75, z], to: [x - 1.7, y + 3.7, z - 1.1], r0: 0.55, r1: 0.05, k, hue: 0 };
    },
    cues: [[2.39, (fx, tower, top) => {
      tower.bump();
      fx.ring([0, top + 0.15, 0], 44, 5.2);
      fx.burst([0, top + 0.2, 0.3], 46, 4.6);
    }]],
  },

  magnetBeam: {
    time: 3.7,
    robo(body, { t, top }) {
      const k = during(t, 0.05, 3.4, 0.4);
      const { pose } = body;
      pose.x = lerp(pose.x, -1.42, k);
      pose.y = lerp(pose.y, top + 1.2 + Math.sin(t * 5) * 0.05, k);
      pose.rz = lerp(pose.rz, -0.62, k);
      pose.ry = lerp(pose.ry, 0.25, k);
      body.parts.Magnet.rotation.z = Math.sin(t * 40) * 0.035 * k;
      raise(body, k, 1.1, 0.7);
    },
    /** 磁石に引かれて、ふわっと浮く */
    star(body, { t }) {
      const k = during(t, 1.15, 3.2, 0.5);
      body.pose.y += (0.75 + Math.sin(t * 6) * 0.07) * k;
      body.pose.rz += Math.sin(t * 4.2) * 0.2 * k;
      body.pose.ry += TAU * ramp(t, 1.2, 3.1);
      raise(body, k, 1.5 + Math.sin(t * 13) * 0.35, 1.5 - Math.sin(t * 13) * 0.35);
    },
    beam({ t, top }, star, robo) {
      const k = during(t, 0.12, 3.25, 0.25);
      const { x, y, rz } = robo.pose;
      const tip = [x - Math.sin(rz) * 0.72, y + 0.8 + Math.cos(rz) * 0.72, 0.1];
      return k > 0.01 && { from: tip, to: [0, Math.max(top, star.pose.y) + 0.35, 0], r0: 0.16, r1: 0.72, k: k * 0.85, hue: 1 };
    },
    cues: [0.8, 1.4, 2, 2.6].map((s) => [s, (fx, _, top) => fx.ring([0, top + 0.3, 0], 14, 2.6)]),
  },

  turboFlap: {
    time: 3.5,
    bird(body, ctx) {
      const { t } = ctx;
      const { k, a } = orbit(body, ctx, 0.9, 3.1, 3, 1.3);
      const { pose } = body;
      pose.y += (0.45 + Math.sin(a) * -0.25) * k;
      pose.ry -= a; // 進む向きへ体を向ける
      pose.rz += 0.34 * k;
      pose.rx += 0.3 * k;
      raise(body, k, 1.05 + Math.sin(t * 52) * 0.75);
      body.parts.Foot_L.rotation.x = body.parts.Foot_R.rotation.x = 0.7 * k;
    },
    cues: [1.2, 1.5, 1.8, 2.1, 2.4, 2.7].map((s, i) => [s, (fx, _, top) => fx.burst([Math.cos(i * 2.1) * 1.5, top + 0.8, Math.sin(i * 2.1) * 1.4], 9, 1.9)]),
  },

  jumpParade: {
    time: 3.8,
    ...forAll((body, { t }, order) => {
      const s = t - START - order * 0.17;
      const beat = 0.56;
      const count = 4;
      if (s <= 0 || s >= beat * count) return;
      const hop = Math.sin(((s % beat) / beat) * Math.PI);
      body.pose.y += hop * 0.62;
      body.pose.squash += hop * 0.1 - (1 - hop) ** 4 * 0.17;
      if (s > beat * (count - 1)) body.pose.ry += TAU * ramp(s, beat * (count - 1), beat * count); // 最後はひねり
      raise(body, 0.3 + hop * 0.7, 2.05);
    }),
    cues: [0, 1, 2, 3].map((i) => [START + 0.3 + i * 0.56, (fx, _, top) => fx.burst([[-1.9, 0, 1.9, 0][i], top + 1.9, 0.2], 12, 2.4)]),
  },

  syncDance: {
    time: 4.6,
    ...forAll((body, { t }) => {
      const k = during(t, START, 4.25, 0.25);
      const step = Math.sin((t - START) * TAU * 1.05);
      const { pose } = body;
      pose.x += 0.2 * step * k;
      pose.rz -= 0.2 * step * k;
      pose.y += Math.abs(Math.cos((t - START) * TAU * 1.05)) * 0.14 * k;
      pose.squash += (Math.abs(step) - 0.5) * -0.07 * k;
      pose.ry += TAU * (ramp(t, 2.25, 2.8) + ramp(t, 3.55, 4.1));
      raise(body, k, 1.15 + step * 0.95, 1.15 - step * 0.95);
    }),
    cues: [[2.5, sparkleRow], [3.85, sparkleRow]],
  },

  finaleParade: {
    time: 5.8,
    star(body, { t }) {
      const k = during(t, START, 5.3, 0.3);
      body.pose.y += Math.abs(Math.sin((t - START) * 4.6)) * 0.42 * k;
      body.pose.ry += TAU * 2 * ramp(t, START, 5.1);
      raise(body, k, 1.95 + Math.sin(t * 12) * 0.25);
    },
    robo: parade,
    bird: parade,
    cues: [
      ...Array.from({ length: 11 }, (_, i) => [0.75 + i * 0.37, (fx, _t, top) => fx.firework([Math.sin(i * 2.4) * 2.6, top + 1.9 + (i % 3) * 0.75, -1.2 - (i % 2)], i)]),
      [4.95, (fx, _, top) => {
        fx.firework([0, top + 2.6, -1], 0);
        fx.burst([0, top + 1, 0.4], 50, 4.8);
      }],
    ],
  },
};

function parade(body, ctx) {
  const { k, a } = orbit(body, ctx, START, 5.1, 1, 0.7);
  body.pose.y += (Math.abs(Math.sin((ctx.t - START) * 5.4)) * 0.3 - Math.max(0, Math.sin(a) * Math.sign(ctx.x0 || 1)) * 0.35) * k;
  body.pose.rz += Math.sin(ctx.t * 5.4) * 0.1 * k;
  raise(body, k, 1.7 + Math.sin(ctx.t * 14) * 0.35);
}
function sparkleRow(fx, _, top) {
  for (const x of [-1.9, 0, 1.9]) fx.burst([x, top + 1.3, 0.3], 12, 2.6);
}
/** 3体に同じ振り付け。order: 左から 0, 1, 2 */
function forAll(dance) {
  return Object.fromEntries(['robo', 'star', 'bird'].map((who, i) => [who, (body, ctx) => dance(body, ctx, i)]));
}
