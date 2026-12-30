// 着せ替え16パーツ（帽子7・かお3・せなか6）の形。
// 帽子は「はちまき部分の半径 = 1、底面 y = 0、正面 +Z」で作り、頭への合わせ込みは wardrobe.js の FIT が行う。
import {
  BoxGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, CircleGeometry, IcosahedronGeometry,
  OctahedronGeometry, Path, Shape, ShapeGeometry, TorusGeometry,
} from 'three';
import { ball, GOLD, lathe, merge, painted, place, sheet, smoothLathe, tube } from './shapes.js';

const TAU = Math.PI * 2;
const RAINBOW = ['#ff9db4', '#ffc68a', '#fff0a0', '#a8ecc0', '#93dcff', '#b3b0ff', '#eeb0f4'];
const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

/** 5枚の小さな円すいを組んだ、ぷっくりした星 */
const puffyStar = (r, paint, finish) => range(5, (i) => {
  const cone = new ConeGeometry(r * 0.46, r, 4).translate(0, r * 0.5, 0).scale(1, 1, 0.55).rotateZ((i / 5) * TAU);
  return painted(cone, paint, finish);
});
const starPath = (Type, outer, inner, turn) => {
  const s = new Type();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer;
    const a = turn + (i / 10) * TAU;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
};

// --- あたま ---

/** ギザギザの冠。壁は内外2面。tips: 山の数 */
function crownWall(tips, low, high, flare) {
  const n = tips * 8;
  const wall = (r) => sheet(n, 1, (u, v) => {
    const a = u * TAU;
    const peak = Math.abs(((u * tips) % 1) - 0.5) * 2; // 山の頂点で1
    const y = v * (low + (high - low) * peak ** 1.3);
    const k = r + flare * y;
    return [Math.sin(a) * k, y, Math.cos(a) * k];
  });
  return [painted(wall(1.03), '#f6bf45', GOLD), painted(wall(0.96), '#d99a2e', GOLD)];
}
const tipAt = (i, tips, y, r) => [Math.sin((i / tips) * TAU) * r, y, Math.cos((i / tips) * TAU) * r];

