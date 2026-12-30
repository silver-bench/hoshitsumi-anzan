// 紙吹雪と花火の星、クリスタル魔法陣、光の帯、光の筋（ビーム・流星の尾）、足元の影。すべて最初に作って使い回す。
import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, OctahedronGeometry, PlaneGeometry, Quaternion, ShaderMaterial, Vector2, Vector3, Euler,
} from 'three';
import { ramp } from './util.js';

const MAX = 260;
const COLORS = ['#ffd35a', '#ff8fc0', '#7be0ff', '#a9f0c8', '#c3a6ff', '#ffffff'].map((c) => new Color(c));

const circleFragment = /* glsl */ `
uniform float uTime, uLife; varying vec2 vUv;
const float TAU = 6.28318;
float line(float d, float w) { return smoothstep(w, w * .35, abs(d)); }
float poly(vec2 p, float n, float r) { // 正n角形の線
  float a = atan(p.y, p.x), s = TAU / n;
  return cos(floor(.5 + a / s) * s - a) * length(p) - r;
}
mat2 rot(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
void main() {
  vec2 p = vUv * 2. - 1.;
  float open = smoothstep(0., .22, uLife), r = length(p) / max(open, .01);
  p /= max(open, .01);
  float t = uTime * .8, a = atan(p.y, p.x);
  float m = line(r - .95, .022) + line(r - .8, .014) + line(r - .36, .014);
  m += line(poly(rot(t) * p, 3., .4), .018) + line(poly(rot(t + 3.14159) * p, 3., .4), .018);
  m += line(poly(rot(-t * .6) * p, 5., .28), .014);
  m += smoothstep(.35, .5, sin(a * 24. - t * 3.)) * step(.835, r) * step(r, .915) * .9;
  m += smoothstep(.05, .02, length(rot(-floor(.5 + (a - t) / (TAU / 6.)) * TAU / 6. - t) * p - vec2(.8, 0.))) ;
  float fill = smoothstep(1., .2, r) * .28;
  vec3 hue = .7 + .3 * cos(TAU * (a / TAU + uTime * .25 + r * .4 + vec3(0., .33, .67)));
  vec3 col = mix(pow(hue, vec3(1.6)), vec3(1.), clamp(m, 0., 1.) * .6);
  float fade = smoothstep(1., .78, uLife) * step(r, 1.);
  gl_FragColor = vec4(col, clamp(m + fill, 0., 1.) * fade);
  #include <colorspace_fragment>
}`;

const ribbonFragment = /* glsl */ `
uniform float uTime, uLife; varying vec2 vUv;
void main() {
  float head = uLife * 1.9;
  float body = smoothstep(head, head - .06, vUv.x) * smoothstep(head - .95, head - .5, vUv.x);
  float edge = smoothstep(0., .3, vUv.y) * smoothstep(1., .7, vUv.y);
  vec3 hue = .7 + .3 * cos(6.28318 * (vUv.x * 1.6 - uTime * .5 + vec3(0., .33, .67)));
  vec3 col = mix(pow(hue, vec3(1.8)), vec3(1.), smoothstep(.25, 0., abs(vUv.y - .5)) * .7);
  gl_FragColor = vec4(col, body * edge * .85);
  #include <colorspace_fragment>
}`;
const beamFragment = /* glsl */ `
uniform float uTime, uK, uHue; varying vec2 vUv;
void main() {
  float flow = .5 + .5 * sin((uHue > .5 ? 1. - vUv.y : vUv.y) * 34. - uTime * 22.);
  vec3 comet = mix(vec3(1., .55, .75), vec3(1., .95, .7), vUv.y);
  vec3 col = uHue > .5 ? mix(vec3(1., .74, .3), vec3(1., .97, .8), flow) : comet;
  float fade = uHue > .5 ? .3 + .3 * flow : pow(vUv.y, 1.4) * .75;
  gl_FragColor = vec4(col, fade * uK * smoothstep(0., .06, vUv.y));
  #include <colorspace_fragment>
}`;
// 円筒の両端を、毎フレーム渡される2点と半径に合わせる
const beamVertex = /* glsl */ `
uniform vec3 uFrom, uTo; uniform vec2 uRadius; varying vec2 vUv;
void main() {
  vUv = uv; // uv.y: 1 = from 側
  vec3 d = normalize(uTo - uFrom), s = normalize(cross(d, vec3(.13, .21, 1.))), u = cross(s, d);
  float t = 1. - uv.y;
  vec3 p = mix(uFrom, uTo, t) + (s * position.x + u * position.z) * mix(uRadius.x, uRadius.y, t);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const uvVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

function ribbonGeometry() {
  const n = 120;
  const position = [];
  const uv = [];
  const index = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const a = u * Math.PI * 4.4 + 0.6;
    const r = 1.75 + 1.25 * Math.sin(u * Math.PI);
    for (const side of [0, 1]) {
      position.push(Math.cos(a) * r, -1.6 + u * 5 + side * 0.3 * Math.sin(u * Math.PI) , Math.sin(a) * r);
      uv.push(u, side);
    }
    if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

export function createEffects() {
  const uniforms = { uTime: { value: 0 }, uLife: { value: 1 } };
  const glow = (fragmentShader) =>
    new ShaderMaterial({ vertexShader: uvVertex, fragmentShader, uniforms, transparent: true, depthWrite: false, side: DoubleSide });
  const plane = new PlaneGeometry(2, 2);
  const circleMaterial = glow(circleFragment);
  const floor = new Mesh(plane, circleMaterial); // 足元の魔法陣
  floor.rotation.x = -Math.PI / 2;
  floor.scale.setScalar(2.9);
  const halo = new Mesh(plane, circleMaterial); // 背後の魔法陣
  halo.scale.setScalar(2.35);
  const ribbon = new Mesh(ribbonGeometry(), glow(ribbonFragment));
  floor.renderOrder = 3;
  halo.renderOrder = 0;
  ribbon.renderOrder = 4;
  const magic = [floor, halo, ribbon];

  const beam = new Mesh(new CylinderGeometry(1, 1, 1, 20, 1, true), new ShaderMaterial({
    vertexShader: beamVertex, fragmentShader: beamFragment, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: {
      uTime: uniforms.uTime, uK: { value: 0 }, uHue: { value: 0 },
      uFrom: { value: new Vector3() }, uTo: { value: new Vector3(0, 1, 0) }, uRadius: { value: new Vector2(1, 1) },
    },
  }));
  beam.frustumCulled = false;
  beam.renderOrder = 4;
  beam.visible = false;

  const shadow = new Mesh(plane, new ShaderMaterial({
    vertexShader: uvVertex, transparent: true, depthWrite: false,
    uniforms: { uAlpha: { value: 0 } },
    fragmentShader: `uniform float uAlpha; varying vec2 vUv;
