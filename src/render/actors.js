// 3体の動き。全身は Root、表情と手足は直下パーツを動かす。
// 毎フレーム「待機の姿勢 + 進行中のリアクション + 追加アクション（actions.js）」を組み立て直すので、途中で切り替わっても崩れない。
import { Euler, Quaternion, Vector3 } from 'three';
import { SHOWS } from './actions.js';
import { clamp01, damp, lerp, ramp } from './util.js';

const LID_CLOSED = 1.2; // +70°（約1.22）以内
const LID_OPEN = -0.62;
const LID_SAD = 0.42;
const CENTER = 0.8; // 宙返りの中心の高さ
export const SIDE_X = 1.95;

function createBody(root) {
  const parts = {};
  for (const child of root.children) parts[child.name] = child;
  const base = new Map(Object.values(parts).map((p) => [p, p.position.clone()]));
  const pose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, squash: 0 };
  const e = new Euler();
  const q = new Quaternion();
  const c = new Vector3();
  return {
    root,
    parts,
    pose,
    begin() {
      for (const [p, v] of base) {
        p.position.copy(v);
        if (p.name !== 'Wear') p.rotation.set(0, 0, 0);
      }
      for (const k of Object.keys(pose)) pose[k] = 0;
    },
    /** 体の中心で回し、足裏で伸び縮みさせる */
    end() {
      const s = pose.squash;
      root.scale.set(1 - s * 0.5, 1 + s, 1 - s * 0.5);
      q.setFromEuler(e.set(pose.rx, pose.ry, pose.rz));
      c.set(0, CENTER * (1 + s), 0).applyQuaternion(q);
      root.quaternion.copy(q);
      root.position.set(pose.x - c.x, pose.y + CENTER * (1 + s) - c.y, pose.z - c.z);
    },
  };
}

/** とぼけた半目まばたき。左右が少しずれ、ときどき眠そうに長く閉じる */
function createEyes(body, phase) {
  const { Eyelid_L, Eyelid_R, Pupil_L, Pupil_R } = body.parts;
  let wait = 1.2 + phase;
  let t = -1;
  let sleepy = false;
  let lid = 0;
  let px = 0;
  let py = 0;
  const shut = (u) => {
    if (u < 0) return 0;
    return sleepy ? ramp(u, 0, 0.35) * (1 - ramp(u, 0.75, 0.95)) : ramp(u, 0, 0.09) * (1 - ramp(u, 0.12, 0.26));
  };
  return {
    update(dt, { lid: lidTarget = 0, look = [0, 0], blink = true }) {
      wait -= dt;
      if (blink && wait <= 0 && t < 0) {
        t = 0;
        sleepy = Math.random() < 0.3;
      }
      if (t >= 0) {
        t += dt;
        if (t > 1.1) {
          t = -1;
          wait = 1.6 + Math.random() * 3;
        }
      }
      lid = damp(lid, lidTarget, 14, dt);
      px = damp(px, look[0], 7, dt);
      py = damp(py, look[1], 7, dt);
      Eyelid_L.rotation.x = lerp(lid, LID_CLOSED, blink ? shut(t) : 0);
      Eyelid_R.rotation.x = lerp(lid, LID_CLOSED, blink ? shut(t - 0.05) : 0);
      for (const p of [Pupil_L, Pupil_R]) p.rotation.set(px, py, 0);
    },
  };
}

/** スピード計算のとび跳ね。空中で次の正解が来ても、位置をとばさず勢いだけ足す */
const GRAVITY = 26;
function createHop() {
  return {
    y: 0,
    v: 0,
    land: 0,
    kick(speed) {
      this.v = this.y > 0.6 ? Math.max(this.v, speed * 0.45) : speed;
    },
    update(dt) {
      this.land *= Math.exp(-10 * dt);
      if (this.y === 0 && this.v === 0) return;
      this.v -= GRAVITY * dt;
      this.y += this.v * dt;
      if (this.y > 0) return;
      this.land = Math.min(1, -this.v / 7);
      this.y = this.v = 0;
    },
  };
}

const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

