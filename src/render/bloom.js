// 花咲バースト: 塔の頂上に咲く光の花（背後と足元の2枚）と、舞い続ける花びら・星。
// 粒の動きは頂点シェーダーで計算し、毎フレームの転送をしない。最初に作って使い回す。
import {
  Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Shape, ShapeGeometry,
} from 'three';
import { damp, seeded } from './util.js';

const PETALS = 64;
const STARS = 34;
const PETAL_COLORS = ['#ffa9cf', '#ffc9e2', '#ff8dbd', '#ffe3f0', '#d9b8ff'];
const STAR_COLORS = ['#ffd45c', '#fff0a8', '#8fe4ff', '#a9f0c8'];

const flowerFragment = /* glsl */ `
uniform float uTime, uOpen, uPulse, uSpin; varying vec2 vUv;
const float TAU = 6.28318;
float edge(float a, float inner) { return mix(inner, .93, pow(abs(cos(a * 2.5)), .55)); }
void main() {
  vec2 p = vUv * 2. - 1.;
  float r = length(p) / max(uOpen * (.9 + .1 * uPulse), .01), a = atan(p.y, p.x) + uTime * uSpin;
  float e1 = edge(a, .4), e2 = edge(a + TAU / 10., .4) * .68;
  float outer = smoothstep(e1, e1 - .03, r), inner = smoothstep(e2, e2 - .03, r);
  float rim = outer * smoothstep(e1 - .08, e1 - .03, r) + inner * smoothstep(e2 - .07, e2 - .03, r);
  vec3 col = mix(vec3(1., .62, .8), vec3(1., .2, .5), smoothstep(.25, .9, r));
  col = mix(col, vec3(1., .5, .72), inner * .8);
  col = mix(col, vec3(1., .82, .3), smoothstep(.3, .12, r));
  col = mix(col, vec3(1.), clamp(rim, 0., 1.) * .85 + uPulse * .25);
  float rays = smoothstep(1., .55, r) * (.2 + .16 * sin(a * 20. + uTime * 2.));
  float alpha = max(outer * .74, rays) + rim * .25;
  gl_FragColor = vec4(col, clamp(alpha, 0., .95) * smoothstep(0., .25, uOpen));
  #include <colorspace_fragment>
}`;
const flowerVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

const driftVertex = /* glsl */ `
attribute vec4 aSeed; attribute vec3 aColor;
uniform float uTime, uAmount, uY, uWide; varying vec3 vColor;
void main() {
  const float H = 10.;
  float t = uTime + aSeed.w * 40.;
  float fall = uTime * (.8 + .8 * aSeed.z);
  // カメラが昇っても、粒は空間にとどまって見える
  vec3 c = vec3((aSeed.x * 2. - 1.) * uWide + sin(t * 1.3) * .4, uY + mod(aSeed.y * H - fall - uY, H) - H * .5, mix(-3., 1.5, aSeed.w));
  float a = t * (1.2 + aSeed.z), b = t * 1.9;
  vec3 p = position * (.11 + .1 * aSeed.z) * smoothstep(aSeed.x * .5, aSeed.x * .5 + .5, uAmount);
  p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy;
  p.xz = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.xz;
  vColor = aColor * (.86 + .14 * sin(b));
  gl_Position = projectionMatrix * viewMatrix * vec4(c + p, 1.);
}`;
const driftFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.);
  #include <colorspace_fragment>
}`;

function petalShape() {
  const s = new Shape(); // 先が割れた桜の花びら
  s.moveTo(0, -1);
  s.bezierCurveTo(0.95, -0.4, 0.85, 0.65, 0.32, 1);
  s.lineTo(0, 0.68);
  s.lineTo(-0.32, 1);
  s.bezierCurveTo(-0.85, 0.65, -0.95, -0.4, 0, -1);
  return new ShapeGeometry(s, 4);
}
function starShape() {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.45 : 1;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(0, 1);
  }
  return new ShapeGeometry(s, 1);
}

export function createBloom() {
  const uTime = { value: 0 };
  const uOpen = { value: 0 };
  const uPulse = { value: 0 };
  const plane = new PlaneGeometry(2, 2);
  const flower = (spin, order) => {
    const mesh = new Mesh(plane, new ShaderMaterial({
      vertexShader: flowerVertex, fragmentShader: flowerFragment, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { uTime, uOpen, uPulse, uSpin: { value: spin } },
    }));
    mesh.renderOrder = order;
    return mesh;
  };
  const back = flower(0.25, 0);
  back.scale.setScalar(2.1);
  const floor = flower(-0.35, 3);
  floor.rotation.x = -Math.PI / 2;
  floor.scale.setScalar(2.5);

  const driftMaterial = new ShaderMaterial({
    vertexShader: driftVertex, fragmentShader: driftFragment, side: DoubleSide,
    uniforms: { uTime, uAmount: { value: 0 }, uY: { value: 0 }, uWide: { value: 4 } },
  });
  const rng = seeded(58);
  const drift = (geometry, count, colors) => {
    const seeds = new Float32Array(count * 4).map(() => rng());
    const tint = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) new Color(colors[i % colors.length]).toArray(tint, i * 3);
    geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    geometry.setAttribute('aColor', new InstancedBufferAttribute(tint, 3));
    const mesh = new InstancedMesh(geometry, driftMaterial, count);
    const m = new Matrix4();
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, m);
    mesh.frustumCulled = false;
    return mesh;
  };
  const drifts = [drift(petalShape(), PETALS, PETAL_COLORS), drift(starShape(), STARS, STAR_COLORS)];
  const objects = [back, floor, ...drifts];
  for (const o of objects) o.visible = false;
  let on = false;

  return {
    objects,
    set(next) {
      on = next;
    },
    /** 正解のたびに花をふくらませる */
    pulse() {
      if (on) uPulse.value = 1;
    },
    clear() {
      on = false;
      uOpen.value = driftMaterial.uniforms.uAmount.value = 0;
    },
    warm(visible) {
      for (const o of objects) o.visible = visible;
    },
    update(dt, time, top, y, halfWidth) {
      uTime.value = time;
      uOpen.value = damp(uOpen.value, on ? 1 : 0, on ? 7 : 4, dt);
      uPulse.value = damp(uPulse.value, 0, 7, dt);
      const amount = driftMaterial.uniforms.uAmount;
      amount.value = damp(amount.value, on ? 1 : 0, on ? 4 : 2.2, dt);
      driftMaterial.uniforms.uY.value = y;
      driftMaterial.uniforms.uWide.value = halfWidth;
      back.visible = floor.visible = uOpen.value > 0.02;
      for (const d of drifts) d.visible = amount.value > 0.02;
      back.position.set(0, top + 0.95, -1.5);
      floor.position.set(0, top + 0.05, 0);
    },
  };
}
