// とけいよみのプレイ画面: SVG のアナログ時計、「じ」「ふん」の2枠、ヒント。
import {
  createClockInput, formatTime, hourAngle, isHourPending, minuteAngle, pressClockKey, selectClockField,
} from '../core/index.js';
import { h } from './dom.js';

const DELTA_LABELS = { 5: '5ふんご', 10: '10ぷんご', 15: '15ふんご', 30: '30ぷんご' };

const svg = (tag, props = {}, ...children) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(props)) el.setAttribute(key, value);
  el.append(...children.flat().filter(Boolean));
  return el;
};
/** 12の位置から時計回りに deg 度、中心から r の点 */
const point = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [+(Math.sin(a) * r).toFixed(2), +(-Math.cos(a) * r).toFixed(2)];
};
const wedge = (from, to, r, className) =>
  svg('path', { class: className, d: `M0 0 L${point(from, r)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, r)} Z` });
const text = (deg, r, value, className) => {
  const [x, y] = point(deg, r);
  return svg('text', { class: className, x, y }, String(value));
};
const hand = (deg, length, className) => {
  const [x2, y2] = point(deg, length);
  const [x1, y1] = point(deg + 180, 12);
  return svg('line', { class: className, x1, y1, x2, y2 });
};

/**
 * 時計の絵。guides: ヒントの表示、delta: この分だけ進む扇形、
 * marks: { hour, minute } 解説で強調する文字盤の数字（1〜12）
 */
export function clockFace({ hour, minute }, { guides = false, delta = 0, marks = {} } = {}) {
  const numbers = Array.from({ length: 12 }, (_, i) => i + 1);
  const markAt = (n, className) => {
    const [cx, cy] = point(n * 30, 70);
    return svg('circle', { class: className, cx, cy, r: 13 });
  };
  const zone = (hour % 12) * 30;
  const start = minuteAngle(minute);
  return svg('svg', {
    class: 'clock-face', viewBox: '-120 -120 240 240', role: 'img', 'aria-label': 'アナログどけい',
    'data-hour': hour, 'data-minute': minute,
  },
    svg('circle', { class: 'dial', r: 96 }),
    guides && wedge(zone, zone + 30, 62, 'hour-zone'),
    guides && delta > 0 && wedge(start, start + delta * 6, 93, 'delta-zone'),
    guides && markAt(hour, 'mark-hour'),
    marks.hour && markAt(marks.hour, 'mark-hour strong'),
    marks.minute && markAt(marks.minute, 'mark-minute strong'),
    Array.from({ length: 60 }, (_, i) => {
      const five = i % 5 === 0;
      const [x1, y1] = point(i * 6, five ? 84 : 89);
      const [x2, y2] = point(i * 6, 93);
      return svg('line', { class: five ? 'tick five' : 'tick', x1, y1, x2, y2 });
    }),
    hand(hourAngle(hour, minute), 46, 'hand hour'),
    hand(minuteAngle(minute), 84, 'hand minute'),
    svg('circle', { class: 'pin', r: 5 }),
    numbers.map((n) => text(n * 30, 70, n, 'num')),
    guides && numbers.map((n) => {
      const [cx, cy] = point(n * 30, 108);
      return svg('g', {}, svg('circle', { class: 'guide-dot', cx, cy, r: 11 }), text(n * 30, 108, n === 12 ? '00' : String(n * 5).padStart(2, '0'), 'guide'));
    }));
}

const tap = (pick) => ({
  onpointerdown: (e) => { if (e.button === 0) pick(); },
  onclick: (e) => { if (e.detail === 0) pick(); },
});

export function createClockPlay({ game, sound, setCard, setOkLabel, submit }) {
  let input = createClockInput();
  let hint = false; // ONのまま次の問題へ持ち越す。使っても高度は変わらない
  let view = null; // 出題中の部品

  const select = (field) => {
    input = selectClockField(input, field);
    renderAnswer();
  };

  function renderFace() {
    const { question } = game.clock;
    view.face.replaceChildren(clockFace(question, { guides: hint, delta: question.delta }));
    view.hint.setAttribute('aria-pressed', String(hint));
  }

  function renderAnswer() {
    for (const [field, box] of [['hour', view.hour], ['minute', view.minute]]) {
      box.textContent = input[field];
      box.classList.toggle('active', input.field === field);
    }
    setOkLabel(isHourPending(input) ? 'つぎへ' : 'OK');
  }

  return {
    /** 画面が切り替わったら「OK」の表示を戻す */
    reset() {
      view = null;
      setOkLabel('OK');
    },
    /** 新しい問題を出す */
    show() {
      const { question } = game.clock;
      input = createClockInput(question.level === 1);
      const box = (field, label) => h('button', {
        type: 'button', class: `box ${field}`, 'aria-label': label, ...tap(() => select(field)),
        ...(field === 'minute' && input.fixedMinute ? { disabled: true } : {}),
      });
      view = {
        face: h('div', { class: 'face' }),
        hour: box('hour', 'なんじ'),
        minute: box('minute', 'なんぷん'),
        hint: h('button', { type: 'button', class: 'hint', ...tap(() => { hint = !hint; renderFace(); }) }, '💡 ヒント'),
      };
      setCard('clock',
        view.face,
        h('div', { class: 'side' },
          h('p', { class: 'ask' }, question.delta
            ? [h('span', {}, h('b', {}, DELTA_LABELS[question.delta]), ' は'), ' ', h('span', {}, 'なんじ なんぷん？')]
            : [h('span', {}, 'いま'), ' ', h('span', {}, 'なんじ なんぷん？')]),
          h('div', { class: 'time-answer' },
            h('div', {}, view.hour, h('span', {}, 'じ')),
            h('div', {}, view.minute, h('span', {}, 'ふん'))),
          view.hint));
      renderFace();
      renderAnswer();
    },

    press(key) {
      if (!game.clock || !view) return;
      const result = pressClockKey(input, key);
      input = result.state;
      if (result.submit) {
        submit(result.submit);
        return;
      }
      sound.key();
      renderAnswer();
    },

    /** 不正解の解説カード */
    showMiss({ question, answer, mistake, advice, given }, onNext) {
      const marks = mistake === 'faceNumber'
        ? { minute: answer.minute / 5 || 12 }
        : { hour: answer.hour };
      setCard('clock miss-clock',
        h('div', { class: 'face' }, clockFace(answer, { guides: mistake !== 'other', marks, delta: 0 })),
        h('div', { class: 'side' },
          h('p', { class: 'cheer' }, 'ざんねん… ', h('small', {}, `きみのこたえ ${formatTime(given)}`)),
          h('p', { class: 'right-time' }, question.delta ? `${DELTA_LABELS[question.delta]}は ` : '', h('b', {}, formatTime(answer))),
          h('p', { class: 'advice' }, advice),
          h('button', { type: 'button', class: 'primary', onclick: onNext }, 'つぎへ')));
    },
  };
}