export function createActors(roots) {
  const star = createBody(roots.hoshinoko);
  const robo = createBody(roots.tsumirobo);
  const bird = createBody(roots.tobodori);
  const eyes = { star: createEyes(star, 0.3), robo: createEyes(robo, 1.4), bird: createEyes(bird, 2.3) };
  const magnet = robo.parts.Magnet.material;
  magnet.emissive.set('#ffb35c');
  magnet.emissiveIntensity = 0;

  let show = 'all';
  let act = null; // { kind: 'happy' | 'sad', t, time, big, base, rise, show, cue }
  let sad = 0;
  const hops = { star: createHop(), robo: createHop(), bird: createHop() };
  let cheer = 0; // 腕を上げている量
  let cheerLeft = 0;
  let spin = 0; // ホシノコの残りの回転。1回転ずつ足す
  let burst = false;
  let hype = 0;
  let mood = 'idle'; // idle | watch（数字を見上げる）| think
  let ground = 0;

  const visible = (name) => show === 'all' || show === name;

  return {
    setDisplay(display) {
      show = display;
      for (const name of Object.keys(roots)) roots[name].visible = visible(name);
    },
    setMood(next) {
      mood = next;
      if (act?.kind === 'sad') act = null;
    },
    /** from: 積む前の高さ。rise: 足元に入るブロックの数（プレビューは0）。戻り値: 演出の秒数 */
    happy({ big, from, rise = 1, action = null }) {
      const show = SHOWS[action] ?? null;
      act = { kind: 'happy', t: 0, time: show?.time ?? (big ? 2.7 : 1.7), big, base: from, rise, show, cue: 0 };
      return act.time;
    },
    /** スピード計算の正解。3体が短く跳ねる（バースト中は高く、ホシノコは回る） */
    hop() {
      act = null;
      cheerLeft = burst ? 0.75 : 0.42;
      hops.star.kick(burst ? 5.4 : 3.8);
      hops.robo.kick(burst ? 4.8 : 3);
      hops.bird.kick(burst ? 5.1 : 3.4);
      if (burst) spin = Math.min(spin + Math.PI * 2, Math.PI * 4);
    },
    setBurst(on) {
      burst = on;
    },
    sad(time = Infinity) {
      act = { kind: 'sad', t: 0, time };
      cheerLeft = 0;
    },
    settle(top) {
      act = null;
      ground = top;
    },
    /** ホシノコの足元の高さ（影の濃さに使う） */
    starFeet: () => star.pose.y,
    /** 運ぶブロックの出発点（磁石の先） */
    pickup(top) {
      if (visible('tsumirobo')) return new Vector3(show === 'all' ? -SIDE_X : -1.3, top + 1.95, 0.1);
      return new Vector3(-3.6, top + 2.2, 0.1);
    },

    /** fx: 光と紙吹雪（effects.js） */
    update(dt, time, tower, perch, fx) {
      if (act) {
        act.t += dt;
        if (act.t > act.time) act = null;
      }
      const routine = act?.show;
      while (routine && act.cue < routine.cues.length && routine.cues[act.cue][0] <= act.t) routine.cues[act.cue++][1](fx, tower, tower.top);
      const happy = act?.kind === 'happy' ? act.t : -1;
      const big = happy >= 0 && act.big;
      sad = damp(sad, act?.kind === 'sad' ? 1 : 0, 6, dt);
      const shake = act?.kind === 'sad' ? Math.sin(act.t * 7) * Math.exp(-act.t * 1.2) : 0;
      const top = tower.top;
      for (const h of Object.values(hops)) h.update(dt);
      cheerLeft = Math.max(0, cheerLeft - dt);
      cheer = damp(cheer, cheerLeft > 0 ? 1 : 0, cheerLeft > 0 ? 20 : 7, dt);
      if (cheer < 0.001) cheer = 0;
      spin = damp(spin, 0, 6.5, dt);
      hype = damp(hype, burst ? 1 : 0, 5, dt);
      const groove = Math.abs(Math.sin(time * 6.2)) * 0.09 * hype * (1 - sad);
      const flail = Math.sin(time * 21) * 0.2 * cheer;
      ground = damp(ground, top, 9, dt);
      const solo = show !== 'all';
      const breathe = Math.sin(time * 1.9);
      const look = mood === 'watch' ? [-0.16, 0] : mood === 'think' ? [-0.05, Math.sin(time * 0.9) * 0.14] : [0, Math.sin(time * 0.45) * 0.1];
      const joy = happy >= 0 ? 1 - ramp(happy, act.time - 0.48, act.time) : 0;
      const stage = (x0) => ({ t: happy, top, solo, x0, time });
      const face = (shift) => ({
        lid: happy >= 0 ? LID_OPEN * joy : LID_SAD * sad + LID_OPEN * Math.max(cheer, hype * 0.7) * (1 - sad),
        look: sad > 0.3 ? [0.16, shift * 0.5] : happy >= 0 ? [-0.05, 0] : look,
        blink: happy < 0 && cheer < 0.2,
      });

      // --- ホシノコ: 塔のてっぺん。弾んで宙返り ---
      {
        const { parts: p, pose } = star;
        star.begin();
        pose.squash = breathe * 0.014;
        pose.y = top + Math.max(0, Math.sin(time * 1.9 + 0.6)) * 0.03 * (1 - sad);
        pose.rz = Math.sin(time * 0.95) * 0.03;
        p.Arm_L.rotation.z = 0.08 + breathe * 0.07;
        p.Arm_R.rotation.z = -0.08 - breathe * 0.07;
        if (happy >= 0) {
          const crouch = bump(happy, 0, 0.16);
          const u = clamp01((happy - 0.12) / 0.86);
          const air = happy > 0.12 && u < 1;
          pose.squash = -0.16 * crouch;
          if (air) {
            pose.y = lerp(act.base, act.base + act.rise, ramp(u, 0, 1)) + 4 * (big ? 1.4 : 1.15) * u * (1 - u);
            pose.rx = -Math.PI * 2 * ramp(u, 0.08, 0.92);
            pose.squash = 0.07 * bump(u, 0, 1);
          } else if (u >= 1) {
            const s = happy - 0.98;
            pose.squash = -0.2 * Math.exp(-s * 6) * Math.cos(s * 17);
            pose.y = top + (routine ? 0 : Math.abs(Math.sin(s * 6.5)) * 0.2 * joy);
          }
          const lift = ramp(happy, 0.1, 0.3) * joy;
          p.Arm_L.rotation.z = lift * 2 + Math.sin(happy * 19) * 0.16 * lift;
          p.Arm_R.rotation.z = -lift * 2 - Math.sin(happy * 19 + 0.7) * 0.16 * lift;
          p.Leg_L.rotation.x = air ? -0.5 * bump(u, 0, 1) : 0;
          p.Leg_R.rotation.x = air ? 0.35 * bump(u, 0, 1) : 0;
        }
        pose.y += hops.star.y + groove;
        pose.ry += spin;
        pose.squash += Math.min(hops.star.y, 0.5) * 0.12 - hops.star.land * 0.13;
        p.Arm_L.rotation.z += cheer * 2 + flail;
        p.Arm_R.rotation.z -= cheer * 2 - flail;
        p.Leg_L.rotation.x -= Math.min(1, hops.star.y * 2) * 0.5;
        p.Leg_R.rotation.x += Math.min(1, hops.star.y * 2) * 0.35;
        routine?.star?.(star, stage(0));
        pose.rx += sad * 0.13;
        pose.ry += shake * 0.24;
        pose.squash -= sad * 0.05;
        p.Arm_L.rotation.x += sad * -0.3;
        p.Arm_R.rotation.x += sad * -0.3;
        eyes.star.update(dt, face(0.12));
        star.end();
      }

      // --- ツミロボ: 横でホバリングし、磁石を光らせてブロックを運ぶ ---
      {
        const { parts: p, pose } = robo;
        robo.begin();
        const x0 = solo ? 0 : -SIDE_X;
        const hover = Math.sin(time * 1.6 + 1) * 0.075;
        pose.x = x0;
        pose.y = (solo ? top : ground) + 0.16 + hover;
        pose.z = solo ? 0 : 0.1;
        pose.ry = solo ? 0 : 0.2;
        pose.rz = Math.sin(time * 1.1) * 0.035;
        p.Arm_L.rotation.z = 0.12 + Math.sin(time * 1.6) * 0.09;
        p.Arm_R.rotation.z = -0.12 - Math.sin(time * 1.6) * 0.09;
        p.Leg_L.rotation.x = 0.14 + Math.sin(time * 1.6) * 0.1;
        p.Leg_R.rotation.x = 0.14 - Math.sin(time * 1.6 + 0.8) * 0.1;
        p.Magnet.rotation.z = Math.sin(time * 2.1) * 0.05;
        let glow = 0;
        if (happy >= 0) {
          const carry = ramp(happy, 0.2, 0.6) * (1 - ramp(happy, 0.85, 1.25));
          glow = ramp(happy, 0, 0.14) * (1 - ramp(happy, 0.75, 1.3));
          if (solo) {
            pose.x = lerp(0, -1.3, ramp(happy, 0, 0.16) * (1 - ramp(happy, 0.75, 1.1)));
            pose.y += bump(happy, 0.7, 1.15) * 0.5;
          } else {
            pose.x += carry * 0.35;
          }
          pose.y += carry * 0.3 + (happy > 0.98 && !routine ? Math.abs(Math.sin((happy - 0.98) * 7)) * 0.16 * joy : 0);
          pose.rz -= carry * 0.34;
          // 帽子をかぶっているときは、磁石をその側へ倒さない
          const lean = robo.root.userData.wear.hat ? 0 : 0.3;
          p.Magnet.rotation.z -= carry * lean - Math.sin(happy * 42) * 0.05 * glow;
          const cheer = ramp(happy, 0.85, 1.05) * joy;
          p.Arm_L.rotation.z += carry * 1.3 + cheer * (lean ? 1.5 : 1.3);
          p.Arm_R.rotation.z -= carry * 0.5 + cheer * 1.5;
        }
        pose.y += hops.robo.y + groove;
        pose.rz += Math.sin(time * 9) * 0.09 * cheer;
        pose.squash -= hops.robo.land * 0.07;
        p.Arm_L.rotation.z += cheer * 1.4 + flail;
        p.Arm_R.rotation.z -= cheer * 1.4 - flail;
        glow = Math.max(glow, cheer);
        routine?.robo?.(robo, stage(x0));
        if (routine === SHOWS.magnetBeam) glow = Math.max(glow, joy);
        magnet.emissiveIntensity = glow * 1.1;
        pose.y -= sad * 0.12;
        pose.rx += sad * 0.16;
        pose.ry += shake * 0.2;
        p.Magnet.rotation.x += sad * 0.45;
        p.Arm_L.rotation.x += sad * -0.35;
        p.Arm_R.rotation.x += sad * -0.35;
        eyes.robo.update(dt, face(0.2));
        robo.end();
      }

      // --- トボドリ: 小さな雲に乗る。特別なときに大きく羽ばたく ---
      {
        const { parts: p, pose } = bird;
        bird.begin();
        const x0 = solo ? 0 : SIDE_X;
        const float = Math.sin(time * 1.35 + 2.4) * 0.06;
        const home = (solo ? top : ground) + (solo ? 0 : 0.1 + float);
        pose.x = x0;
        pose.y = home;
        pose.ry = solo ? 0 : -0.22;
        pose.squash = Math.sin(time * 1.7 + 2) * 0.013;
        pose.rz = Math.sin(time * 0.8 + 1) * 0.03;
        let wing = 0.06 + Math.sin(time * 1.7 + 2) * 0.06;
        p.Scarf.rotation.y = Math.sin(time * 1.2) * 0.03;
        if (happy >= 0) {
          const power = big ? 1 : 0.5;
          const flap = ramp(happy, 0.05, 0.25) * joy;
          wing += flap * (0.75 + Math.sin(happy * (big ? 21 : 17)) * 0.62) * (0.6 + power * 0.55);
          pose.y += big
            ? ramp(happy, 0.1, 0.6) * (1 - ramp(happy, 1.9, 2.5)) * 0.62 + Math.sin(happy * 21) * 0.04 * flap
            : Math.abs(Math.sin(happy * 5.5)) * 0.22 * joy;
          pose.rx -= big ? 0.12 * flap : 0;
          pose.rz += Math.sin(happy * 6) * 0.07 * joy;
          p.Foot_L.rotation.x = p.Foot_R.rotation.x = big ? 0.45 * flap : 0;
        }
        pose.y += hops.bird.y + groove;
        pose.rz += Math.sin(time * 8 + 1) * 0.08 * cheer;
        pose.squash -= hops.bird.land * 0.1;
        wing += cheer * (0.75 + Math.sin(time * 20) * 0.5);
        p.Foot_L.rotation.x += Math.min(1, hops.bird.y * 2) * 0.4;
        p.Foot_R.rotation.x += Math.min(1, hops.bird.y * 2) * 0.4;
        p.Wing_L.rotation.z = wing;
        p.Wing_R.rotation.z = -wing;
        routine?.bird?.(bird, stage(x0));
        pose.rx += sad * 0.15;
        pose.ry += shake * 0.22;
        pose.squash -= sad * 0.05;
        p.Wing_L.rotation.z -= sad * 0.12;
        p.Wing_R.rotation.z += sad * 0.12;
        eyes.bird.update(dt, face(-0.2));
        bird.end();
        perch.set(x0, home, 0, !solo && visible('tobodori') ? 1 : 0);
      }
      fx.beam(routine?.beam?.(stage(0), star, robo) || null);
    },
  };
}
