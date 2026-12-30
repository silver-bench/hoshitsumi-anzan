// 空の段階ごとの大きな目印（惑星・神殿・水晶など）。1段階につき1メッシュ = 1ドローコールで、見えない段階のものは描かない。
import {
  BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide, Mesh, OctahedronGeometry, ShaderMaterial, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STAGE_IDS } from './palette.js';
import { ball, lathe, place } from './shapes.js';
import { damp, seeded } from './util.js';

const TAU = Math.PI * 2;
const DEPTH = -15;
const color = new Color();

/** side: -1 左端 / 0 中央 / 1 右端。画面の横幅に合わせて寄せる */
function tinted(geometry, side, paint) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) color.set(typeof paint === 'function' ? paint(p.getX(i), p.getY(i), p.getZ(i)) : paint).toArray(colors, i * 3);
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setAttribute('aSide', new BufferAttribute(new Float32Array(p.count).fill(side), 1));
  return g;
}
const range = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

const BUILD = {
  meteorBelt(rnd) {
    const colors = ['#8fa6e6', '#c3b2f2', '#f4c9a4', '#a9d6f0'];
    return range(16, (i) => {
      const side = i % 2 ? 1 : -1;
      const r = 0.22 + rnd() * 0.5;
      return tinted(place(new DodecahedronGeometry(r), [side * (rnd() * 2.6 - 1.2), -4 + i * 0.52 + rnd(), rnd() * 4 - 2], [rnd() * 3, rnd() * 3, 0], [1.25, 0.9, 1]), side, colors[i % 4]);
    });
  },
  saturnRing() {
    const bands = ['#ffd9a8', '#f7b58c', '#ffe7c4', '#ee9a94', '#ffcf9f'];
    const tilt = [0.32, 0, -0.38];
    const disc = (r0, r1, c) => tinted(place(lathe([[r0, 0.02], [r1, 0.02], [r1, -0.02], [r0, -0.02]], 72), [-0.4, 1.6, 0], tilt), 1, c);
    return [
      place(tinted(ball(2.3, 36, 24), 1, (x, y) => bands[Math.floor(y * 2.1 + 20) % 5]), [-0.4, 1.6, 0], tilt),
      disc(2.8, 3.35, '#ffe9c9'), disc(3.42, 3.95, '#f2b3b0'), disc(4.02, 4.3, '#cfa6e0'),
      tinted(ball(0.5, 16, 12).translate(-0.2, 3.2, 1), -1, '#c5b0f0'),
    ];
  },
  candyNebula() {
    const pop = (side, x, y, r, a, b) => [
      tinted(place(ball(r, 24, 18), [x, y, 0], [0, 0, 0], [1, 1, 0.45]), side, (px, py) => {
        const d = Math.hypot(px - x, py - y);
        return Math.sin(Math.atan2(py - y, px - x) * 3 + (d / r) * 7) > 0 ? a : b;
      }),
      tinted(new CylinderGeometry(0.09, 0.09, 7, 8).translate(x, y - r - 3.4, -0.1), side, '#fffaf2'),
    ];
    return [...pop(-1, 0.3, 1.4, 1.35, '#ff86b8', '#fff4f8'), ...pop(-1, -1.3, -1.2, 0.95, '#8fd9f2', '#fffbea'),
      ...pop(1, -0.2, 0.4, 1.15, '#b79bf5', '#fff4d8'), ...pop(1, 1.2, 2.6, 1.0, '#7fdcb8', '#fffaf4')];
  },
  crystalGalaxy(rnd) {
    const colors = ['#8ff0f0', '#a9c8ff', '#d6c2ff', '#c9fff0'];
    return [-1, 1].flatMap((side) => range(7, (i) => {
      const h = 3.2 + rnd() * 4.6;
      const x = (i - 3) * 0.62;
      const g = new CylinderGeometry(0.02, 0.42 + rnd() * 0.22, h, 6);
      return tinted(place(g, [x, -6.6 + h / 2 + (3 - Math.abs(i - 3)) * 0.5, rnd() * 1.6], [0, rnd() * 3, -x * 0.13]), side, colors[i % 4]);
    }));
  },
  moonTemple() {
    const stone = '#f3ecd9';
    const shade = '#cfc7de';
    const column = (side, x, y) => [
      tinted(new CylinderGeometry(0.36, 0.42, 5.6, 12).translate(x, y, 0), side, stone),
      tinted(new BoxGeometry(1.15, 0.36, 1.15).translate(x, y + 2.95, 0), side, shade),
      tinted(new BoxGeometry(1.2, 0.4, 1.2).translate(x, y - 2.95, 0), side, shade),
    ];
    return [-1, 1].flatMap((side) => [
      ...column(side, -0.95, -1.6), ...column(side, 0.95, -1.6),
      tinted(new BoxGeometry(3.6, 0.5, 1.5).translate(0, 1.8, 0), side, stone),
      tinted(place(new CylinderGeometry(0.02, 2.15, 1.15, 4, 1).rotateY(Math.PI / 4), [0, 2.62, 0], [0, 0, 0], [1.2, 1, 0.5]), side, '#e2d8ee'),
      tinted(ball(0.3, 12, 8).translate(0, 3.4, 0), side, '#ffd98a'),
      tinted(new BoxGeometry(4, 2, 2).translate(0, -5.7, 0), side, '#d9d1e6'),
    ]);
  },
  timeCorridor() {
    const gear = (side, x, y, r, c) => [
      tinted(new TorusGeometry(r, r * 0.13, 8, 40).translate(x, y, 0), side, c),
      ...range(12, (i) => tinted(new BoxGeometry(r * 0.2, r * 0.26, 0.3).translate(0, r * 1.18, 0).rotateZ((i / 12) * TAU).translate(x, y, 0), side, c)),
      ...range(4, (i) => tinted(new BoxGeometry(r * 0.09, r * 2, 0.14).rotateZ((i / 4) * Math.PI).translate(x, y, 0), side, '#fff2c4')),
      tinted(new OctahedronGeometry(r * 0.3).translate(x, y, 0.2), side, '#8ff0e4'),
    ];
    return [...gear(-1, 0.2, 1.7, 1.7, '#f2cf7c'), ...gear(-1, -0.9, -2, 1.1, '#e0a878'), ...gear(1, 0, -0.6, 1.5, '#f2cf7c'), ...gear(1, 0.6, 2.9, 1.0, '#9fd8cc')];
  },
  prismEdge(rnd) {
    const colors = ['#ffb3cf', '#ffe3a3', '#b4f2cf', '#a8dcff', '#cdb8ff'];
    return range(10, (i) => {
      const side = i % 2 ? 1 : -1;
      return tinted(place(new CylinderGeometry(0.55, 0.55, 2.4 + rnd() * 1.6, 3), [side * (rnd() * 1.8 - 0.4), -4.4 + i * 0.98, rnd() * 2], [rnd() * 0.7, rnd() * 3, side * (0.25 + rnd() * 0.6)]), side, colors[i % 5]);
    });
  },
  hoshitsumiSphere() {
    const gold = '#ffd874';
    const hoop = (r, turn, c, w = 0.075) => tinted(place(new TorusGeometry(r, w, 6, 96), [0, 0.6, 0], turn), 0, c);
    const star = range(5, (i) => tinted(new ConeGeometry(0.34, 0.8, 4).translate(0, 0.4, 0).scale(1, 1, 0.5).rotateZ((i / 5) * TAU).translate(0, 7.1, 0), 0, '#fff0b0'));
    return [
      hoop(6.1, [0, 0, 0], gold, 0.11), hoop(5.8, [1.2, 0.2, 0], '#ffe9b0'), hoop(5.8, [1.2, -0.75, 0], '#ffb8dc'), hoop(5.8, [0.35, 1.15, 0], '#b9d4ff'),
      ...range(24, (i) => tinted(new BoxGeometry(0.09, i % 2 ? 0.28 : 0.5, 0.1).translate(0, 5.75, 0).rotateZ((i / 24) * TAU).translate(0, 0.6, 0), 0, gold)),
      ...range(12, (i) => tinted(ball(0.2, 10, 8).translate(0, 6.1, 0).rotateZ(((i + 0.5) / 12) * TAU).translate(0, 0.6, 0), 0, ['#ffffff', '#ffc4e2', '#bfe6ff'][i % 3])),
      ...star,
    ];
  },
};

