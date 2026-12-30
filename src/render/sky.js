// 背景（全画面1枚）、もこもこ雲、漂うクリスタル、キャンディ玉。いずれも1ドローコール。段階ごとの目印は landmarks.js。
import {
  BufferGeometry, Float32BufferAttribute, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, OctahedronGeometry, ShaderMaterial, Vector4,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLandmarks } from './landmarks.js';
import { PATTERNS } from './palette.js';
import { seeded } from './util.js';

const skyVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 1., 1.); }`;

const skyFragment = /* glsl */ `
uniform vec3 uTop, uMid, uLow;
uniform float uTime, uAspect, uDrift;
uniform float ${PATTERNS.map((k) => `u_${k}`).join(', ')}; // 模様の量 0〜1
varying vec2 vUv;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float stars(vec2 p, float scale, float size) {
  vec2 g = p * scale, id = floor(g);
  float h = hash(id);
  vec2 c = vec2(hash(id + 7.1), hash(id + 3.7)) * .6 + .2;
  float tw = .65 + .35 * sin(uTime * (1. + h * 2.) + h * 40.);
  return step(.72, h) * smoothstep(size, 0., length(fract(g) - c)) * tw;
}
void main() {
  vec2 p = vec2((vUv.x - .5) * uAspect, vUv.y);
  vec3 col = mix(uLow, uMid, smoothstep(0., .5, vUv.y));
  col = mix(col, uTop, smoothstep(.42, 1.05, vUv.y));
  float d = length(p - vec2(-.3 * uAspect, .3));
  col = mix(col, vec3(1., .96, .82), u_sun * (.75 * smoothstep(.5, 0., d) + .25 * smoothstep(.095, .085, d)));
  if (u_aurora > .01) {
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      float base = .5 + f * .13 + .07 * sin(p.x * (2.2 + f) + uTime * .16 + f * 2.) + .03 * sin(p.x * 6. - uTime * .22 + f);
      float h = vUv.y - base;
      float curtain = smoothstep(0., .035, h) * exp(-max(h, 0.) * 6.);
      curtain *= .7 + .3 * sin(p.x * 26. + sin(p.x * 7. + uTime * .3) * 3. + f);
      vec3 hue = mix(vec3(.35, 1., .74), vec3(1., .5, .85), clamp(h * 4. + f * .2, 0., 1.));
      col = mix(col, hue, curtain * .55 * u_aurora);
    }
  }
  if (u_galaxy > .01) {
    vec2 q = p + vec2(0., uDrift);
    float band = p.x * .55 + (vUv.y - .62);
    float n = noise(q * 3.) * .6 + noise(q * 7. + 4.) * .4;
    float milky = exp(-pow(band * 3.4 + (n - .5) * .9, 2.)) * (.45 + .75 * n);
    col = mix(col, vec3(.98, .8, 1.), milky * .55 * u_galaxy);
    float s = stars(q, 16., .09) + stars(q + 5., 30., .13) * (.4 + milky);
    col += vec3(1., .95, .86) * s * u_galaxy;
  }
  float W = uAspect * .5; // 画面の左右の端
  if (u_meteor > .01) {          // ながれぼし
    for (int i = 0; i < 6; i++) {
      float f = float(i), t = uTime * (.16 + .035 * f) + f * .37, k = floor(t); t -= k;
      vec2 a = vec2((hash(vec2(k, f)) * 1.5 - .35) * uAspect, 1.05 - hash(vec2(f, k)) * .35);
      vec2 dir = normalize(vec2(-1., -.62)), q = p - a - dir * t * 1.7;
      float along = dot(q, -dir), off = abs(dot(q, vec2(-dir.y, dir.x)));
      float tail = smoothstep(.34, 0., along) * step(0., along) * smoothstep(.0055, 0., off * (1. + along * 2.));
      col += vec3(1., .95, .8) * (tail + .00006 / (dot(q, q) + .00005)) * u_meteor;
    }
  }
  if (u_nebula > .01) {          // わたあめのような渦
    vec2 q = p * 2.4 + vec2(uTime * .02, uDrift);
    q += vec2(noise(q * 1.3 + uTime * .05), noise(q * 1.3 + 9.)) * 1.5;
    float n = noise(q * 1.4), m = noise(q * 2.6 + 4.);
    vec3 candy = mix(vec3(1., .42, .7), vec3(.45, .8, 1.), smoothstep(.3, .72, n));
    candy = mix(candy, vec3(1., .93, .7), smoothstep(.55, .85, m));
    col = mix(col, candy, smoothstep(.25, .7, n * .6 + m * .5) * .55 * u_nebula);
  }
  if (u_spiral > .01) {          // 渦巻き銀河
    vec2 q = (p - vec2(0., .6)) * mat2(.92, .38, -.38, .92); q.y *= 1.9;
    float r = length(q) + .02, a = atan(q.y, q.x);
    float arm = pow(.5 + .5 * sin(a * 2. - log(r) * 4.6 - uTime * .16), 1.6) * (.6 + .6 * noise(q * 14.));
    col += (vec3(.45, .95, 1.) * arm * exp(-r * 2.6) + vec3(1., .92, .8) * exp(-r * 11.)) * .75 * u_spiral;
  }
  if (u_warp > .01) {            // 虹のトンネル
    vec2 q = p - vec2(0., .5); float r = length(q) + .001, a = atan(q.y, q.x) / 6.28318;
    vec3 hue = .72 + .28 * cos(6.28318 * (a * 2. - log(r) * .35 - uTime * .12 + vec3(0., .33, .67)));
    float id = floor((a + .5) * 72.), h = hash(vec2(id, 3.));
    float streak = smoothstep(.62, 1., fract(h * 7. - log(r) * .55 + uTime * (.35 + h * .4))) * step(.45, h) * smoothstep(.06, .4, r);
    float ring = pow(.5 + .5 * sin(log(r) * 9. - uTime * 2.2), 6.);
    col = mix(col, hue, (.6 + .15 * ring) * u_warp);
    col = mix(col, vec3(1.), clamp(streak * .55 + ring * .14 + smoothstep(.22, 0., r) * .8, 0., 1.) * u_warp);
  }
  if (u_moon > .01) {            // 大きな満月
    vec2 q = p - vec2(.42 * W, .66); float r = length(q);
    float disc = smoothstep(.303, .297, r);
    float crater = 0.;
    for (int i = 0; i < 9; i++) {
      float f = float(i), a = f * 2.4, k = .035 + .045 * hash(vec2(f, 2.));
      crater = max(crater, smoothstep(k, k - .012, length(q - vec2(cos(a), sin(a)) * .085 * sqrt(f + .3))));
    }
    crater *= .55;
    vec3 face = mix(vec3(1., .96, .8), vec3(.86, .8, .82), crater);
    col += vec3(1., .92, .68) * exp(-max(r - .3, 0.) * 7.) * .5 * (1. - disc) * u_moon;
    col = mix(col, face, disc * .96 * u_moon);
  }
  if (u_hole > .01) {            // 夢色のブラックホール
    vec2 q = (p - vec2(0., .56)) * mat2(.96, .28, -.28, .96); float r = length(q);
    vec2 e = q * vec2(1., 3.1); float er = length(e), a = atan(e.y, e.x);
    float swirl = .55 + .45 * sin(a * 3. - log(er + .05) * 8. + uTime * .9 + noise(e * 9.) * 2.);
    float disk = smoothstep(.2, .3, er) * exp(-max(er - .3, 0.) * 3.6) * swirl;
    vec3 hue = mix(vec3(1., .86, .6), mix(vec3(1., .45, .75), vec3(.5, .62, 1.), smoothstep(.45, .95, er)), smoothstep(.26, .55, er));
    col = mix(col, vec3(.07, .03, .17), smoothstep(.19, .165, r) * u_hole);
    col += vec3(1., .78, .9) * exp(-abs(r - .19) * 55.) * .9 * u_hole;
    col = mix(col, hue, clamp(disk * 1.25, 0., .95) * (1. - smoothstep(.02, .06, q.y) * smoothstep(.19, .17, r)) * u_hole);
  }
  if (u_corridor > .01) {        // 奥へ続く時計の回廊
    vec2 q = p - vec2(0., .52); float a = atan(q.y, q.x), r = length(q);
    float hex = r * cos(mod(a + .5236, 1.0472) - .5236) + .001;
    float z = .42 / hex + uTime * .22, wall = smoothstep(.02, .3, hex);
    float frame = smoothstep(.16, .04, abs(fract(z) - .5));
    float tick = smoothstep(.1, .03, abs(fract(a / 6.28318 * 12.) - .5)) * step(.5, fract(z * 2.));
    vec3 tone = mix(vec3(.55, 1., .92), vec3(1., .88, .55), hash(vec2(floor(z), 2.)));
    col = mix(col, tone, (frame * .5 + tick * .3) * wall * u_corridor);
    col = mix(col, vec3(1., .98, .86), smoothstep(.26, 0., r) * .8 * u_corridor);
  }
  if (u_prism > .01) {           // 分光した光の帯
    float s = p.x * .8 + vUv.y * .62 + uTime * .012;
    for (int i = 0; i < 3; i++) {
      float f = float(i), x = (fract(s * .7 + f * .37) - .5) * 5.;
      vec3 hue = clamp(vec3(1.5 - abs(x * 3. + 1.4), 1.5 - abs(x * 3.), 1.5 - abs(x * 3. - 1.4)), 0., 1.);
      float band = smoothstep(1., .55, abs(x));
      col = mix(col, .45 + .55 * hue, band * (.4 - f * .08) * u_prism);
    }
    float facet = noise(floor(vec2(p.x * 5. + vUv.y * 3., vUv.y * 5. - p.x * 3.)));
    col = mix(col, vec3(1.), facet * .16 * u_prism);
  }
  if (u_sphere > .01) {          // 天球: 光のすじ・大きなきらめき・星座の輪
    vec2 q = p - vec2(0., .52); float r = length(q), a = atan(q.y, q.x);
    col += vec3(1., .82, .5) * (exp(-r * 3.2) * .5 + pow(.5 + .5 * sin(a * 14. + uTime * .12), 5.) * exp(-r * 2.2) * .22) * u_sphere;
    for (int i = 0; i < 7; i++) {
      float f = float(i); vec2 s = abs(p - vec2((hash(vec2(f, 1.)) - .5) * uAspect, .3 + .68 * hash(vec2(f, 5.))));
      float tw = .5 + .5 * sin(uTime * (1.2 + f * .17) + f * 2.);
      col += vec3(1., .96, .85) * smoothstep(.055, 0., sqrt(s.x) * sqrt(s.y) * 5. + (s.x + s.y) * .8) * tw * u_sphere;
    }
  }
  col += (hash(gl_FragCoord.xy) - .5) / 255.;
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

