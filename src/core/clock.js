// とけいよみ: 出題・針の角度・答え合わせ・つまずきの判定。時間制限はなく、状態は持たない（進行は game.js）。

/** base = 1問の基本高度(m)、points = レアブロックの難易度点 */
const level = (label, base, points) => Object.freeze({ label, base, points });
export const CLOCK_LEVELS = Object.freeze({
  1: level('ちょうど', 25, 0),
  2: level('はん', 30, 2),
  3: level('5ふんごと', 40, 5),
  4: level('1ぷんごと', 50, 7),
  5: level('なんぷんご？', 60, 10),
});

/** Lv.5 で足す分 */
export const CLOCK_DELTAS = Object.freeze([5, 10, 15, 30]);
/** Lv.3 で、短針が次の数字に近い時刻（45・50・55分）を狙って出す確率 */
export const CLOCK_NEAR_RATE = 0.25;

export const normalizeClockLevel = (value) => (Object.hasOwn(CLOCK_LEVELS, value) ? Number(value) : 1);

const isCount = (v) => Number.isSafeInteger(v) && v >= 0;
/** セーブの clock 項目。combo はとけいよみ専用（フラッシュ暗算の保存コンボとは別） */
export const normalizeClockData = (input) =>
  Object.freeze({
    level: normalizeClockLevel(input?.level),
    combo: isCount(input?.combo) ? input.combo : 0,
  });

/** 針の角度（12の位置から時計回りの度）。短針は分に応じて進む */
export const hourAngle = (hour, minute) => (hour % 12) * 30 + minute * 0.5;
export const minuteAngle = (minute) => minute * 6;

export const nextHour = (hour) => (hour % 12) + 1;

/** time の delta 分後。12時をまたぐと1時に戻る */
export function addMinutes({ hour, minute }, delta) {
  const total = (hour % 12) * 60 + minute + delta;
  return { hour: Math.floor(total / 60) % 12 || 12, minute: total % 60 };
}

/** 「ふん」「ぷん」の読み分け */
export const minuteUnit = (m) => (m !== 0 && [0, 1, 3, 4, 6, 8].includes(m % 10) ? 'ぷん' : 'ふん');
export const formatTime = ({ hour, minute }) => `${hour}じ ${String(minute).padStart(2, '0')}${minuteUnit(minute)}`;

const int = (rng, n) => Math.floor(rng() * n);

const MINUTES = {
  1: () => 0,
  2: (rng) => int(rng, 2) * 30,
  3: (rng) => (rng() < CLOCK_NEAR_RATE ? 45 + int(rng, 3) * 5 : int(rng, 12) * 5),
  4: (rng) => int(rng, 60),
  5: (rng) => int(rng, 12) * 5,
};

/** 文字盤に出す時刻 hour:minute と、答え answer。previous と同じ時刻は出さない */
export function generateClockQuestion(input, rng = Math.random, previous = null) {
  const lv = normalizeClockLevel(input);
  let hour = 1 + int(rng, 12);
  const minute = MINUTES[lv](rng);
  if (previous && previous.hour === hour && previous.minute === minute) {
    hour = ((hour + int(rng, 11)) % 12) + 1; // ほかの11の時刻から選び直す
  }
  const delta = lv === 5 ? CLOCK_DELTAS[int(rng, CLOCK_DELTAS.length)] : 0;
  return Object.freeze({
    level: lv,
    hour,
    minute,
    delta,
    answer: Object.freeze(addMinutes({ hour, minute }, delta)),
  });
}

export const isClockAnswer = (given, answer) => given.hour === answer.hour && given.minute === answer.minute;

/**
 * まちがいの種類。
 * hourAhead: 短針が次の数字に近く、1時間多く読んだ / faceNumber: 長針の指す数字をそのまま分にした / other
 */
export function classifyClockMistake(given, answer) {
  if (given.minute === answer.minute && given.hour === nextHour(answer.hour) && answer.minute >= 30) return 'hourAhead';
  if (given.hour === answer.hour && answer.minute % 5 === 0 && given.minute === (answer.minute / 5 || 12)) return 'faceNumber';
  return 'other';
}

/** 不正解のときの解説 */
export function clockAdvice(question, given) {
  const { answer, delta } = question;
  const { hour, minute } = answer;
  const kind = classifyClockMistake(given, answer);
  if (kind === 'hourAhead') {
    return delta
      ? `おしい！ ${formatTime(answer)} は、まだ ${nextHour(hour)}じ に なる まえだよ！`
      : `おしい！ みじかい針は ${hour} と ${nextHour(hour)} のあいだだから『${hour}じ』だよ！`;
  }
  if (kind === 'faceNumber') {
    return `ながい針は 5ふんずつ かぞえるよ！（${minute / 5 || 12} のところは ${String(minute).padStart(2, '0')}${minuteUnit(minute)}）`;
  }
  return `せいかいは ${formatTime(answer)} だよ！ 針のばしょを みてみよう`;
}
