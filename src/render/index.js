// 描画の公開API。ゲームの状態は渡された値を読むだけで、書き換えない。
import {
  Color, DirectionalLight, HemisphereLight, MathUtils, NeutralToneMapping, PerspectiveCamera, PMREMGenerator,
  Scene, Vector3, WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createActors, SIDE_X } from './actors.js';
import { createBloom } from './bloom.js';
import { createEffects } from './effects.js';
import { loadCharacters } from './loader.js';
import { createLook } from './palette.js';
import { createSky } from './sky.js';
import { createTower } from './tower.js';
import { damp, lerp } from './util.js';
import { createWardrobe } from './wardrobe.js';

const FOV = 30;
const HALF_TAN = Math.tan(MathUtils.degToRad(FOV / 2));
const MAX_RATIO = 2;
const FOLLOW = 8; // 連続正解中のカメラの追従の強さ（臨界減衰のバネ）

export async function createRender(container, characterNames) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.info.autoReset = true;
  const canvas = renderer.domElement;
  container.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.5, 200);
  const look = createLook();
  const sky = createSky(look);
  const tower = createTower(look);
  const effects = createEffects();
  const bloom = createBloom();
  let snapSky = true; // 読込・スロット切替の直後は、空の目印も即座に切り替える

  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.42;
  room.dispose();
  pmrem.dispose();
  const hemi = new HemisphereLight('#ffffff', '#ffffff', 1.25);
  hemi.color = look.now.light;
  hemi.groundColor = look.now.ground;
  const key = new DirectionalLight('#fff4e2', 1.9);
  key.position.set(-3, 5, 6);
  const rim = new DirectionalLight('#cfe0ff', 0.9);
  rim.position.set(4, 3, -5);
  scene.add(hemi, key, rim, ...sky.objects, ...tower.objects, ...effects.objects, ...bloom.objects);

  const roots = await loadCharacters(characterNames);
  const wardrobe = createWardrobe(roots);
  const actors = createActors(roots);
  scene.add(...Object.values(roots));

  let time = 0;
  let width = 1;
  let height = 1;
  let ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
  let display = 'all';
  let pending = null; // 着地の瞬間に出す演出
  // 展望: blend 0 = 通常、1 = 展望
  const over = { on: false, blend: 0, focus: 0, span: 10, want: { focus: 0, span: 10 } };
  let focus = 0;
  let rapid = false; // スピード計算中。カメラを、速さが途切れない追い方に変える
  let focusSpeed = 0;
  let headroom = 0; // 跳ねても問題カードに隠れないよう、スピード計算中は3体を少し下に置く
  let inspect = null; // 検証用の固定カメラ（?debug=1 の撮影だけが使う）
  const view = { focus: 0, span: 0, widen: 1, overview: false };
  const target = new Vector3();

  const resize = () => {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
  };
  new ResizeObserver(resize).observe(container);
  resize();

  const fullSpan = () => Math.max(9, tower.height * 1.12 + 6);
  const clampOver = () => {
    const w = over.want;
    w.span = MathUtils.clamp(w.span, 9, fullSpan());
    w.focus = MathUtils.clamp(w.focus, Math.min(w.span / 2 - 2.5, tower.height), Math.max(tower.height * 1.06 + 3 - w.span / 2, w.span / 2 - 2.5));
  };

  // 処理が重い端末では解像度を自動で下げる
  const pace = { time: 0, frames: 0 };
  const watchPace = (rawDt) => {
    if (rawDt > 0.25) return; // タブ復帰など
    pace.time += rawDt;
    pace.frames += 1;
    if (pace.time < 2.5) return;
    if (pace.frames / pace.time < 45 && ratio > 1) {
      ratio = Math.max(1, ratio - 0.35);
      resize();
    }
    pace.time = pace.frames = 0;
  };

  function placeCamera(dt) {
    if (rapid) {
      focusSpeed += (FOLLOW * FOLLOW * (tower.height - focus) - 2 * FOLLOW * focusSpeed) * dt;
      focus += focusSpeed * dt;
    } else {
      focus = damp(focus, tower.height, 3.4, dt);
    }
    headroom = damp(headroom, rapid ? (camera.aspect < 1 ? 0.8 : 0.45) : 0, 3, dt);
    over.blend = damp(over.blend, over.on ? 1 : 0, 4.5, dt);
    if (over.blend < 0.002 && !over.on) over.blend = 0;
    over.span = damp(over.span, over.want.span, 8, dt);
    over.focus = damp(over.focus, over.want.focus, 8, dt);

    const aspect = camera.aspect;
    const solo = display !== 'all';
    const need = solo ? Math.max(4.7, 3.4 / aspect) : Math.max(5.9, (SIDE_X * 2 + 1.65) / aspect);
    const span = Math.exp(lerp(Math.log(need), Math.log(over.span), over.blend));
    // 3体を画面のやや下に置き、上側を数字カードのために空ける
    const y = lerp(focus + headroom + 0.62 + need * (aspect < 1 ? 0.185 : 0.165), over.focus, over.blend);
    const distance = span / 2 / HALF_TAN;
    const sway = Math.sin(time * 0.21) * 0.045;
    target.set(0, y, 0);
    camera.position.set(Math.sin(sway) * distance, y + distance * 0.075, Math.cos(sway) * distance);
    camera.lookAt(target);
    camera.near = Math.max(0.3, distance * 0.08);
    camera.far = distance * 1.6 + 60 + span * 5;
    camera.updateProjectionMatrix();

    view.overview = over.blend > 0.02;
    view.focus = view.overview ? y : focus;
    view.span = view.overview ? Math.round(span) : 0;
    // 高い塔が糸のように細くならないよう、引いたときは太らせる
    view.widen = view.overview ? Math.max(1, span / 38) : 1;
    if (inspect) {
      const d = inspect.span / 2 / HALF_TAN;
      target.set(0, tower.height + inspect.y, 0);
      camera.position.set(Math.sin(inspect.yaw) * d, target.y + d * inspect.pitch, Math.cos(inspect.yaw) * d);
      camera.near = 0.3;
      camera.lookAt(target);
      camera.updateProjectionMatrix();
    }
    return { y, spread: Math.max(1, span / 14), distance };
  }

  function update(dt) {
    time += dt;
    look.update(dt);
    const cam = placeCamera(dt);
    const landed = tower.update(dt, time, view);
    if (landed) {
      effects.burst([0, tower.top + 0.1, 0.5], pending?.count ?? 14, pending?.power ?? 2.4);
      pending?.onLand?.();
      pending = null;
    }
    actors.update(dt, time, tower, sky.perch, effects);
    wardrobe.update(time);
    effects.update(dt, time, tower.top, roots.hoshinoko.visible ? actors.starFeet() : null);
    bloom.update(dt, time, tower.top, cam.y, cam.distance * HALF_TAN * camera.aspect * 1.15);
    const halfWidth = (cam.distance / cam.spread + 15) * HALF_TAN * camera.aspect;
    sky.update({ dt, time, focus: cam.y, spread: cam.spread, aspect: camera.aspect, halfWidth, snap: snapSky });
    snapSky = false;
    renderer.render(scene, camera);
  }

  // 展望カメラの操作（ドラッグ・ホイール・ピンチ）
  const touches = new Map();
  canvas.addEventListener('pointerdown', (e) => {
    if (!over.on) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
  });
  const spread2 = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener('pointermove', (e) => {
    const p = touches.get(e.pointerId);
    if (!p || !over.on) return;
    const before = touches.size === 2 ? spread2() : 0;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (touches.size === 2) over.want.span *= before / Math.max(1, spread2());
    else if (touches.size === 1) over.want.focus += (dy / height) * over.span;
    clampOver();
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => touches.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => {
    if (!over.on) return;
    e.preventDefault();
    over.want.span *= Math.exp(e.deltaY * 0.0012);
    clampOver();
  }, { passive: false });

  /** 演じるキャラが画面にいるか。いなければ、いつものお祝いにする */
  const canPlay = (action) => !!action && (action.actor === 'all' || display === 'all' || action.actor === display);

  const api = {
    update,
    watchPace,
    get stats() {
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles, ratio, width, height };
    },
    /** 読込・スロット切替時。演出なしで現在の状態に合わせる */
    showSlot(slot) {
      tower.set(slot.tower);
      look.setStage(slot.stage, true);
      snapSky = true;
      focus = tower.height;
      focusSpeed = 0;
      pending = null;
      effects.clear();
      api.setBurst(false);
      bloom.clear();
      actors.settle(tower.height);
      api.setAppearance(slot);
      if (over.on) api.setOverview(true);
    },
    setAppearance({ outfit, charDisplay }) {
      display = charDisplay;
      actors.setDisplay(charDisplay);
      wardrobe.set(outfit);
    },
    setStage: (index) => look.setStage(index, false),
    setMood: (mood) => actors.setMood(mood),
    /**
     * 正解。big のときはトボドリが魔法陣と光の帯を出し、action（{ id, actor }）があれば演じる。
     * 戻り値: 演出の秒数
     */
    correct({ tower: next, combo, big, action = null, onLand }) {
      const base = tower.height;
      const from = actors.pickup(base);
      pending = { count: big ? 60 : 16 + Math.min(combo, 6) * 3, power: big ? 4.4 : 2.7, onLand };
      tower.deliver(next, from);
      if (big) effects.celebrate(base + 1);
      return actors.happy({ big, from: base, action: canPlay(action) ? action.id : null });
    },
    /** スピード計算中は true。積み方とカメラを連続正解向けに切り替える */
    setRapid(on) {
      rapid = on;
      focusSpeed = 0;
    },
    /** スピード計算の正解。運ばずにその場で積み、演出の終わりを待たずに次を受けられる */
    correctRapid({ tower: next, burst }) {
      const base = tower.height;
      pending = null;
      tower.pop(next);
      effects.burst([0, base + 0.6, 0.6], burst ? 16 : 7, burst ? 3.4 : 2.3);
      actors.hop();
      bloom.pulse();
    },
    /** 花咲バーストの始まりと終わり */
    setBurst(on) {
      bloom.set(on);
      actors.setBurst(on);
      if (!on) return;
      effects.ring([0, tower.height + 0.4, 0], 26, 4.2);
      effects.burst([0, tower.height + 0.9, 0.5], 40, 4.6);
    },
    /** 60秒おわりのお祝い。ブロックは積まない */
    finale(action) {
      effects.celebrate(tower.height);
      return actors.happy({ big: true, from: tower.height, rise: 0, action: canPlay(action) ? action.id : null });
    },
    /** ブロックを積まずにアクションだけを見せる */
    preview(action) {
      effects.clear();
      return actors.happy({ big: true, from: tower.height, rise: 0, action: canPlay(action) ? action.id : null });
    },
    /** seconds: 落ち込む秒数。省略すると次に setMood が呼ばれるまで */
    incorrect: (seconds) => actors.sad(seconds),
    /** 検証用。{ yaw, pitch, span, y } のカメラに固定し、空と塔を隠す。null で戻す */
    inspect(next) {
      inspect = next;
      for (const o of [...sky.objects, ...tower.objects]) o.layers.set(next ? 1 : 0);
      scene.background = next ? new Color('#d8dbe6') : null;
    },
    setOverview(on) {
      over.on = on;
      touches.clear();
      if (!on) return;
      over.want.span = fullSpan();
      over.want.focus = tower.height / 2;
      clampOver();
      if (over.blend < 0.05) {
        over.span = over.want.span;
        over.focus = over.want.focus;
      }
    },
  };

  // 初回の引っかかりを防ぐため、隠れている演出も含めて先にコンパイルする
  // 着せ替えの素材（不透明・半透明）と色変えも、1組だけ着せてコンパイルする
  const bare = { color: 'basic', hat: 'none', face: 'none', back: 'none' };
  const outfits = (wear) => Object.fromEntries(characterNames.map((n) => [n, wear]));
  wardrobe.set(outfits({ ...bare, hat: 'miniCrown', face: 'roundGlasses' }));
  effects.warm(true);
  bloom.warm(true);
  await renderer.compileAsync(scene, camera);
  effects.warm(false);
  bloom.warm(false);
  wardrobe.set(outfits(bare));
  return api;
}