const FIELD = 34; // 雲とクリスタルを縦に循環させる幅

const driftGlsl = /* glsl */ `
uniform float uFocus, uSpread, uTime, uDrop;
vec3 driftCenter(vec3 c) {
  float y = mod(c.y - uDrop - uFocus / uSpread + ${(FIELD / 2).toFixed(1)}, ${FIELD.toFixed(1)}) - ${(FIELD / 2).toFixed(1)};
  return vec3(c.x + sin(uTime * .07 + c.z) * .8, y, c.z) * uSpread + vec3(0., uFocus, 0.);
}
// 循環の継ぎ目で急に現れないよう、上下の端では小さくする
float edgeScale(float y) { return smoothstep(${(FIELD / 2).toFixed(1)}, ${(FIELD / 2 - 3).toFixed(1)}, abs(y - uFocus) / uSpread); }`;

const cloudVertex = /* glsl */ `
attribute vec3 aCenter; attribute vec4 aPuff; attribute vec2 aKind;
uniform float uAmount; uniform vec4 uPerch;
varying vec3 vN; varying float vFar;
${driftGlsl}
void main() {
  vec3 c; float k = 1.; float s = 1.; vFar = 0.;
  if (aKind.x < .5) {        // 空を漂う雲
    c = driftCenter(aCenter);
    k = smoothstep(aKind.y, aKind.y + .2, uAmount) * edgeScale(c.y); s = uSpread;
    vFar = clamp(-aCenter.z / 30., 0., 1.) * .55;
  } else if (aKind.x < 1.5) { // タワーの土台
    c = aCenter; s = mix(1., uSpread, .5);
  } else {                    // トボドリの足元
    c = uPerch.xyz; k = uPerch.w;
  }
  vN = normal;
  vec3 local = (aPuff.xyz + position * aPuff.w * vec3(1., .86, 1.)) * k * s;
  gl_Position = projectionMatrix * viewMatrix * vec4(c + local, 1.);
}`;

