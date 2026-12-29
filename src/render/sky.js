// 背景（全画面1枚）、もこもこ雲、漂うクリスタル。いずれも1ドローコール。
import {
  BufferGeometry, Float32BufferAttribute, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, OctahedronGeometry, ShaderMaterial, Vector4,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from './util.js';

const skyVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 1., 1.); }`;

const skyFragment = /* glsl */ `
uniform vec3 uTop, uMid, uLow;
uniform float uTime, uAspect, uDrift, uSun, uAurora, uGalaxy;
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
  col = mix(col, vec3(1., .96, .82), uSun * (.75 * smoothstep(.5, 0., d) + .25 * smoothstep(.095, .085, d)));
  if (uAurora > .01) {
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      float base = .5 + f * .13 + .07 * sin(p.x * (2.2 + f) + uTime * .16 + f * 2.) + .03 * sin(p.x * 6. - uTime * .22 + f);
      float h = vUv.y - base;
      float curtain = smoothstep(0., .035, h) * exp(-max(h, 0.) * 6.);
      curtain *= .7 + .3 * sin(p.x * 26. + sin(p.x * 7. + uTime * .3) * 3. + f);
      vec3 hue = mix(vec3(.35, 1., .74), vec3(1., .5, .85), clamp(h * 4. + f * .2, 0., 1.));
      col = mix(col, hue, curtain * .55 * uAurora);
    }
  }
  if (uGalaxy > .01) {
    vec2 q = p + vec2(0., uDrift);
    float band = p.x * .55 + (vUv.y - .62);
    float n = noise(q * 3.) * .6 + noise(q * 7. + 4.) * .4;
    float milky = exp(-pow(band * 3.4 + (n - .5) * .9, 2.)) * (.45 + .75 * n);
    col = mix(col, vec3(.98, .8, 1.), milky * .55 * uGalaxy);
    float s = stars(q, 16., .09) + stars(q + 5., 30., .13) * (.4 + milky);
    col += vec3(1., .95, .86) * s * uGalaxy;
  }
  col += (hash(gl_FragCoord.xy) - .5) / 255.;
  gl_FragColor = vec4(col, 1.);
  #include <colorspace_fragment>
}`;

const FIELD = 34; // 雲とクリスタルを縦に循環させる幅

const driftGlsl = /* glsl */ `
uniform float uFocus, uSpread, uTime;
vec3 driftCenter(vec3 c) {
  float y = mod(c.y - uFocus / uSpread + ${(FIELD / 2).toFixed(1)}, ${FIELD.toFixed(1)}) - ${(FIELD / 2).toFixed(1)};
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
      uSun: { value: 0 }, uAurora: { value: 0 }, uGalaxy: { value: 0 },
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
      ...shared,
      uAmount: { value: 0 }, uPerch: { value: new Vector4(0, 0, 0, 0) },
      uLit: { value: now.cloudLit }, uShade: { value: now.cloudShade }, uHaze: { value: now.mid },
    },
  });
  const clouds = new Mesh(instanced(mergeVertices(puffBase), cloudItems(rnd)), cloudMaterial);

  const crystalItems = Array.from({ length: 34 }, (_, i) => ({
    center: [(i % 2 ? 1 : -1) * (2.8 + rnd() * 9), (i / 34) * FIELD, -3 - rnd() * 14],
    puff: [rnd(), rnd(), (rnd() - 0.5) * 0.9, 0.1 + rnd() * 0.24],
    kind: [0, rnd() * 0.8],
  }));
  const crystalMaterial = new ShaderMaterial({
    vertexShader: crystalVertex,
    fragmentShader: crystalFragment,
    uniforms: { ...shared, uAmount: { value: 0 }, uLit: { value: now.cloudLit } },
  });
  const crystals = new Mesh(instanced(new OctahedronGeometry(1), crystalItems), crystalMaterial);

  for (const m of [sky, clouds, crystals]) m.frustumCulled = false;

  return {
    objects: [sky, clouds, crystals],
    perch: cloudMaterial.uniforms.uPerch.value,
    update({ time, focus, spread, aspect }) {
      shared.uTime.value = time;
      shared.uFocus.value = focus;
      shared.uSpread.value = spread;
      const u = skyMaterial.uniforms;
      u.uAspect.value = aspect;
      u.uDrift.value = (focus * 0.02) % 50;
      u.uSun.value = now.sun;
      u.uAurora.value = now.aurora;
      u.uGalaxy.value = now.galaxy;
      cloudMaterial.uniforms.uAmount.value = now.clouds;
      crystalMaterial.uniforms.uAmount.value = now.crystals;
      crystals.visible = now.crystals > 0.01;
    },
  };
}
