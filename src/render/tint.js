// カラー5種。GLBの1マテリアルを onBeforeCompile で拡張し、肌の2色（主色・差し色）だけを塗り替える。
// 元の色から外れた部分（くつ下・手袋・お腹）は自動で残し、目と絆創膏は位置で守り、チークは新しい肌の上に塗り直す。
import { Color, Vector2, Vector3, Vector4 } from 'three';

// skin: 元の [主色, 差し色]。blush: チークとみなす赤みの範囲。bib: 胴体でお腹の色を残す高さの上限。
// eye: 眼球の中心と半径。patch: 絆創膏の [x, y, 半長, 半幅]（傾き約42°）。寸法はGLBの実測値
const SOURCE = {
  hoshinoko: { skin: ['#f6e58b', '#cab8e2'], eye: [0.183, 0.892, 0.23, 0.112], patch: [0.247, 0.5, 0.13, 0.049], sock: 0.237, blush: [1.24, 1.75], bib: 0 },
  tsumirobo: { skin: ['#efe7d4', '#9cbaa2'], eye: [0.125, 0.915, 0.235, 0.087], patch: [0.28, 0.742, 0.1, 0.037], sock: -1, blush: [1.1, 1.5], bib: 0 },
  tobodori: { skin: ['#a7bae2', '#bface4'], eye: [0.184, 1.138, 0.246, 0.102], patch: [9, 9, 0, 0], sock: -1, blush: [0.95, 1.9], bib: 0.8 },
};
/** 色変えしないパーツ（目・くちばし・マフラーなど、キャラの目印） */
const FIXED = new Set(['Crown', 'Magnet', 'Pupil_L', 'Pupil_R', 'Beak', 'Scarf', 'Foot_L', 'Foot_R']);

// [主色, 足元側の主色, 差し色]。gloss: 粗さの倍率、stars: 星くず、pearl: 真珠の虹色
const PAINTS = {
  pastel: {
    gloss: 1, stars: 0, pearl: 0,
    hoshinoko: ['#ffc6dc', '#ffb4d4', '#a6d8ff'], tsumirobo: ['#e4daff', '#dccfff', '#ffbfda'], tobodori: ['#bdecd9', '#a9e2d6', '#ffd3a6'],
  },
  mintSoda: {
    gloss: 0.8, stars: 0, pearl: 0,
    hoshinoko: ['#aef0d8', '#84dfe2', '#52bde4'], tsumirobo: ['#d8faee', '#c2f3e8', '#56cbc2'], tobodori: ['#8ae6d2', '#68cde0', '#3f9fd8'],
  },
  sunsetGold: {
    gloss: 0.62, stars: 0, pearl: 0.12,
    hoshinoko: ['#ffcb3d', '#ff9a62', '#ff7488'], tsumirobo: ['#ffdf8a', '#ffd070', '#ff8d5c'], tobodori: ['#ffd066', '#ff9c6a', '#e65c8c'],
  },
  galaxy: {
    gloss: 0.72, stars: 1, pearl: 0.15,
    hoshinoko: ['#7a6ce0', '#4a4db8', '#e592e2'], tsumirobo: ['#8d83ea', '#7468d8', '#463c9c'], tobodori: ['#6977dc', '#4b47ae', '#c97fea'],
  },
  crystalPearl: {
    gloss: 0.42, stars: 0, pearl: 1,
    hoshinoko: ['#f8f2ff', '#e4f1ff', '#ffd3e9'], tsumirobo: ['#f7f7ff', '#f0f3ff', '#c9e2f7'], tobodori: ['#ebf4ff', '#dfeaff', '#e4d0ff'],
  },
};