const cloudFragment = /* glsl */ `
uniform vec3 uLit, uShade, uHaze;
varying vec3 vN; varying float vFar;
void main() {
  vec3 n = normalize(vN);
  float l = smoothstep(-.75, .8, n.y * .85 + n.x * -.25 + n.z * .3);
  vec3 col = mix(mix(uShade, uLit, l), uHaze, vFar);
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

const crystalVertex = /* glsl */ `
attribute vec3 aCenter; attribute vec4 aPuff; attribute vec2 aKind;
uniform float uAmount;
varying vec3 vWorld; varying float vSeed;
${driftGlsl}
void main() {
  vec3 c = driftCenter(aCenter);
  float k = smoothstep(aKind.y, aKind.y + .2, uAmount) * edgeScale(c.y) * aPuff.w * uSpread;
  float a = uTime * (.2 + aPuff.x * .3) + aPuff.y * 6.28;
  vec3 p = position * vec3(1., 1.8, 1.);
  p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
  p.xy = mat2(cos(aPuff.z), sin(aPuff.z), -sin(aPuff.z), cos(aPuff.z)) * p.xy;
  vWorld = p; vSeed = aPuff.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(c + p * k, 1.);
}`;

const crystalFragment = /* glsl */ `
uniform vec3 uLit;
varying vec3 vWorld; varying float vSeed;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 tint = .72 + .28 * cos(6.28 * (vSeed + vec3(0., .33, .67)));
  float l = .55 + .45 * dot(n, normalize(vec3(-.4, .7, .6)));
  vec3 col = mix(tint * .75, vec3(1.), pow(l, 2.)) * mix(vec3(1.), uLit, .4);
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

