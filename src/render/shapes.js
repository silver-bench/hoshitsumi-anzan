// 着せ替えパーツの形づくりに使う小道具。1パーツ = 頂点カラー付きの1メッシュにまとめ、描画を1回で済ませる。
import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Euler, Float32BufferAttribute, LatheGeometry,
  Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, SplineCurve, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const color = new Color();

/**
 * 色と質感を頂点に焼き込む。paint は色、または (x, y, z) => [色, 不透明度]。
 * rough: 粗さ / metal: 金属感 / glow: 自発光 / alpha: 不透明度
 */
export function painted(geometry, paint, { rough = 0.58, metal = 0, glow = 0, alpha = 1 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  const { position } = g.attributes;
  const colors = new Float32Array(position.count * 4);
  const finish = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const [c, a] = typeof paint === 'function' ? paint(position.getX(i), position.getY(i), position.getZ(i)) : [paint, 1];
    color.set(c).toArray(colors, i * 4);
    colors[i * 4 + 3] = (a ?? 1) * alpha;
    finish.set([rough, metal, glow], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(colors, 4));
  g.setAttribute('aFinish', new BufferAttribute(finish, 3));
  return g;
}

export const GOLD = { rough: 0.32, metal: 0.55, glow: 0.12 };

/** 位置・回転・拡大をまとめて掛ける */
export function place(geometry, at = [0, 0, 0], turn = [0, 0, 0], size = 1) {
  const s = Array.isArray(size) ? size : [size, size, size];
  return geometry.applyMatrix4(new Matrix4().compose(
    new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...s),
  ));
}

export const lathe = (points, segments = 32) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), segments);
/** 少ない点を滑らかな断面にして回す */
export const smoothLathe = (points, steps = 22, segments = 40) =>
  new LatheGeometry(new SplineCurve(points.map(([x, y]) => new Vector2(Math.max(0, x), y))).getPoints(steps), segments);
export const ball = (r, w = 12, h = 8) => new SphereGeometry(r, w, h);
export const tube = (points, r, segments = 20, sides = 6, closed = false) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), closed), segments, r, sides, closed);

/** (u, v) 0〜1 → [x, y, z] の曲面 */
export function sheet(nu, nv, at) {
  const position = [];
  const index = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      position.push(...at(i / nu, j / nv));
      if (i < nu && j < nv) {
        const a = j * (nu + 1) + i;
        index.push(a, a + nu + 1, a + 1, a + 1, a + nu + 1, a + nu + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function merge(parts) {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** 頂点の質感（aFinish）を読むソフビ調の素材。全パーツで2つだけ（不透明 / 半透明）を共有する */
export function vinyl(transparent) {
  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, transparent });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFinish; varying vec3 vFinish;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = aFinish;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinish;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
roughnessFactor = vFinish.x; metalnessFactor = vFinish.y; totalEmissiveRadiance += vColor.rgb * vFinish.z;`);
  };
  material.customProgramCacheKey = () => `hoshitsumi-vinyl-${transparent}`;
  return material;
}