export const HATS = {
  silkHat: () => merge([
    painted(lathe([[0.9, -0.03], [1.5, -0.04], [1.62, 0.03], [1.6, 0.11], [1.5, 0.13], [1, 0.09]]), '#6f60d6'),
    painted(lathe([[1, 0.06], [0.98, 0.7], [1.07, 1.28], [1.01, 1.4], [0.8, 1.45], [0, 1.46]]), '#8f80f2'),
    painted(lathe([[1, 0.1], [1.06, 0.12], [1.045, 0.42], [0.98, 0.45]]), '#ffd25e'),
    ...puffyStar(0.3, '#fff0a8', { rough: 0.4, glow: 0.15 }).map((g) => g.translate(0, 0.72, 1.02)),
  ]),

  beret: () => {
    const cap = smoothLathe([[1.05, 0.15], [1.3, 0.3], [1.46, 0.52], [1.42, 0.76], [1.15, 0.96], [0.7, 1.08], [0, 1.12]]);
    const flop = (g) => { // 画面右へ、くたっと寄せる
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = Math.max(0, p.getY(i) - 0.17);
        p.setX(i, p.getX(i) + k * 0.24);
        p.setY(i, p.getY(i) - k * p.getX(i) * 0.14);
      }
      g.computeVertexNormals();
      return g;
    };
    return merge([
      painted(flop(cap), '#ee6a70', { rough: 0.82 }),
      painted(lathe([[0.95, -0.03], [1.06, 0], [1.09, 0.08], [1.06, 0.17], [1, 0.2]]), '#c9414f', { rough: 0.85 }),
      painted(place(new CapsuleGeometry(0.075, 0.16, 3, 8), [0.22, 1.13, 0], [0, 0, -0.25]), '#c9414f', { rough: 0.8 }),
      ...puffyStar(0.21, '#ffe07a', { rough: 0.35, metal: 0.3, glow: 0.12 }).map((g) => place(g, [-0.86, 0.5, 1.14], [-0.1, -0.62, 0])),
    ]);
  },

  miniCrown: () => merge([
    ...crownWall(5, 0.34, 0.92, 0.1),
    painted(new TorusGeometry(1.02, 0.07, 8, 36).rotateX(Math.PI / 2).translate(0, 0.05, 0), '#ffd76a', GOLD),
    ...range(5, (i) => painted(place(ball(0.115), tipAt(i, 5, 0.97, 1.11)), ['#ff8fb8', '#8fdcff', '#b9f0b0', '#ffe48a', '#cdb2ff'][i], { rough: 0.25, glow: 0.18 })),
    ...range(5, (i) => painted(place(new OctahedronGeometry(0.1), tipAt(i + 0.5, 5, 0.22, 1.05)), '#ff7fa8', { rough: 0.2, glow: 0.18 })),
  ]),

  wizardHat: () => {
    const bent = (g) => { // 先がくるんと曲がる
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = Math.max(0, p.getY(i) - 0.9);
        p.setX(i, p.getX(i) + k * k * 0.3);
        p.setY(i, p.getY(i) - k * k * 0.13);
      }
      g.computeVertexNormals();
      return g;
    };
    const cone = [[1, 0.05], [0.97, 0.35], [0.86, 0.8], [0.68, 1.25], [0.48, 1.7], [0.28, 2.15], [0.1, 2.5], [0, 2.56]];
    const stars = [[0.42, 0.72, 0.17], [-0.5, 1.08, 0.13], [0.16, 1.32, 0.12]];
    return merge([
      painted(lathe([[0.9, -0.03], [1.55, -0.07], [1.76, 0.02], [1.72, 0.1], [1.5, 0.08], [1, 0.1]]), '#3d3a97'),
      painted(bent(lathe(cone, 28)), (x, y) => [y > 1.6 ? '#6f5fd0' : y > 0.9 ? '#5a50bd' : '#4b45ad', 1]),
      painted(lathe([[1, 0.08], [1.07, 0.1], [1.03, 0.36], [0.95, 0.38]]), '#f7c14b', GOLD),
      painted(new BoxGeometry(0.34, 0.3, 0.09).translate(0, 0.23, 1.06), '#ffe59a', GOLD),
      ...stars.flatMap(([a, y, r]) => {
        const d = 1.02 - Math.max(0, y - 0.35) * 0.36;
        return puffyStar(r, '#ffe27a', { rough: 0.35, glow: 0.3 }).map((g) => place(g, [Math.sin(a) * d + Math.max(0, y - 0.9) ** 2 * 0.3, y, Math.cos(a) * d], [-0.36, a, 0], 1.25));
      }),
      painted(place(ball(0.13), [0.83, 2.2, 0]), '#ffe27a', { rough: 0.3, glow: 0.3 }),
    ]);
  },

  /** 宇宙帽。白いドーム＋紺のツバ＋惑星のワッペン */
  spaceCap: () => {
    const bill = sheet(18, 5, (u, v) => {
      const a = (u - 0.5) * 2.1;
      const r = 1 + v * 0.78 * Math.cos((u - 0.5) * 2.5);
      return [Math.sin(a) * r, 0.1 - v * v * 0.16 - Math.sin(a) ** 2 * v * 0.12, Math.cos(a) * r];
    });
    const under = bill.clone().translate(0, -0.05, 0);
    return merge([
      painted(lathe(range(13, (i) => [1.05 * Math.cos((i / 12) * Math.PI / 2), 0.1 + 1.16 * Math.sin((i / 12) * Math.PI / 2)]), 40), '#f4f3ff', { rough: 0.42 }),
      painted(lathe([[0.97, -0.03], [1.06, 0], [1.075, 0.08], [1.05, 0.15]], 40), '#3f55b5', { rough: 0.5 }),
      painted(bill, '#4c66d4', { rough: 0.45 }),
      painted(under, '#3448a0', { rough: 0.5 }),
      ...[0, 1, 2].map((i) => painted(place(new TorusGeometry(1.05, 0.022, 5, 28, Math.PI), [0, 0.1, 0], [0, (i / 3) * Math.PI + 0.52, 0], [1, 1.105, 1]), '#ffb35c', { rough: 0.5 })),
      painted(place(ball(0.12), [0, 1.27, 0]), '#ffb35c', { rough: 0.4 }),
      painted(place(ball(0.23, 14, 10), [0, 0.56, 1.0], [0, 0, 0], [1, 1, 0.45]), '#ff9fc4', { rough: 0.35 }),
      painted(place(new TorusGeometry(0.33, 0.035, 6, 24), [0, 0.56, 1.05], [1.15, 0.25, 0]), '#ffe07a', { rough: 0.3, glow: 0.2 }),
    ]);
  },

  flowerTiara: () => {
    const blooms = ['#ff9fc0', '#fff2b8', '#b7a6ff', '#ffb98a', '#8fdcf2', '#ffc4e0', '#ffe07a', '#c9b2ff', '#ff9fc0', '#9fe8c4'];
    return merge([
      painted(new TorusGeometry(1.02, 0.075, 7, 40).rotateX(Math.PI / 2).translate(0, 0.08, 0), '#6fbf86', { rough: 0.7 }),
      ...range(10, (i) => painted(place(ball(0.17, 7, 5), tipAt(i + 0.5, 10, 0.1, 1.06), [0, ((i + 0.5) / 10) * TAU, 0.5], [1.25, 0.6, 0.35]), '#8ad69c', { rough: 0.7 })),
      ...blooms.flatMap((c, i) => {
        const size = i === 0 ? 0.36 : i % 2 ? 0.23 : 0.28;
        const turn = [-0.25, (i / 10) * TAU, 0];
        const at = tipAt(i, 10, 0.13 + (i === 0 ? 0.08 : 0), 1.09);
        const petals = range(5, (k) => place(ball(size * 0.52, 7, 5), [Math.sin((k / 5) * TAU) * size * 0.6, Math.cos((k / 5) * TAU) * size * 0.6, 0], [0, 0, 0], [1, 1, 0.45]));
        return [...petals.map((g) => painted(place(g, at, turn), c, { rough: 0.6 })),
          painted(place(ball(size * 0.36, 8, 6).translate(0, 0, size * 0.16), at, turn), i % 2 ? '#ffcf5a' : '#fff6d8', { rough: 0.5 })];
      }),
    ]);
  },

  grandCrown: () => {
    const jewels = ['#ff6f9c', '#62d2ff', '#8ff0b4', '#c79bff'];
    return merge([
      painted(lathe([[0.95, 0.1], [1.03, 0.4], [1.02, 0.75], [0.8, 1.04], [0.4, 1.17], [0, 1.2]]), '#a5377f', { rough: 0.85 }),
      ...crownWall(8, 0.5, 1.12, 0.1),
      painted(lathe([[0.95, -0.03], [1.1, 0], [1.13, 0.12], [1.1, 0.25], [1, 0.28]]), '#ffd76a', GOLD),
      ...range(8, (i) => painted(place(ball(0.09), tipAt(i, 8, 1.17, 1.13)), '#fff2c0', { rough: 0.22, glow: 0.2 })),
      ...range(8, (i) => painted(place(new OctahedronGeometry(0.12), tipAt(i + 0.5, 8, 0.4, 1.09), [0, 0, 0], [0.8, 1.2, 0.8]), jewels[i % 4], { rough: 0.15, glow: 0.28 })),
      ...range(4, (i) => painted(place(new TorusGeometry(1, 0.055, 6, 18, Math.PI / 2), [0, 0.5, 0], [0, (i / 4) * TAU, 0], [1.02, 0.95, 1.02]), '#f6bf45', GOLD)),
      ...puffyStar(0.42, '#ffe27a', { rough: 0.25, metal: 0.4, glow: 0.35 }).map((g) => g.translate(0, 1.78, 0)),
      painted(place(ball(0.16), [0, 1.45, 0]), '#ffd76a', GOLD),
    ]);
  },
};