const vertexShader = /* glsl */ `
attribute vec3 color; attribute float aSide;
uniform float uFocus, uSpread, uTime, uShow, uReach;
varying vec3 vTint, vN;
void main() {
  vTint = color; vN = normal;
  vec3 p = position + vec3(aSide * uReach, sin(uTime * .45 + aSide * 1.4) * .16 - (1. - uShow) * 16., ${DEPTH.toFixed(1)});
  gl_Position = projectionMatrix * viewMatrix * vec4(p * uSpread + vec3(0., uFocus, 0.), 1.);
}`;
const fragmentShader = /* glsl */ `
uniform vec3 uHaze, uLit;
varying vec3 vTint, vN;
void main() {
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  float l = smoothstep(-.8, .9, dot(n, normalize(vec3(-.45, .7, .55))));
  vec3 col = vTint * mix(mix(uHaze, vec3(1.), .25), vec3(1.06), l);
  gl_FragColor = vec4(mix(col, uHaze, .2) * mix(vec3(1.), uLit, .3), 1.);
  #include <colorspace_fragment>
}`;

export function createLandmarks(now, shared) {
  const reach = { value: 5 };
  const items = Object.entries(BUILD).map(([id, build]) => {
    const parts = build(seeded(id.length * 31));
    const geometry = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    const show = { value: 0 };
    const mesh = new Mesh(geometry, new ShaderMaterial({
      vertexShader, fragmentShader, side: DoubleSide,
      uniforms: { ...shared, uReach: reach, uShow: show, uHaze: { value: now.mid }, uLit: { value: now.cloudLit } },
    }));
    mesh.frustumCulled = false;
    return { stage: STAGE_IDS.indexOf(id), mesh, show };
  });
  return {
    objects: items.map((i) => i.mesh),
    /** halfWidth: 奥行き DEPTH で見える横幅の半分（unit） */
    update(dt, halfWidth, snap) {
      reach.value = Math.max(1.6, halfWidth - 1.5);
      for (const i of items) {
        const goal = now.stage === i.stage ? 1 : 0;
        i.show.value = snap ? goal : damp(i.show.value, goal, 1.6, dt);
        i.mesh.visible = i.show.value > 0.02;
      }
    },
  };
}
