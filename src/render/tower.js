// クリスタルの塔。1ブロック = 高さ1 unit。描くのは注目位置の前後だけ。
import {
  BackSide, Color, DynamicDrawUsage, ExtrudeGeometry, FrontSide, InstancedBufferAttribute,
  InstancedMesh, LatheGeometry, Matrix4, Quaternion, ShaderMaterial, Shape, Vector2, Vector3,
} from 'three';
import { BLOCK_TINTS } from './palette.js';
import { createSpring, ramp, lerp } from './util.js';

const WINDOW = 36; // 通常時に描く、現在位置の前後の段数
const CAPACITY = 176; // 展望時も含めた描画上限（超える分は数段を1個にまとめる）
const RARITY_CODE = { glass: 0, crystal: 1, aurora: 2, galaxy: 3 };
const UP = new Vector3(0, 1, 0);
const POP_TIME = 0.15; // スピード計算で、その場にふくらんで積まれる秒数
/** 0→1。少し行き過ぎて戻る */
const popOut = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** 角を落とした星形のガラスブロック */
function starGeometry() {
  const shape = new Shape();
  const n = 10;
  const at = (i) => {
    const r = i % 2 ? 0.8 : 1.14;
    const a = (i / n) * Math.PI * 2 + Math.PI / 2;
    return new Vector2(Math.cos(a) * r, Math.sin(a) * r);
  };
  for (let i = 0; i < n; i++) {
    const p = at(i);
    if (i % 2) {
      shape.lineTo(p.x, p.y);
      continue;
    }
    const a = p.clone().lerp(at(i + n - 1), 0.28);
    const b = p.clone().lerp(at(i + 1), 0.28);
    if (i === 0) shape.moveTo(a.x, a.y);
    else shape.lineTo(a.x, a.y);
    shape.lineTo(b.x, b.y);
  }
  shape.closePath();
  const bevel = 0.09;
  const g = new ExtrudeGeometry(shape, { depth: 0.98 - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g; // インデックスなし = 面ごとの法線
}

/** 5連続ごとのレアブロック。宝石カットで輪郭から変える */
function gemGeometry() {
  const profile = [[0, 0], [0.82, 0], [1.3, 0.45], [1.3, 0.55], [0.98, 0.98], [0, 0.98]].map(([x, y]) => new Vector2(x, y));
  const g = new LatheGeometry(profile, 8).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

const vertexShader = /* glsl */ `
attribute vec3 aTint; attribute vec3 aInfo; // レア度, 乱数, 不透明度
varying vec3 vWorld, vNormalW, vLocal, vTint; varying vec3 vInfo;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
  vWorld = w.xyz; vLocal = position; vTint = aTint; vInfo = aInfo;
  vNormalW = normalize(mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const fragmentShader = /* glsl */ `
uniform float uTime, uBack; uniform vec3 uSkyTop, uSkyLow;
varying vec3 vWorld, vNormalW, vLocal, vTint, vInfo;
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 rainbow(float h) { return .68 + .32 * cos(6.28318 * (h + vec3(0., .33, .67))); }
float sparkle(vec3 p, float scale, float cut) {
  vec3 id = floor(p * scale); float h = hash(id);
  float d = length(fract(p * scale) - .5);
  return step(cut, h) * smoothstep(.42, .05, d) * (.55 + .45 * sin(uTime * 2.5 + h * 60.));
}
void main() {
  vec3 N = normalize(vNormalW) * (uBack > .5 ? -1. : 1.);
  vec3 V = normalize(cameraPosition - vWorld);
  float nv = abs(dot(N, V));
  float fres = pow(1. - nv, 2.2);
  vec3 R = reflect(-V, N);
  vec3 env = mix(uSkyLow, uSkyTop, smoothstep(-.6, .8, R.y));
  float softbox = smoothstep(.55, .75, dot(R, normalize(vec3(-.55, .55, .65))));
  float glint = pow(max(dot(R, normalize(vec3(.6, .7, .4))), 0.), 60.);
  float facet = .5 + .5 * dot(N, normalize(vec3(-.35, .8, .5)));
  vec3 tint = vTint; float body = .62; float extra = 0.; vec3 glow = vec3(0.);

  if (vInfo.x > 2.5) {            // 銀河: 星を閉じ込めた藍色
    vec3 deep = mix(vec3(.09, .07, .34), vec3(.5, .16, .62), smoothstep(-.7, .9, sin(vLocal.x * 2.4 + vLocal.y * 3. + uTime * .35 + vInfo.y * 6.)));
    tint = deep; body = .86;
    glow = vec3(1., .93, .75) * (sparkle(vLocal + vInfo.y, 6., .72) + .7 * sparkle(vLocal + 3., 11., .8));
    extra = .16;
  } else if (vInfo.x > 1.5) {     // オーロラ: 色が流れる
    tint = rainbow(vLocal.y * .55 + atan(vLocal.z, vLocal.x) * .16 + uTime * .13 + vInfo.y);
    tint = pow(tint, vec3(2.2)); body = .66; glow = tint * .22; extra = .22;
  } else if (vInfo.x > .5) {      // クリスタル: 白く鋭い輝き
    tint = mix(vec3(.42, .86, 1.), vec3(1.), pow(facet, 2.)); body = .56;
    glow = vec3(sparkle(vLocal + vInfo.y, 5., .8)); extra = .3;
  }
  vec3 col = pow(tint, vec3(1.35)) * (.72 + .5 * facet) + glow;
  col = mix(col, env, .1 + .3 * fres);
  col = mix(col, vec3(1.), clamp(fres * .55 + softbox * .45 + glint + extra * pow(facet, 4.), 0., .92));
  // 角のハイライト（上下の縁）
  float rim = smoothstep(.09, .0, min(vLocal.y, .98 - vLocal.y)) * (1. - abs(N.y));
  col = mix(col, vec3(1.), rim * .6);
  float a = clamp(body + fres * .4 + softbox * .25 + glint, 0., .96);
  if (uBack > .5) { a *= .55; col = mix(col, tint, .4); }
  gl_FragColor = vec4(col, a * vInfo.z);
  #include <colorspace_fragment>
}`;

export function createTower(look) {
  const uniforms = { uTime: { value: 0 }, uSkyTop: { value: look.now.top }, uSkyLow: { value: look.now.cloudLit } };
  const material = (back) =>
    new ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, side: back ? BackSide : FrontSide, depthWrite: !back,
      uniforms: { ...uniforms, uBack: { value: back ? 1 : 0 } },
    });
  const backMaterial = material(true);
  const frontMaterial = material(false);

  const makePair = (geometry) => {
    const tint = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(DynamicDrawUsage);
    const info = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aTint', tint);
    geometry.setAttribute('aInfo', info);
    const back = new InstancedMesh(geometry, backMaterial, CAPACITY);
    const front = new InstancedMesh(geometry, frontMaterial, CAPACITY);
    front.instanceMatrix.setUsage(DynamicDrawUsage);
    back.instanceMatrix = front.instanceMatrix;
    back.renderOrder = 1;
    front.renderOrder = 2;
    back.frustumCulled = front.frustumCulled = false;
    return { back, front, tint, info, count: 0 };
  };
  const stars = makePair(starGeometry());
  const gems = makePair(gemGeometry());
  const pairs = [stars, gems];

  let blocks = [];
  let dirty = true;
  let last = { focus: NaN, span: 0, widen: 1 };
  let flight = null; // 運搬中の最後の1個 { t, from }
  let pop = 1; // 即着地の進み。1 = 完了
  const bounce = createSpring(210, 9);

  const m = new Matrix4();
  const q = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3();
  const white = new Color('#ffffff');
  const tint = new Color();

  const push = (pair, code, seed, alpha) => {
    const i = pair.count++;
    m.toArray(pair.front.instanceMatrix.array, i * 16);
    tint.toArray(pair.tint.array, i * 3);
    pair.info.setXYZ(i, code, seed, alpha);
  };

  const landed = () => blocks.length - (flight ? 1 : 0);

  function rebuild({ focus, span, widen, overview }) {
    for (const p of pairs) p.count = 0;
    const total = landed();
    const half = overview ? span / 2 + 2 : WINDOW;
    const group = Math.max(1, Math.ceil((half * 2) / (CAPACITY - 6)));
    const first = Math.max(0, Math.floor((focus - half) / group) * group);
    const end = Math.min(total, Math.ceil(focus + half));
    for (let i = first; i < end; i += group) {
      const size = Math.min(group, total - i);
      let code = 0;
      for (let j = i; j < i + size; j++) code = Math.max(code, RARITY_CODE[blocks[j].rarity]);
      // 上の3段は積んだ衝撃でぷるんと縮む
      const depth = total - 1 - i;
      const squash = group === 1 && depth < 3 ? bounce.value * [1, 0.45, 0.18][depth] : 0;
      const below = group === 1 && depth < 2 ? bounce.value * (depth === 0 ? 0.63 : 0.18) : 0;
      pos.set(0, i + below, 0);
      const grow = pop < 1 && depth === 0 && group === 1 ? popOut(pop) : 1;
      const wide = widen * (1 - squash * 0.55) * lerp(0.6, 1, grow);
      scl.set(wide, Math.max(0.001, size * (1 + squash) * grow), wide);
      m.compose(pos, q.setFromAxisAngle(UP, (i / group) * 0.21), scl);
      tint.copy(BLOCK_TINTS[(i / group) % BLOCK_TINTS.length]).lerp(white, 0.06);
      const fade = overview ? 1 : 1 - ramp(Math.abs(i - focus), WINDOW * 0.55, WINDOW - 1);
      push(code ? gems : stars, code, (i * 0.618) % 1, fade);
    }
    if (flight && blocks.length) {
      const i = blocks.length - 1;
      const u = ramp(flight.t, 0.26, 0.72);
      const grow = ramp(flight.t, 0.02, 0.24);
      pos.set(lerp(flight.from.x, 0, u), lerp(flight.from.y, i, u * u) + Math.sin(u * Math.PI) * 0.3, lerp(flight.from.z, 0, u));
      const s = lerp(0.36, 1, u) * grow;
      m.compose(pos, q.setFromAxisAngle(UP, i * 0.21 + (1 - u) * 2.4), scl.setScalar(Math.max(s, 0.001)));
      tint.copy(BLOCK_TINTS[i % BLOCK_TINTS.length]);
      const code = RARITY_CODE[blocks[i].rarity];
      push(code ? gems : stars, code, (i * 0.618) % 1, 1);
    }
    for (const p of pairs) {
      p.front.count = p.back.count = p.count;
      p.front.visible = p.back.visible = p.count > 0;
      p.front.instanceMatrix.needsUpdate = p.tint.needsUpdate = p.info.needsUpdate = true;
    }
  }

  return {
    objects: pairs.flatMap((p) => [p.back, p.front]),
    get height() {
      return blocks.length;
    },
    /** 積み上がった面の高さ（バネの沈み込み込み） */
    get top() {
      return landed() + bounce.value * 1.63 - (pop < 1 ? 1 - popOut(pop) : 0);
    },
    get flying() {
      return flight !== null;
    },
    /** すぐに反映（読込・スロット切替）。運搬中なら打ち切る */
    set(tower) {
      blocks = tower;
      flight = null;
      pop = 1;
      bounce.value = bounce.velocity = 0;
      dirty = true;
    },
    /** 運ばずに、その場ですぐ積む。前の1個の途中でも続けて呼べる */
    pop(tower) {
      blocks = tower;
      flight = null;
      pop = 0;
      bounce.velocity = -2;
      dirty = true;
    },
    /** 最後の1個を from から運んで積む */
    deliver(tower, from) {
      blocks = tower;
      flight = { t: 0, from };
      pop = 1;
      dirty = true;
    },
    /** 着地の衝撃だけを与える */
    bump() {
      bounce.velocity = -3.1;
    },
    /** 戻り値: このフレームで積み終えたら true */
    update(dt, time, view) {
      uniforms.uTime.value = time;
      let done = false;
      if (pop < 1) {
        pop = Math.min(1, pop + dt / POP_TIME);
        dirty = true;
      }
      if (flight) {
        flight.t += dt;
        dirty = true;
        if (flight.t >= 0.72) {
          flight = null;
          bounce.value = 0;
          bounce.velocity = -3.1;
          done = true;
        }
      }
      if (bounce.value !== 0 || bounce.velocity !== 0) {
        bounce.update(dt);
        if (Math.abs(bounce.value) < 0.0005 && Math.abs(bounce.velocity) < 0.005) bounce.value = bounce.velocity = 0;
        dirty = true;
      }
      if (dirty || Math.abs(view.focus - last.focus) > 0.02 || view.span !== last.span || view.widen !== last.widen || view.overview !== last.overview) {
        rebuild(view);
        last = { ...view };
        dirty = false;
      }
      return done;
    },
  };
}