/** ツバを頭の丸みに沿わせる。k = 帽子の半径 ÷ 頭の丸みの半径、brim = ツバの張り出しの倍率 */
export function drape(geometry, k, brim) {
  if (!k) return geometry;
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const wide = Math.hypot(p.getX(i), p.getZ(i));
    if (wide <= 1.1 || p.getY(i) > 0.2) continue;
    const r = 1.1 + (wide - 1.1) * brim;
    p.setXYZ(i, (p.getX(i) * r) / wide, p.getY(i) - k * 0.5 * (r * r - 1.21), (p.getZ(i) * r) / wide);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// --- かお。eye = { x, y, z(レンズ面), r, yaw, bridge(ブリッジの高さ), hinge: [x, z](つるの先), frame, notch } ---

/** 左右のレンズへ配る。外側ほど後ろへ回し、顔の丸みに沿わせる */
const pair = (eye, make) => [1, -1].flatMap((side) =>
  make(side).map((g) => place(g, [side * eye.x, eye.y, eye.z], [0, side * eye.yaw, 0])));
const arms = (eye, reach, paint) => [1, -1].map((side) => {
  const x = eye.x + reach * Math.cos(eye.yaw);
  const z = eye.z - reach * Math.sin(eye.yaw);
  return painted(tube([[side * x, eye.y + 0.02, z], [side * (x + eye.hinge[0]) / 2 + side * 0.012, eye.y + 0.02, (z + eye.hinge[1]) / 2 + 0.01], [side * eye.hinge[0], eye.y + 0.015, eye.hinge[1]]], 0.011, 8), paint);
});
const bridge = (eye, half, paint) =>
  painted(tube([[-half, eye.bridge - 0.012, eye.z + 0.006], [0, eye.bridge + 0.012, eye.z + 0.014], [half, eye.bridge - 0.012, eye.z + 0.006]], 0.011, 10), paint);

export const FACES = {
  roundGlasses: (eye) => merge([
    ...pair(eye, () => [
      painted(new TorusGeometry(eye.r, 0.0135, 8, 32), eye.frame, { rough: 0.38 }),
      painted(new CircleGeometry(eye.r, 24), '#dff4ff', { rough: 0.1, alpha: 0.1 }),
      painted(place(new CircleGeometry(eye.r * 0.2, 10), [-eye.r * 0.5, eye.r * 0.52, 0.002], [0, 0, 0.8], [1.7, 0.6, 1]), '#ffffff', { rough: 0.1, alpha: 0.6, glow: 0.3 }),
    ]),
    bridge(eye, Math.max(0.02, eye.x - eye.r * 0.95), eye.frame),
    ...arms(eye, eye.r, eye.frame),
  ]),

  starShades: (eye) => {
    const outer = eye.star;
    const inner = outer * 0.6;
    return merge([
      ...pair(eye, (side) => {
        // 星の谷を、くちばしのある内側下（eye.valley）へ向ける
        const turn = eye.valley === undefined ? Math.PI / 2 : side > 0 ? eye.valley : Math.PI - eye.valley;
        const ring = starPath(Shape, outer, inner, turn);
        ring.holes.push(starPath(Path, outer * 0.8, inner * 0.8, turn));
        return [
          painted(new ExtrudeGeometry(ring, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 1 }), '#ff7fb0', { rough: 0.32 }),
          painted(new ShapeGeometry(starPath(Shape, outer * 0.82, inner * 0.82, turn)).translate(0, 0, 0.008), (x, y) => [y > 0 ? '#6a4fc0' : '#ff9ad0', 1], { rough: 0.12, alpha: 0.36 }),
        ];
      }),
      bridge(eye, Math.max(0.03, eye.x - inner * 0.95), '#ff7fb0'),
      ...arms(eye, inner * 1.05, '#ff7fb0'),
    ]);
  },

  cyberVisor: (eye) => {
    const [w, zEnd] = eye.hinge;
    const h = eye.r * 0.95;
    const at = (u, v) => {
      const s = Math.max(0, (Math.abs(u) - 0.5) / 0.5);
      const x = u * (w + 0.01);
      const lift = eye.notch * Math.exp(-((x / 0.085) ** 2)); // くちばしの上をまたぐ切り欠き
      const low = eye.y - h * (1 - 0.35 * s * s) + lift;
      const high = eye.y + h * (1 - 0.25 * s * s);
      return [x, low + (high - low) * v, eye.z + 0.004 - (eye.z - zEnd) * s * s];
    };
    const edge = (v) => range(17, (i) => at(-1 + i / 8, v));
    return merge([
      painted(sheet(32, 3, (u, v) => at(u * 2 - 1, v)), (x, y) => [y > eye.y ? '#59e6ff' : '#b58cff', 1], { rough: 0.08, glow: 0.35, alpha: 0.4 }),
      painted(tube(edge(1), 0.0125, 40), '#f2f6ff', { rough: 0.3 }),
      painted(tube(edge(0), 0.0125, 40), '#4e5bd0', { rough: 0.3 }),
      ...[1, -1].map((s) => painted(place(new CylinderGeometry(h * 0.62, h * 0.62, 0.05, 16), [s * (w - 0.004), eye.y, zEnd + 0.012], [0, s * 0.9, Math.PI / 2]), '#4e5bd0', { rough: 0.35 })),
    ]);
  },
};

