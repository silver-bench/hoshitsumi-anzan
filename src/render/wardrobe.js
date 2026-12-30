// 着せ替え。形は parts.js、色は tint.js。ここでは「どのキャラの、どこに、どう着けるか」だけを決める。
// 数値はGLBの表面をレイキャストで測った値（単位 m、Root 基準）。共通座標は使わず、キャラ × パーツごとに持つ。
import { Group, Mesh, Quaternion, Vector3 } from 'three';
import { BACKS, drape, FACES, HATS } from './parts.js';
import { createTint } from './tint.js';
import { vinyl } from './shapes.js';

const UP = new Vector3(0, 1, 0);

// hat: at = 底面の中心、up = 帽子の軸、size = [横, 高さ, 奥行き]の半径、spin = 軸まわりの向き、bend = ツバの垂れ、brim = ツバの広さ
const hat = (at, up, size, spin = 0, bend = 0, brim = 1) => ({ at, up, size: Array.isArray(size) ? size : [size, size, size], spin, bend, brim });

// ホシノコ: 頭頂の星先（y 1.456）が帽子の中に入る深さまで下げる。王冠は隠す
const STAR_UP = [-0.09, 1, 0];
// ツミロボ: 磁石の横、頭の曲面の法線に帽子の軸を合わせる。底面は曲面へ約4cm沈め、
// ツバは磁石にも目にも届かない幅へ縮めて、頭の丸みに沿わせる
const ROBO_UP = [0.72, 0.68, 0.18];
const onRobo = (size, depth, { spin = 0.25, brim = 0.3, up = ROBO_UP } = {}) => {
  const n = new Vector3(...up).normalize().multiplyScalar(depth);
  return hat([n.x, 0.85 + n.y, n.z], up, size, spin, size / 0.385, brim);
};
// トボドリ: 前を上げてかぶり、トサカの前髪だけをツバの下からのぞかせる
const BIRD_UP = [0.03, 1, -0.2];

const FIT = {
  hoshinoko: {
    hats: {
      silkHat: hat([0, 1.2, 0], STAR_UP, [0.222, 0.235, 0.243]),
      beret: hat([0, 1.215, 0], STAR_UP, [0.212, 0.262, 0.236]),
      miniCrown: hat([0, 1.285, 0], STAR_UP, [0.17, 0.205, 0.205]),
      wizardHat: hat([0, 1.2, 0], STAR_UP, [0.222, 0.225, 0.243]),
      spaceCap: hat([0, 1.205, 0], STAR_UP, [0.222, 0.25, 0.243]),
      flowerTiara: hat([0, 1.245, 0], STAR_UP, [0.192, 0.21, 0.225]),
      grandCrown: hat([0, 1.235, 0], STAR_UP, [0.198, 0.225, 0.23]),
    },
    eye: { x: 0.183, y: 0.892, z: 0.352, r: 0.118, star: 0.165, yaw: 0.12, bridge: 0.92, hinge: [0.36, 0.195], frame: '#6a4cc4', notch: 0 },
    ring: { y: 0.5, size: 0.86 },
    wing: { at: [0.13, 0.98, -0.3], size: 1.4, lift: 0.05 },
    cape: { top: 1.06, bottom: 0.17, wide: [0.36, 0.68], edge: 0.15, body: [[1.1, 0.523, 0.267], [1, 0.625, 0.289], [0.85, 0.54, 0.304], [0.7, 0.43, 0.301], [0.5, 0.421, 0.256], [0.17, 0.43, 0.2]] },
  },
  tsumirobo: {
    hats: {
      silkHat: onRobo(0.158, 0.345),
      beret: onRobo(0.142, 0.348, { up: [0.74, 0.65, 0.2] }),
      miniCrown: onRobo(0.155, 0.346),
      wizardHat: onRobo(0.158, 0.345),
      spaceCap: onRobo(0.17, 0.341, { spin: 0.75, brim: 0.6 }),
      flowerTiara: onRobo(0.17, 0.343),
      grandCrown: onRobo(0.155, 0.345),
    },
    // 黒バイザーの凹みのすぐ前。上下のふちに触れない大きさにする
    eye: { x: 0.125, y: 0.92, z: 0.345, r: 0.087, star: 0.118, yaw: 0.1, bridge: 0.94, hinge: [0.29, 0.195], frame: '#ffb23e', notch: 0 },
    ring: { y: 0.5, size: 0.84 },
    wing: { at: [0.12, 0.8, -0.355], size: 1.6, lift: -0.28 },
    cape: { top: 0.99, bottom: 0.17, wide: [0.3, 0.64], edge: 0.17, body: [[1, 0.348, 0.316], [0.9, 0.377, 0.342], [0.7, 0.392, 0.356], [0.6, 0.403, 0.365], [0.45, 0.385, 0.344], [0.3, 0.266, 0.3], [0.17, 0.26, 0.29]] },
  },
  tobodori: {
    hats: {
      silkHat: hat([0, 1.285, 0.03], BIRD_UP, [0.287, 0.3, 0.278]),
      beret: hat([0, 1.3, 0.03], BIRD_UP, [0.275, 0.36, 0.268]),
      miniCrown: hat([0, 1.335, 0.035], BIRD_UP, [0.247, 0.25, 0.232]),
      wizardHat: hat([0, 1.285, 0.03], BIRD_UP, [0.287, 0.28, 0.278]),
      spaceCap: hat([0, 1.285, 0.03], BIRD_UP, [0.285, 0.34, 0.276]),
      flowerTiara: hat([0, 1.32, 0.035], BIRD_UP, [0.258, 0.24, 0.242]),
      grandCrown: hat([0, 1.315, 0.035], BIRD_UP, [0.258, 0.3, 0.242]),
    },
    // ブリッジはくちばしの付け根の上縁（y 1.16）に載せる
    eye: { x: 0.188, y: 1.145, z: 0.378, r: 0.108, star: 0.15, yaw: 0.22, bridge: 1.176, hinge: [0.325, 0.16], frame: '#f0a92c', notch: 0.125, valley: Math.PI * 1.05 },
    ring: { y: 0.46, size: 0.86 },
    wing: { at: [0.1, 0.64, -0.3], size: 1.75, lift: -0.25 },
    cape: { top: 0.71, bottom: 0.16, wide: [0.27, 0.6], edge: 0.24, body: [[0.75, 0.3, 0.235], [0.6, 0.344, 0.278], [0.5, 0.369, 0.307], [0.42, 0.4, 0.37], [0.33, 0.4, 0.46], [0.16, 0.4, 0.47]] },
  },
};