const vertexHead = /* glsl */ `#include <common>
uniform vec3 uPart; varying vec3 vRest;`;
const fragmentHead = /* glsl */ `#include <common>
uniform vec3 uSkin[2], uPaint[3]; uniform vec4 uEye, uPatch, uFx; uniform vec2 uBlush; uniform float uGuard, uSock, uBib;
varying vec3 vRest;
const vec3 LUMA = vec3(.2126, .7152, .0722);
float cell(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`;
// 照明の計算の直前。uFx = (有効, 粗さの倍率, 星くず, 真珠)
const fragmentBody = /* glsl */ `#include <emissivemap_fragment>
if (uFx.x > .5) {
  vec3 src = diffuseColor.rgb;
  float lum = dot(src, LUMA);
  float la = dot(uSkin[0], LUMA), lb = dot(uSkin[1], LUMA);
  vec3 n = src / max(lum, .001), a = uSkin[0] / la, b = uSkin[1] / lb;
  float w = clamp(dot(n - a, b - a) / dot(b - a, b - a), 0., 1.);
  // 肌の2色を結ぶ線から遠い色 = 手袋やお腹。元の色を残す
  float blush = 0.;
  float keep = smoothstep(.2, .42, length(n - mix(a, b, w))) * smoothstep(.02, .08, lum);
  if (uGuard > .5) {
    // 顔には「残す色」がないので、赤みはすべてチークとして新しい肌になじませる
    float head = step(uBib, vRest.y);
    keep *= 1. - head;
    blush = head * smoothstep(uBlush.x, uBlush.y, n.r) * smoothstep(.1, .3, lum);
    vec3 e = vec3(abs(vRest.x), vRest.yz) - uEye.xyz;
    keep = max(keep, smoothstep(uEye.w, uEye.w - .004, length(e)));
    vec2 q = vRest.xy - uPatch.xy; q = vec2(q.x * .743 + q.y * .669, q.y * .743 - q.x * .669);
    float edge = length(vec2(max(abs(q.x) - uPatch.z + uPatch.w, 0.), q.y)) - uPatch.w; // カプセル形
    float patchArea = step(0., vRest.z) * smoothstep(.006, -.002, edge);
    // 絆創膏の範囲では、地肌の色と少しでも違えば絆創膏とみなす
    float tape = patchArea * smoothstep(.06, .14, length(n - a));
    keep = max(keep, tape); blush *= 1. - tape;
  }
  keep = max(keep, step(vRest.y, uSock));
  vec3 base = mix(uPaint[1], uPaint[0], smoothstep(.22, .72, vRest.y));
  vec3 skin = mix(base, uPaint[2], w) * (lum / mix(la, lb, w));
  float rim = 1. - saturate(dot(normal, normalize(vViewPosition)));
  vec3 iris = .72 + .28 * cos(6.28318 * (rim * 1.1 + vRest.y * .7 + vec3(0., .33, .67)));
  skin = mix(skin, skin * iris * 1.18, uFx.w * (.25 + .6 * rim));
  skin = mix(skin, vec3(1., .3, .25) * min(1., lum * 1.35 + .12), blush * .8);
  if (uFx.z > .5) {            // 顔のまわりを避けて星をちりばめる
    vec3 g = vRest * 15.; float h = cell(floor(g));
    float star = step(.8, h) * smoothstep(.3, .08, length(fract(g) - .5));
    float face = smoothstep(.34, .42, length((vRest - vec3(0., uEye.y - .06, .25)) * vec3(.8, 1.15, .7)));
    vec3 glow = vec3(1., .93, .75) * star * face * (1. - keep);
    skin += glow * .5; totalEmissiveRadiance += glow * .55;
  }
  diffuseColor.rgb = mix(skin, src, keep);
  roughnessFactor = mix(roughnessFactor * uFx.y, roughnessFactor, keep);
}`;

/** root 直下の全パーツを色変えできる素材に差し替える。戻り値 set(カラーid) */
export function createTint(name, root) {
  const from = SOURCE[name];
  const skin = from.skin.map((c) => new Color(c));
  const paint = [new Color(), new Color(), new Color()];
  const shared = {
    uSkin: { value: skin }, uPaint: { value: paint }, uFx: { value: new Vector4(0, 1, 0, 0) },
    uBib: { value: from.bib }, uBlush: { value: new Vector2(...from.blush) },
    uEye: { value: new Vector4(...from.eye) }, uPatch: { value: new Vector4(...from.patch) },
  };
  for (const part of root.children) {
    part.traverse((o) => {
      if (!o.isMesh) return;
      if (FIXED.has(part.name)) {
        if (part.name === 'Magnet') o.material = o.material.clone(); // 単独で光らせる
        return;
      }
      const uniforms = {
        ...shared,
        uPart: { value: new Vector3().copy(part.position) },
        uGuard: { value: part.name === 'Body' ? 1 : 0 },
        uSock: { value: part.name.startsWith('Leg') ? from.sock : -1 },
      };
      o.material = o.material.clone();
      o.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', vertexHead)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position + uPart;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', fragmentHead)
          .replace('#include <emissivemap_fragment>', fragmentBody);
      };
      o.material.customProgramCacheKey = () => 'hoshitsumi-tint'; // 全パーツで同じプログラムを使う
    });
  }
  return (id) => {
    const p = PAINTS[id];
    if (!p) return void shared.uFx.value.set(0, 1, 0, 0);
    p[name].forEach((c, i) => paint[i].set(c));
    shared.uFx.value.set(1, p.gloss, p.stars, p.pearl);
  };
}
