export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
/** t が a〜b の間で 0→1 */
export const ramp = (t, a, b) => smooth((t - a) / (b - a));
/** フレームレートに依存しない追従 */
export const damp = (current, target, rate, dt) => target + (current - target) * Math.exp(-rate * dt);

/** 見た目の配置を毎回同じにするための乱数 */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** バネ。target へ弾みながら戻る */
export function createSpring(stiffness, damping) {
  return {
    value: 0,
    velocity: 0,
    update(dt) {
      // 剛性が高いので細かく刻む
      const steps = Math.ceil(dt / 0.008);
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        this.velocity += (-stiffness * this.value - damping * this.velocity) * h;
        this.value += this.velocity * h;
      }
      return this.value;
    },
  };
}