// --- せなか ---

const feather = (length, width, angle, paint, finish, at = [0, 0, 0]) =>
  painted(place(ball(1, 9, 6).scale(length / 2, width / 2, 0.02).translate(length / 2, 0, 0), at, [0, 0, angle]), paint, finish);

/** 片翼（+X 側）。反対側は左右反転して使う */
const wing = (rows) => () => merge(rows());

export const BACKS = {
  crystalRing: () => merge([
    painted(new TorusGeometry(1, 0.04, 8, 56).rotateX(Math.PI / 2), '#cfeaff', { rough: 0.15, glow: 0.2 }),
    ...range(6, (i) => painted(place(new OctahedronGeometry(i % 3 ? 0.085 : 0.13), tipAt(i, 6, 0, 1)), i % 3 ? '#a6ecff' : '#ffe27a', { rough: 0.12, glow: 0.25 })),
  ]),

  /** 2本で1組。色の流れる平たい帯 */
  auroraBand: () => {
    const stops = ['#7dffd0', '#7fd4ff', '#c79bff', '#ff9ed6'];
    const hue = (x, y, z) => [stops[Math.floor(((Math.atan2(z, x) / TAU + 1) % 1) * 16) % 4], 1];
    return merge([
      painted(new TorusGeometry(1, 0.055, 6, 64).scale(1, 1, 1.5).rotateX(Math.PI / 2), hue, { rough: 0.15, glow: 0.45, alpha: 0.86 }),
      ...range(4, (i) => painted(place(new IcosahedronGeometry(0.07), tipAt(i, 4, 0, 1)), '#ffffff', { rough: 0.1, glow: 0.4 })),
    ]);
  },

  miniPlanet: () => {
    const stripes = (a, b, r) => (x, y) => [Math.sin((y / r) * 5.5) > 0 ? a : b, 1];
    const planet = (r, paint, at) => painted(ball(r, 16, 12), paint, { rough: 0.5, glow: 0.08 }).translate(...at);
    return merge([
      planet(0.17, stripes('#ffb07a', '#ffd9a0', 0.17), tipAt(0.1, 3, 0.06, 1)),
      painted(place(new TorusGeometry(0.26, 0.03, 5, 28).scale(1, 1, 0.35), tipAt(0.1, 3, 0.06, 1), [1.2, 0.2, 0]), '#fff0b0', { rough: 0.3, glow: 0.2 }),
      planet(0.115, stripes('#79d6e8', '#b6f0e0', 0.115), tipAt(1.15, 3, -0.1, 1)),
      planet(0.09, stripes('#c39cff', '#e6c9ff', 0.09), tipAt(2.05, 3, 0.14, 1)),
      painted(new TorusGeometry(1, 0.009, 4, 56).rotateX(Math.PI / 2), '#ffffff', { rough: 0.3, glow: 0.35 }),
    ]);
  },

  angelWings: wing(() => [
    ...range(5, (i) => feather(0.42 - i * 0.045, 0.13, 0.95 - i * 0.33, i % 2 ? '#f3f1ff' : '#ffffff', { rough: 0.7, glow: 0.08 })),
    ...range(3, (i) => feather(0.24 - i * 0.03, 0.12, 0.72 - i * 0.42, '#fff6ea', { rough: 0.7, glow: 0.08 }, [0, 0, -0.022])),
    painted(ball(0.055, 10, 8), '#ffe7b0', { rough: 0.6 }),
  ]),

  auraWings: wing(() => [painted(new OctahedronGeometry(0.06).scale(1, 1.4, 0.7), '#ffe27a', { rough: 0.15, glow: 0.4 }), ...range(6, (i) => {
    const length = [0.62, 0.74, 0.7, 0.56, 0.4, 0.27][i];
    const blade = place(lathe([[0, 0], [0.075, length * 0.24], [0, length]], 6).scale(1, 1, 0.22), [0.02, 0, -0.006 * i], [0, 0, -0.28 - i * 0.33]);
    return painted(blade, (x, y) => {
      const d = Math.hypot(x, y) / length;
      return [d < 0.3 ? '#fff3c0' : ['#ffd88a', '#ff9fd6', '#b79bff', '#7fd8ff', '#8ff5d4', '#fff0a0'][i], 0.95 - d * 0.35];
    }, { rough: 0.2, glow: 0.55 });
  })]),

  /** cape = { top, bottom, wide: [上, 下], edge, body: [[y, 横の半径, 背中の奥行き], ...] } */
  rainbowMantle: ({ top, bottom, wide, edge, body }) => {
    const girth = (y) => {
      let i = 0;
      while (i < body.length - 2 && y < body[i + 1][0]) i++;
      const [a, b] = [body[i], body[i + 1]];
      const t = Math.min(1, Math.max(0, (a[0] - y) / (a[0] - b[0])));
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    };
    // 背中では体の丸みに沿い、体からはみ出す左右は腕・翼の可動域より後ろ（edge）を通す
    const at = (u, v) => {
      const y = top + (bottom - top) * v;
      const [hx, hz] = girth(y);
      const s = u * 2 - 1;
      const x = s * (wide[0] + (wide[1] - wide[0]) * v ** 0.75);
      const back = hz * Math.sqrt(Math.max(0, 1 - (x / hx) ** 2));
      const z = Math.hypot(Math.max(back, edge * Math.min(1, v * 4)), 0.02) + 0.02 + v * v * 0.05 + Math.sin(s * 11) * 0.018 * v;
      return [x, y - Math.cos(s * 11) * 0.015 * v, -z];
    };
    const stripe = (x, y) => {
      const v = (y - top) / (bottom - top);
      if (v > 0.955) return ['#ffe08a', 1];
      const s = x / (wide[0] + (wide[1] - wide[0]) * Math.max(0, v) ** 0.75);
      return [RAINBOW[Math.min(6, Math.max(0, Math.floor((s * 0.5 + 0.5) * 7)))], 1];
    };
    return merge([
      painted(sheet(42, 14, at), stripe, { rough: 0.62, glow: 0.06 }),
      painted(tube(range(9, (i) => at(i / 8, 0)), 0.03, 28, 8), '#fff3d8', { rough: 0.75 }),
      ...[0, 1].map((u) => painted(place(ball(0.045), at(u, 0)), '#ffd76a', GOLD)),
    ]);
  },
};