const orbVertex = crystalVertex.replace('position * vec3(1., 1.8, 1.)', 'position');
const orbFragment = /* glsl */ `
varying vec3 vWorld; varying float vSeed;
void main() {
  vec3 n = normalize(vWorld);
  vec3 tint = .8 + .2 * cos(6.28 * (vSeed + vec3(0., .33, .67)));
  float stripe = smoothstep(-.12, .12, sin(atan(n.y, n.x) * 3. + n.z * 5.));
  float l = .72 + .28 * dot(n, normalize(vec3(-.4, .7, .6)));
  vec3 col = mix(pow(tint, vec3(2.4)), vec3(1., .98, .95), stripe) * l + pow(max(dot(n, normalize(vec3(-.35, .6, .7))), 0.), 40.) * .6;
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

function instanced(base, items) {
  const g = new InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  if (base.attributes.normal) g.setAttribute('normal', base.attributes.normal);
  const put = (name, size, pick) =>
    g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(items.flatMap(pick)), size));
  put('aCenter', 3, (i) => i.center);
  put('aPuff', 4, (i) => i.puff);
  put('aKind', 2, (i) => i.kind);
  g.instanceCount = items.length;
  return g;
}

function cloudItems(rnd) {
  const items = [];
  const cluster = (center, size, kind, count) => {
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
      const r = size * (0.62 - 0.3 * u * u + rnd() * 0.14);
      items.push({ center, puff: [u * size * 1.35, r * 0.55 + rnd() * size * 0.16, (rnd() - 0.5) * size * 0.6, r], kind });
    }
  };
  for (let i = 0; i < 13; i++) {
    const side = i % 2 ? 1 : -1;
    const z = -9 - rnd() * 17;
    cluster([side * (1.5 + rnd() * (6 - z * 0.35)), (i / 13) * FIELD, z], 1.1 + rnd() * 1.5, [0, (i * 0.37) % 0.8], 5);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    items.push({ center: [0, 0, 0], puff: [Math.cos(a) * 1.6, -0.98, Math.sin(a) * 1.3, 0.85 + rnd() * 0.3], kind: [1, 0] });
  }
  items.push({ center: [0, 0, 0], puff: [0, -1.25, 0, 1.45], kind: [1, 0] });
  for (const [x, y, z, r] of [[-0.42, -0.24, 0, 0.3], [0, -0.27, 0.05, 0.4], [0.44, -0.25, 0, 0.31], [0.1, -0.24, 0.34, 0.27], [-0.2, -0.25, -0.25, 0.3]]) {
    items.push({ center: [0, 0, 0], puff: [x, y, z, r], kind: [2, 0] });
  }
  return items;
}

export function createSky(look) {
  const rnd = seeded(7);
  const { now } = look;
  const shared = { uTime: { value: 0 }, uFocus: { value: 0 }, uSpread: { value: 1 } };
  const still = { value: 0 };
  const drop = { value: 0 };
  const patterns = Object.fromEntries(PATTERNS.map((k) => [`u_${k}`, { value: 0 }]));

  const skyGeometry = new BufferGeometry();
  skyGeometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const skyMaterial = new ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTime: shared.uTime,
      uTop: { value: now.top }, uMid: { value: now.mid }, uLow: { value: now.low },
      uAspect: { value: 1 }, uDrift: { value: 0 },
      ...patterns,
    },
  });
  const sky = new Mesh(skyGeometry, skyMaterial);
  sky.renderOrder = -10;

  const puffBase = new IcosahedronGeometry(1, 3);
  puffBase.deleteAttribute('uv');
  const cloudMaterial = new ShaderMaterial({
    vertexShader: cloudVertex,
    fragmentShader: cloudFragment,
    uniforms: {
      ...shared, uDrop: still,
      uAmount: { value: 0 }, uPerch: { value: new Vector4(0, 0, 0, 0) },
      uLit: { value: now.cloudLit }, uShade: { value: now.cloudShade }, uHaze: { value: now.mid },
    },
  });
  const clouds = new Mesh(instanced(mergeVertices(puffBase), cloudItems(rnd)), cloudMaterial);

  // 35個目からは、量が1を超える「宝石のあめ」などの段階だけに出る
  const crystalItems = Array.from({ length: 130 }, (_, i) => ({
    center: [(i % 2 ? 1 : -1) * ((i < 34 ? 2.8 : 0.8) + rnd() * 9), ((i / 34) % 1) * FIELD, i < 34 ? -3 - rnd() * 14 : -5 - rnd() * 12],
    puff: [rnd(), rnd(), (rnd() - 0.5) * 0.9, 0.1 + rnd() * 0.24],
    kind: [0, rnd() * 0.8 + (i < 34 ? 0 : 1)],
  }));
  const crystalMaterial = new ShaderMaterial({
    vertexShader: crystalVertex,
    fragmentShader: crystalFragment,
    uniforms: { ...shared, uDrop: drop, uAmount: { value: 0 }, uLit: { value: now.cloudLit } },
  });
  const crystals = new Mesh(instanced(new OctahedronGeometry(1), crystalItems), crystalMaterial);

  const orbItems = Array.from({ length: 16 }, (_, i) => ({
    center: [(i % 2 ? 1 : -1) * (2.6 + rnd() * 7), (i / 16) * FIELD, -4 - rnd() * 11],
    puff: [rnd(), rnd(), rnd() * 0.8, 0.16 + rnd() * 0.24],
    kind: [0, rnd() * 0.8],
  }));
  const orbs = new Mesh(instanced(new IcosahedronGeometry(1, 3), orbItems), new ShaderMaterial({
    vertexShader: orbVertex, fragmentShader: orbFragment, uniforms: { ...shared, uDrop: still, uAmount: { value: 0 } },
  }));
  const landmarks = createLandmarks(now, shared);

  for (const m of [sky, clouds, crystals, orbs]) m.frustumCulled = false;

  return {
    objects: [sky, clouds, crystals, orbs, ...landmarks.objects],
    perch: cloudMaterial.uniforms.uPerch.value,
    /** halfWidth: 目印の奥行きで見える横幅の半分（unit） */
    update({ dt, time, focus, spread, aspect, halfWidth, snap }) {
      // 落下の速さが変わっても飛ばないよう、進んだ距離を積算する
      drop.value = (drop.value + dt * 4.2 * now.fall) % FIELD;
      landmarks.update(dt, halfWidth, snap);
      orbs.visible = now.orbs > 0.01;
      orbs.material.uniforms.uAmount.value = now.orbs;
      shared.uTime.value = time;
      shared.uFocus.value = focus;
      shared.uSpread.value = spread;
      const u = skyMaterial.uniforms;
      u.uAspect.value = aspect;
      u.uDrift.value = (focus * 0.02) % 50;
      for (const k of PATTERNS) patterns[`u_${k}`].value = now[k];
      cloudMaterial.uniforms.uAmount.value = now.clouds;
      crystalMaterial.uniforms.uAmount.value = now.crystals;
      crystals.visible = now.crystals > 0.01;
    },
  };
}