void main() { gl_FragColor = vec4(.16, .12, .35, smoothstep(1., .1, length(vUv * 2. - 1.)) * uAlpha); }`,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(0.62, 0.45, 1);
  shadow.renderOrder = 3;

  const confetti = new InstancedMesh(new OctahedronGeometry(0.075), new MeshBasicMaterial({ toneMapped: false }), MAX);
  confetti.instanceMatrix.setUsage(DynamicDrawUsage);
  confetti.frustumCulled = false;
  confetti.count = 0;
  confetti.visible = false;
  for (let i = 0; i < MAX; i++) confetti.setColorAt(i, COLORS[i % COLORS.length]);

  const bits = [];
  let life = Infinity;
  const m = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const s = new Vector3();
  const LENGTH = 2.6;
  const spawn = (origin, velocity, extra) => {
    if (bits.length >= MAX) return;
    bits.push({ p: new Vector3(...origin), v: velocity, spin: Math.random() * 9, t: 0, life: 0.9 + Math.random() * 0.9, size: 0.6 + Math.random() * 0.9, gravity: 5.2, drag: 1.1, ...extra });
  };

  return {
    objects: [...magic, beam, shadow, confetti],
    burst(origin, count, power) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = power * (0.45 + Math.random() * 0.75);
        spawn(origin, new Vector3(Math.cos(a) * v, v * (0.5 + Math.random() * 0.9), Math.sin(a) * v * 0.7));
      }
    },
    /** 水平に広がる星の輪 */
    ring(origin, count, speed) {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        spawn(origin, new Vector3(Math.cos(a) * speed, 0.35, Math.sin(a) * speed), { gravity: 0.6, drag: 1.8, life: 0.8, size: 0.95 });
      }
    },
    /** 球状に開く花火 */
    firework(origin, seed) {
      const n = 34;
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n;
        const r = Math.sqrt(1 - y * y);
        const a = i * 2.4 + seed;
        spawn(origin, new Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(i % 2 ? 3.6 : 2.5), { gravity: 1.1, drag: 1.9, life: 1.15 + (i % 3) * 0.12, size: 1.15 });
      }
    },
    /** 光の筋。null で消す */
    beam(b) {
      beam.visible = !!b;
      if (!b) return;
      const u = beam.material.uniforms;
      u.uFrom.value.set(...b.from);
      u.uTo.value.set(...b.to);
      u.uRadius.value.set(b.r0, b.r1);
      u.uK.value = b.k;
      u.uHue.value = b.hue;
    },
    celebrate(top) {
      life = 0;
      floor.position.set(0, top + 0.06, 0);
      halo.position.set(0, top + 1.35, -1.7);
      ribbon.position.set(0, top, 0);
    },
    clear() {
      life = Infinity;
      bits.length = 0;
      beam.visible = false;
    },
    /** コンパイル用に一度だけ全部表示する */
    warm(on) {
      for (const o of [...magic, beam]) o.visible = on;
      confetti.visible = on;
    },
    update(dt, time, top, starFeet) {
      life += dt;
      const active = life < LENGTH;
      uniforms.uTime.value = time;
      uniforms.uLife.value = active ? life / LENGTH : 1;
      for (const o of magic) o.visible = active;

      shadow.visible = starFeet !== null;
      if (shadow.visible) {
        shadow.position.set(0, top + 0.012, 0);
        shadow.material.uniforms.uAlpha.value = 0.34 * (1 - ramp(starFeet - top, 0.05, 1.4));
      }

      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.t += dt;
        if (b.t >= b.life) {
          bits.splice(i, 1);
          continue;
        }
        b.v.y -= b.gravity * dt;
        b.v.multiplyScalar(Math.exp(-b.drag * dt));
        b.p.addScaledVector(b.v, dt);
      }
      confetti.count = bits.length;
      confetti.visible = bits.length > 0;
      bits.forEach((b, i) => {
        const k = b.size * (1 - ramp(b.t / b.life, 0.6, 1)) * ramp(b.t, 0, 0.08);
        m.compose(b.p, q.setFromEuler(e.set(b.t * b.spin, b.t * b.spin * 0.7, 0)), s.set(k, k * 1.5, k));
        confetti.setMatrixAt(i, m);
      });
      if (bits.length) confetti.instanceMatrix.needsUpdate = true;
    },
  };
}
