// スピード計算「花咲バースト」。60秒の進行だけを持ち、タワーやセーブには触れない（つなぐのは game.js）。
import { BURST, MAX_DELTA, SPEED_LEVELS, SPEED_MISS_PAUSE, SPEED_OPS, SPEED_TIME } from './config.js';
import { generateSpeedQuestion } from './speedQuestions.js';

const EPSILON = 1e-9; // 秒。delta の加算誤差で終了が1フレーム遅れるのを防ぐ
const LEVELS = Object.keys(SPEED_LEVELS).map(Number);

/** autoSubmit: 桁数がそろったら自動で答え合わせ */
export const DEFAULT_SPEED_SETTINGS = Object.freeze({ op: 'add', level: 1, autoSubmit: true });

export function normalizeSpeedSettings(input) {
  const d = DEFAULT_SPEED_SETTINGS;
  return Object.freeze({
    op: SPEED_OPS.includes(input?.op) ? input.op : d.op,
    level: LEVELS.includes(input?.level) ? input.level : d.level,
    autoSubmit: typeof input?.autoSubmit === 'boolean' ? input.autoSubmit : d.autoSubmit,
  });
}

const recordKey = ({ op, level }) => `${op}:${level}`;
const NO_RECORD = Object.freeze({ correct: 0, combo: 0 });
const isCount = (v) => Number.isSafeInteger(v) && v >= 0;

/** 演算×難易度の自己ベスト（最高正解数・最高コンボ）。未プレイは0 */
export const speedRecord = (speed, settings) => speed.records[recordKey(settings)] ?? NO_RECORD;

/** セーブの speed 項目を正しい形にそろえる。未プレイの記録は持たない */
export function normalizeSpeedData(input) {
  const records = {};
  for (const op of SPEED_OPS) {
    for (const level of LEVELS) {
      const key = recordKey({ op, level });
      const r = input?.records?.[key];
      const correct = isCount(r?.correct) ? r.correct : 0;
      const combo = isCount(r?.combo) ? Math.min(r.combo, correct) : 0;
      if (correct > 0) records[key] = Object.freeze({ correct, combo });
    }
  }
  return Object.freeze({
    settings: normalizeSpeedSettings(input?.settings),
    records: Object.freeze(records),
  });
}

/** 今回の成績で自己ベストを更新した speed 項目を返す */
export function updateSpeedRecord(speed, settings, { correct, maxCombo }) {
  const best = speedRecord(speed, settings);
  return normalizeSpeedData({
    ...speed,
    records: {
      ...speed.records,
      [recordKey(settings)]: {
        correct: Math.max(best.correct, correct),
        combo: Math.max(best.combo, maxCombo),
      },
    },
  });
}

/** 基本高度 3〜8m = 3 + 難易度(0〜3) + 回答の速さ(0〜2) */
export function speedBaseGain(level, seconds) {
  const { bonus, fast } = SPEED_LEVELS[level];
  return 3 + bonus + (seconds <= fast ? 2 : seconds <= fast * 2 ? 1 : 0);
}

/**
 * 60秒のタイムアタック1回ぶん。
 * バーストは5連続正解で始まり、次の問題から効く。不正解でコンボとゲージは0に戻るが、
 * 始まったバーストは時間切れまで続く。バースト中はゲージをためない。
 */
export function createSpeedSession(input, rng = Math.random) {
  const settings = normalizeSpeedSettings(input);
  let elapsed = 0;
  let thinking = 0; // 今の問題を出してからの秒数
  let paused = false;
  let finished = false;
  let answered = 0;
  let correct = 0;
  let combo = 0;
  let maxCombo = 0;
  let gauge = 0;
  let burst = null; // { remaining, extended }
  let question = generateSpeedQuestion(settings, rng);

  return {
    settings,
    get finished() {
      return finished;
    },
    /** 表示用の状態。呼ぶたびに作る読み取り専用のコピー */
    get state() {
      return Object.freeze({
        settings,
        question,
        remaining: Math.max(0, SPEED_TIME - elapsed),
        paused,
        finished,
        answered,
        correct,
        combo,
        maxCombo,
        gauge,
        burst: burst && Object.freeze({ ...burst }),
      });
    },
    setPaused(on) {
      paused = on === true;
    },

    /** 秒を進め、起きた出来事（'burst:end' / 'end'）を順に返す。delta は最大0.05秒に制限 */
    tick(delta) {
      if (paused || finished || !(delta > 0)) return [];
      const dt = Math.min(delta, MAX_DELTA);
      const happened = [];
      elapsed += dt;
      thinking += dt;
      if (burst) {
        burst.remaining -= dt;
        if (burst.remaining <= EPSILON) {
          burst = null;
          happened.push('burst:end');
        }
      }
      if (elapsed + EPSILON >= SPEED_TIME) {
        elapsed = SPEED_TIME;
        finished = true;
        happened.push('end');
      }
      return happened;
    },

    /**
     * 入力中の数字を渡す。autoSubmit がONなら答えの桁数にそろった時点で判定し、
     * OFF・桁数不足なら null。「OK」には submit を使う。先頭の0は桁数に数えない
     */
    input(text) {
      if (!settings.autoSubmit || !/^\d+$/.test(String(text))) return null;
      return String(Number(text)).length >= question.digits ? this.submit(text) : null;
    },

    /** 答え合わせ。受け付けられないときは null。正誤にかかわらず次の問題へ進む */
    submit(text) {
      const value = String(text).trim();
      if (paused || finished || !/^\d+$/.test(value)) return null;
      const given = Number(value);
      const done = question;
      const seconds = thinking;
      const isCorrect = given === done.answer;
      const inBurst = burst !== null;
      const lostCombo = isCorrect ? 0 : combo;
      let burstStarted = false;
      let extended = 0;

      answered += 1;
      if (isCorrect) {
        correct += 1;
        combo += 1;
        maxCombo = Math.max(maxCombo, combo);
        if (burst) {
          extended = Math.min(BURST.extend, BURST.maxExtend - burst.extended);
          burst.remaining += extended;
          burst.extended += extended;
        } else {
          gauge += 1;
          if (gauge >= BURST.gauge) {
            gauge = 0;
            burst = { remaining: BURST.duration, extended: 0 };
            burstStarted = true;
          }
        }
      } else {
        combo = 0;
        gauge = 0;
      }
      question = generateSpeedQuestion(settings, rng, done);
      thinking = isCorrect ? 0 : -SPEED_MISS_PAUSE; // 正解を見せている間は次の問題が見えない
      return { isCorrect, given, question: done, seconds, combo, lostCombo, inBurst, burstStarted, extended };
    },
  };
}
