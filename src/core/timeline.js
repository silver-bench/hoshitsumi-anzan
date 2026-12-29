import { MAX_DELTA, SHOW_RATIO } from './config.js';

const EPSILON = 1e-9; // 秒。delta の加算誤差で境界が1フレーム遅れるのを防ぐ

/**
 * 1口 = 表示72% + 消灯28% の進行管理。境界は「口番号 × 秒数」から直接求めるので口を重ねてもずれない。
 * delta は最大0.05秒に制限する。最短の消灯（0.25秒 × 28% = 0.07秒）より短いため、
 * タブ復帰や処理落ちがあっても数字や消灯が飛ばされることはない（その分だけ遅れて進む）。
 */
export function createTimeline({ terms, seconds }) {
  let elapsed = 0;
  let step = -1; // 偶数 = 表示、奇数 = 消灯、terms*2 = 終了
  const last = terms * 2;

  const startOf = (n) => (Math.floor(n / 2) + (n % 2 ? SHOW_RATIO : 0)) * seconds;
  const describe = (n) => {
    if (n < 0) return { phase: 'ready', index: -1 };
    if (n >= last) return { phase: 'done', index: -1 };
    return { phase: n % 2 ? 'blank' : 'show', index: Math.floor(n / 2) };
  };

  return {
    duration: terms * seconds,
    get elapsed() {
      return elapsed;
    },
    get current() {
      return describe(step);
    },
    /** 経過秒を進め、新しく入った区間を順番に返す。最初の呼び出しで1口目が始まる */
    tick(delta) {
      if (step >= last) return [];
      if (step >= 0 && delta > 0) elapsed += Math.min(delta, MAX_DELTA);
      const entered = [];
      while (step < last && elapsed + EPSILON >= startOf(step + 1)) {
        step += 1;
        entered.push(describe(step));
      }
      return entered;
    },
  };
}
