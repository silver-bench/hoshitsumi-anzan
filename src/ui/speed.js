// スピード計算のプレイ画面: カウントダウン、問題カード、タイマー、花咲バーストのゲージ、入力。
import { BURST, SPEED_MISS_PAUSE, SPEED_TIME } from '../core/index.js';
import { h } from './dom.js';
import { speedTitle } from './setup.js';

const COUNT_FROM = 3;
const COUNT_STEP = 0.7; // 「3・2・1」の1拍
const HURRY = 10; // 残り秒数がここから強調と秒読み

/** 式の横幅のめやす（文字サイズの何倍か）。答えの欄は難易度ごとに固定し、桁数のヒントを出さない */
const slots = (level) => (level <= 3 ? 3 : 4);
const widthOf = (question, level) => String(question.left).length * 0.6 + String(question.right).length * 0.6 + slots(level) * 0.6 + 2.8;

export function createSpeedPlay({ game, sound, setCard, onCount }) {
  let input = '';
  let counting = null; // { settings, left, shown }
  let miss = null; // 不正解の表示中 { left }
  let feed = null; // 直前の正解の一言
  let lastSecond = 0;

  // --- 上部の表示 ---
  const timeFill = h('i');
  const timeText = h('b');
  const petals = Array.from({ length: BURST.gauge }, () => h('i', {}, '🌸'));
  const gaugeNote = h('span');
  const burstFill = h('i');
  const burstText = h('b');
  const hud = h('div', { class: 'speed-hud' },
    h('div', { class: 'time' }, h('span', { 'aria-hidden': 'true' }, '⏱'), h('div', { class: 'bar' }, timeFill), timeText),
    h('div', { class: 'petals' }, h('div', {}, petals), gaugeNote),
    h('div', { class: 'blooming' }, h('strong', {}, '🌸 花咲バースト！ ×1.5'), h('div', { class: 'bar' }, burstFill), burstText));
  const banner = h('div', { class: 'burst-banner', 'aria-hidden': 'true' }, h('strong', {}, '🌸 花咲バースト！'), h('b', {}, '×1.5'));

  function renderGauge() {
    const { gauge, burst } = game.speed;
    hud.classList.toggle('burst', burst !== null);
    petals.forEach((p, i) => p.classList.toggle('on', i < gauge));
    gaugeNote.textContent = `あと ${BURST.gauge - gauge}もんで 花咲バースト`;
  }

  function renderTime() {
    const { remaining, burst } = game.speed;
    const second = Math.ceil(remaining - 1e-6);
    timeFill.style.transform = `scaleX(${remaining / SPEED_TIME})`;
    if (second !== lastSecond) {
      timeText.textContent = String(second);
      hud.classList.toggle('hurry', second <= HURRY);
      if (second <= HURRY && second > 0 && second < lastSecond) sound.tick(second);
      lastSecond = second;
    }
    if (burst) {
      burstFill.style.transform = `scaleX(${Math.min(1, burst.remaining / BURST.duration)})`;
      const text = String(Math.ceil(burst.remaining));
      if (burstText.textContent !== text) burstText.textContent = text;
    }
  }

  function showQuestion() {
    const { question, settings, burst } = game.speed;
    setCard(`speed${burst ? ' burst' : ''}`,
      h('div', { class: 'sum', style: `--em:${widthOf(question, settings.level)}` },
        h('span', {}, `${question.text} =`),
        h('output', { class: input ? '' : 'empty', style: `min-width:${slots(settings.level) * 0.6 + 0.2}em` }, input || '?')),
      h('p', { class: 'feed' }, feed && h('span', {}, feed)));
  }

  function showMiss({ given, answer, expression }) {
    const { settings, burst } = game.speed;
    const [left] = expression.split(' = ');
    const [a, , b] = left.split(' ');
    setCard(`speed miss${burst ? ' burst' : ''}`,
      h('div', { class: 'sum', style: `--em:${widthOf({ left: a, right: b }, settings.level)}` },
        h('span', {}, `${left} =`),
        h('output', { style: `min-width:${slots(settings.level) * 0.6 + 0.2}em` }, String(given))),
      h('p', { class: 'feed' }, h('span', {}, 'こたえは ', h('b', {}, String(answer)))));
  }

  function showCount(n) {
    counting.shown = n;
    setCard('ready count', h('p', {}, speedTitle(counting.settings)), h('b', {}, String(n)));
    sound.ready();
  }

  game.on('speed:correct', ({ block, combo, breakdown }) => {
    feed = `+${block.gain}m${breakdown.burst > 1 ? ' 🌸×1.5' : ''}${combo >= 2 ? `  ${combo}れんぞく` : ''}`;
  });
  game.on('speed:incorrect', (e) => {
    miss = { left: SPEED_MISS_PAUSE };
    feed = null;
    showMiss(e);
  });
  game.on('speed:burst:start', () => {
    banner.classList.remove('show');
    void banner.offsetWidth; // 続けて発動してもアニメーションを最初から流す
    banner.classList.add('show');
  });
  game.on('speed:burst:end', () => {
    renderGauge();
    if (!miss) showQuestion();
  });

  function judge(result) {
    if (result === null) return false;
    input = '';
    if (!game.speed) return true;
    renderGauge();
    if (result) showQuestion();
    return true;
  }

  return {
    hud,
    banner,
    get counting() {
      return counting !== null;
    },
    /** 3・2・1 のあとに始める */
    countdown(settings) {
      counting = { settings, left: COUNT_FROM * COUNT_STEP, shown: 0 };
      onCount();
      showCount(COUNT_FROM);
    },
    /** 数えている途中なら取り消して true */
    cancel() {
      if (!counting) return false;
      counting = null;
      return true;
    },
    begin() {
      input = '';
      miss = feed = null;
      lastSecond = 0;
      banner.classList.remove('show');
      renderGauge();
      renderTime();
      showQuestion();
    },
    /** テンキー。不正解の表示中は受け付けず、押した分を次の問題へ持ち越さない */
    press(k) {
      if (miss || !game.speed) return;
      if (k === 'ok') {
        if (input) judge(game.submitSpeed(input));
        return;
      }
      if (k === 'del') input = input.slice(0, -1);
      else if (input.length < 5) input = input === '0' ? k : input + k;
      if (k !== 'del' && judge(game.inputSpeed(input))) return;
      sound.key();
      showQuestion();
    },
    /** メニューを開いていないフレームごとに呼ぶ */
    update(dt) {
      if (counting) {
        counting.left -= dt;
        const n = Math.ceil(counting.left / COUNT_STEP);
        if (n <= 0) {
          const { settings } = counting;
          counting = null;
          game.startSpeed(settings);
        } else if (n !== counting.shown) showCount(n);
        return;
      }
      if (!game.speed) return;
      if (miss) {
        miss.left -= dt;
        if (miss.left <= 0) {
          miss = null;
          input = '';
          showQuestion();
        }
      }
      renderTime();
    },
  };
}
