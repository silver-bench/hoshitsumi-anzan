// 着せ替え: 色変え（色相の回転）・帽子・リング。3体で形状を共有する。
import {
  BufferAttribute, Color, ConeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  OctahedronGeometry, TorusGeometry, Vector2,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// hue: 色相の回転量（1 = 1周）。hat: 頭のパーツを避けた位置と傾き
const FIT = {
  hoshinoko: { hue: 0.27, hat: { at: [-0.005, 1.375, 0.01], tilt: [0, 0, 0.12], size: 0.86 }, ring: [0.5, 0.86], tone: '#ff9ccb' },
  // 磁石が頭頂にあるので、画面右の側頭部へ小さく斜めに載せる
  tsumirobo: { hue: 0.33, hat: { at: [0.262, 1.105, 0.03], tilt: [0.08, 0, -0.86], size: 0.5 }, ring: [0.5, 0.84], tone: '#8fd3ff' },
  // トサカを山の部分にすっぽり収め、前髪だけのぞかせる
  tobodori: { hue: 0.3, hat: { at: [0, 1.4, -0.03], tilt: [-0.1, 0, -0.06], size: 1.06 }, ring: [0.46, 0.86], tone: '#ffd36b' },
};

function painted(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  const c = new Color(color);
  const data = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < data.length; i += 3) c.toArray(data, i);
  g.setAttribute('color', new BufferAttribute(data, 3));
  return g;
}
const lathe = (points, segments = 28) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), segments);

function hatGeometry() {
  const parts = [
    // つば
    painted(lathe([[0, -0.01], [0.4, -0.015], [0.435, 0.005], [0.43, 0.03], [0.4, 0.04], [0.27, 0.035]]), '#7a6be0'),
    // 山
    painted(lathe([[0.27, 0.03], [0.265, 0.2], [0.285, 0.36], [0.27, 0.39], [0.2, 0.405], [0, 0.41]]), '#8f80f2'),
    // 帯
    painted(lathe([[0.27, 0.035], [0.29, 0.045], [0.288, 0.115], [0.268, 0.125]]), '#ffd25e'),
  ];
  // 正面の星（5枚の小さな円すい）
  for (let i = 0; i < 5; i++) {
    const cone = new ConeGeometry(0.036, 0.075, 4);
    cone.translate(0, 0.045, 0);
    cone.scale(1, 1, 0.5);
    cone.rotateZ((i / 5) * Math.PI * 2);
    cone.translate(0, 0.21, 0.275);
    parts.push(painted(cone, '#fff0a8'));
  }
  return mergeGeometries(parts);
}

function ringGeometry() {
  const parts = [painted(new TorusGeometry(1, 0.045, 8, 56), '#ffffff')];
  for (let i = 0; i < 6; i++) {
    const gem = new OctahedronGeometry(i % 3 === 0 ? 0.13 : 0.085);
    const a = (i / 6) * Math.PI * 2;
    gem.translate(Math.cos(a), Math.sin(a), 0);
    parts.push(painted(gem, i % 3 === 0 ? '#ffe27a' : '#bdf3ff'));
  }
  const g = mergeGeometries(parts);
  g.rotateX(Math.PI / 2);
  return g;
}

/** 肌の色だけ色相を回す。白黒の目と、赤〜オレンジ（チーク・くちばし等）は変えない */
function tintable(material, uniform) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHue = uniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uHue;
vec3 rotateHue(vec3 c, float turn) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn;
  if (d < .004) return c;
  float h = mx == c.r ? mod((c.g - c.b) / d, 6.) : mx == c.g ? (c.b - c.r) / d + 2. : (c.r - c.g) / d + 4.;
  h /= 6.;
  float keep = max(smoothstep(.115, .075, h), smoothstep(.93, .96, h));
  vec3 k = clamp(abs(mod((h + turn) * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.);
  return mix(mn + d * k, c, keep);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
if (uHue > .001) diffuseColor.rgb = rotateHue(diffuseColor.rgb, uHue);`);
  };
  material.customProgramCacheKey = () => 'hoshitsumi-tint';
  return material;
}

export function createWardrobe(roots) {
  const hatGeo = hatGeometry();
  const ringGeo = ringGeometry();
  const hatMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  const worn = {};

  for (const [name, root] of Object.entries(roots)) {
    const fit = FIT[name];
    const hue = { value: 0 };
    let clay = null;
    root.traverse((o) => {
      if (!o.isMesh) return;
      clay ??= tintable(o.material.clone(), hue);
      // 王冠と磁石は色変えの対象外。磁石は光らせるので単独の素材にする
      o.material = o.name === 'Crown' || o.name === 'Magnet' ? o.material.clone() : clay;
    });

    const hat = new Mesh(hatGeo, hatMaterial);
    hat.name = 'Hat';
    hat.position.set(...fit.hat.at);
    hat.rotation.set(...fit.hat.tilt);
    hat.scale.setScalar(fit.hat.size);

    const ring = new Group();
    const band = new Mesh(ringGeo, new MeshStandardMaterial({
      vertexColors: true, color: fit.tone, roughness: 0.18, metalness: 0.15, flatShading: true,
      emissive: fit.tone, emissiveIntensity: 0.22,
    }));
    ring.position.y = fit.ring[0];
    ring.rotation.set(0.2, 0, 0.13);
    band.scale.setScalar(fit.ring[1]);
    ring.add(band);
    hat.visible = ring.visible = false;
    root.add(hat, ring);
    worn[name] = { hue, turn: fit.hue, hat, ring, band, crown: root.getObjectByName('Crown') };
  }

  return {
    set(equipped) {
      for (const [name, w] of Object.entries(worn)) {
        const on = equipped[name] ?? {};
        w.hue.value = on.color ? w.turn : 0;
        w.hat.visible = !!on.hat;
        w.ring.visible = !!on.ring;
        if (w.crown) w.crown.visible = !on.hat;
      }
    },
    update(time) {
      for (const w of Object.values(worn)) if (w.ring.visible) w.band.rotation.y = time * 0.7;
    },
  };
}