export function createWardrobe(roots) {
  const solid = vinyl(false);
  const glass = vinyl(true);
  const people = Object.entries(roots).map(([name, root]) => {
    const tint = createTint(name, root);
    const wear = new Group();
    wear.name = 'Wear';
    root.add(wear);
    root.userData.wear = { hat: false };
    return { name, root, tint, wear, fit: FIT[name], now: {}, meshes: { hat: [], face: [], back: [] }, move: null, crown: root.getObjectByName('Crown') };
  });

  const add = (p, slot, geometry, material) => {
    const mesh = new Mesh(geometry, material);
    p.meshes[slot].push(mesh);
    p.wear.add(mesh);
    return mesh;
  };
  const clear = (p, slot) => {
    for (const g of new Set(p.meshes[slot].map((m) => m.geometry))) g.dispose();
    for (const m of p.meshes[slot]) m.removeFromParent();
    p.meshes[slot] = [];
  };

  const put = {
    color: (p, id) => p.tint(id),
    hat(p, id) {
      const f = p.fit.hats[id];
      if (p.crown) p.crown.visible = !f;
      p.root.userData.wear.hat = !!f;
      if (!f) return;
      const mesh = add(p, 'hat', drape(HATS[id](), f.bend, f.brim), solid);
      mesh.position.set(...f.at);
      mesh.quaternion.setFromUnitVectors(UP, new Vector3(...f.up).normalize())
        .multiply(new Quaternion().setFromAxisAngle(UP, f.spin));
      mesh.scale.set(...f.size);
    },
    face(p, id) {
      if (FACES[id]) add(p, 'face', FACES[id](p.fit.eye), glass);
    },
    back(p, id) {
      p.move = null;
      const { ring, wing, cape } = p.fit;
      const around = (geometry, material, tilt, speed, size = 1) => {
        const mesh = add(p, 'back', geometry, material);
        mesh.position.y = ring.y;
        mesh.scale.setScalar(ring.size * size);
        const lean = new Quaternion().setFromAxisAngle(new Vector3(tilt[0], 0, tilt[1]).normalize(), Math.hypot(...tilt));
        const turn = new Quaternion();
        return (t) => mesh.quaternion.copy(lean).multiply(turn.setFromAxisAngle(UP, t * speed));
      };
      if (id === 'crystalRing') p.move = around(BACKS.crystalRing(), solid, [0.2, 0.13], 0.7);
      else if (id === 'miniPlanet') p.move = around(BACKS.miniPlanet(), solid, [0.16, -0.1], 0.8, 0.96);
      else if (id === 'doubleAuroraRing') {
        const band = BACKS.auroraBand();
        const a = around(band, glass, [0.26, 0.3], 0.9);
        const b = around(band, glass, [0.26, -0.3], -0.7, 0.92);
        p.move = (t) => { a(t); b(t); };
      } else if (id === 'angelWings' || id === 'auraWings') {
        const aura = id === 'auraWings';
        const geometry = BACKS[id]();
        const pair = [1, -1].map((side) => {
          const mesh = add(p, 'back', geometry, aura ? glass : solid);
          mesh.position.set(side * wing.at[0], wing.at[1], wing.at[2]);
          mesh.scale.set(side * wing.size, wing.size, wing.size);
          return [mesh, side];
        });
        // 外側は必ず後ろへ開く（手・翼の可動域に入らない）
        p.move = (t) => {
          const beat = Math.sin(t * (aura ? 1.6 : 3.2));
          for (const [mesh, side] of pair) mesh.rotation.set(0, side * (0.24 + 0.14 * beat), side * (wing.lift + 0.05 * beat));
        };
      } else if (id === 'rainbowMantle') {
        const mesh = add(p, 'back', BACKS.rainbowMantle(cape).translate(0, -cape.top, 0), solid);
        mesh.position.y = cape.top;
        p.move = (t) => { mesh.rotation.x = 0.05 + 0.045 * Math.sin(t * 1.7); }; // 後ろへだけ揺れる
      }
    },
  };

  return {
    /** outfit[キャラ] = { color, hat, face, back }。変わった枠だけ作り直し、古い形は破棄する */
    set(outfit) {
      for (const p of people) {
        for (const [slot, id] of Object.entries(outfit[p.name])) {
          if (p.now[slot] === id) continue;
          p.now[slot] = id;
          if (slot !== 'color') clear(p, slot);
          put[slot](p, id);
        }
      }
    },
    update(time) {
      for (const p of people) if (p.root.visible) p.move?.(time);
    },
  };
}
