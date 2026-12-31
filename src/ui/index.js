// 画面と入力。ゲームは公開APIとイベントだけを使い、描画の内部には触れない。
import {
  CLOCK_LEVELS, formatTime, isEndless, MODE_LABELS, MODES, normalizeSettings, normalizeSpeedSettings, PRESETS, roadmapProgress, speedRecord,
} from '../core/index.js';
import { createClockPlay } from './clock.js';
import { choices, h } from './dom.js';
import { createDrawer, meters, setSizeLabel, stageName } from './drawer.js';
import { autoSwitch, clockChoices, kindSwitch, levelChoices, opChoices, readKind, saveKind, speedTitle } from './setup.js';
import { createSpeedPlay } from './speed.js';
import './style.css';

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'del', '0', 'ok'];
const MAX_INPUT = 6;
const END_GUARD = 900; // ミリ秒。時間切れの瞬間の連打で「もういちど」を押さないようにする

/**
 * actions: { start(settings), submit(text), startClock(level), submitClock(time), next(), end(), overview(on), preview(action) }
 */
export function createUI({ root, game, sound, actions }) {
  // 次のセットに使う設定。開始するまで保存されない
  const draft = {
    kind: readKind(), // 'flash' | 'speed' | 'clock'
    clock: game.slot.clock.level,
    value: game.slot.settings,
    speed: game.slot.speed.settings,
    setKind(kind) {
      draft.kind = kind;
      saveKind(kind);
      speedResult = false;
      if (isHome()) {
        renderHome();
        renderInfo();
      }
    },
    change(changes) {
      draft.value = normalizeSettings({ ...draft.value, ...changes });
      if (isHome()) renderHome();
    },
    changeClock(level) {
      draft.clock = level;
      if (isHome()) renderHome();
    },
    changeSpeed(changes) {
      draft.speed = normalizeSpeedSettings({ ...draft.speed, ...changes });
      if (isHome()) renderHome();
    },
  };
  const isHome = () => (game.phase === 'idle' || game.phase === 'complete') && !speedPlay.counting;
  let speedResult = false; // スピード計算の結果を出している間、操作パネルは「もういちど / モードをかえる」
  let guardUntil = 0;
  let input = '';
  let overview = false;
  let confirmAt = 0; // 不正解画面を出した時刻。直後の連打で閉じないようにする

  // --- 部品 ---
  const altitude = h('strong', { class: 'altitude' });
  const gauge = h('i');
  const layerText = h('span', { class: 'layer' });
  const comboText = h('span', { class: 'combo' });
  const progress = h('span', { class: 'progress' });
  const info = h('div', { class: 'info' },
    h('div', { class: 'info-main' }, altitude, layerText),
    h('div', { class: 'gauge', 'aria-hidden': 'true' }, gauge),
    h('div', { class: 'info-sub' }, progress, comboText));

  const soundButton = h('button', { type: 'button', onclick: () => { sound.toggle(); renderTools(); } });
  const overviewButton = h('button', { type: 'button', onclick: () => setOverview(!overview) }, 'てんぼう');
  const menuButton = h('button', { type: 'button', onclick: () => drawer.set(!drawer.open) }, 'メニュー');
  const tools = h('div', { class: 'tools' }, soundButton, overviewButton, menuButton);

  const card = h('div', { class: 'card', 'aria-live': 'off' });
  const toast = h('div', { class: 'toast', role: 'status' });
  const setCard = (kind, ...children) => {
    card.className = `card ${kind}`;
    card.replaceChildren(...children.filter(Boolean));
  };
  const speedPlay = createSpeedPlay({
    game, sound, setCard,
    onCount: () => {
      root.dataset.phase = 'countdown';
      hideToast();
      setOverview(false);
      renderTools();
    },
  });
  let clockPlay = null; // テンキーを作ったあとで用意する
  const stage = h('section', { class: 'stage', 'aria-label': 'ゲーム画面' }, speedPlay.hud, speedPlay.banner, card, toast, tools);

  const keypad = h('div', { class: 'keypad' }, KEYS.map((k) => {
    const label = k === 'del' ? 'けす' : k === 'ok' ? 'OK' : k;
    return h('button', {
      type: 'button', class: k === 'del' || k === 'ok' ? k : 'num',
      // 連打に強いよう、押した瞬間に反応させる。click はキーボード操作の分だけ拾う
      onpointerdown: (e) => { if (e.button === 0) press(k); },
      onclick: (e) => { if (e.detail === 0) press(k); },
    }, label);
  }));
  // 連打によるダブルタップズームと、遅れて届く click を止める（音の解除は window 側で先に済む）
  keypad.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  const home = h('div', { class: 'home' });
  const okButton = keypad.querySelector('.ok');
  clockPlay = createClockPlay({
    game, sound, setCard,
    setOkLabel: (label) => {
      okButton.textContent = label;
      okButton.classList.toggle('long', label.length > 2);
    },
    submit: (time) => actions.submitClock(time),
  });
  const panel = h('section', { class: 'panel', 'aria-label': '操作パネル' }, keypad, home);

  const drawer = createDrawer({
    game, draft,
    onStart: () => start(),
    onEnd: () => actions.end(),
    onPreview: (action) => actions.preview(action),
    onToggle: (open) => {
      root.classList.toggle('drawer-open', open);
      if (open) {
        setOverview(false);
        if (speedPlay.cancel()) showTitle();
      }
      menuButton.setAttribute('aria-expanded', String(open));
    },
  });
  root.replaceChildren(stage, panel, info, drawer.el);

  // --- 描き直し ---
  function renderTools() {
    soundButton.textContent = sound.on ? '音 ON' : '音 OFF';
    soundButton.setAttribute('aria-pressed', String(sound.on));
    overviewButton.setAttribute('aria-pressed', String(overview));
    overviewButton.textContent = overview ? 'もどる' : 'てんぼう';
    overviewButton.disabled = game.phase === 'flashing' || game.phase === 'ready' || game.phase === 'correct' || game.phase === 'clockCorrect' || game.phase === 'speed' || speedPlay.counting;
  }

  function renderInfo() {
    const { slot, settings, result } = game;
    altitude.replaceChildren(meters(slot.altitude), h('small', {}, 'm'));
    layerText.textContent = stageName(slot.stage);
    gauge.style.width = `${roadmapProgress(slot.altitude).ratio * 100}%`; // 次の節目までの進み
    if (game.speed) {
      const { correct, combo } = game.speed;
      progress.textContent = `せいかい ${correct}もん`;
      comboText.textContent = combo >= 2 ? `${combo}れんぞく` : '';
      return;
    }
    if (game.clock) {
      progress.textContent = `せいかい ${game.clock.correct}もん`;
      comboText.textContent = slot.clock.combo >= 2 ? `${slot.clock.combo}れんぞく` : '';
      return;
    }
    // コンボはモード別。スピード計算のぶんは保存しない
    const combo = isHome() && draft.kind === 'speed' ? 0 : isHome() && draft.kind === 'clock' ? slot.clock.combo : slot.combo;
    comboText.textContent = combo >= 2 ? `${combo}れんぞく` : '';
    const n = result.answered + (game.phase === 'correct' || game.phase === 'confirm' ? 0 : 1);
    progress.textContent = isHome() ? `ブロック ${slot.tower.length}こ` : isEndless(settings) ? `${n}問め` : `${n} / ${settings.setSize}問`;
  }

  const links = () => h('div', { class: 'links' },
    [['settings', 'せってい'], ['dress', 'きせかえ'], ['items', 'アイテム'], ['actions', 'アクション']].map(([id, label]) =>
      h('button', { type: 'button', class: 'plain', onclick: () => drawer.set(true, id) }, label)));

  function speedForm() {
    const s = draft.speed;
    const best = speedRecord(game.slot.speed, s);
    return [
      opChoices(s, draft.changeSpeed),
      levelChoices(s, draft.changeSpeed),
      h('p', { class: 'detail' }, best.correct ? `じこベスト ${best.correct}もん ・ ${best.combo}れんぞく` : 'じこベスト まだ なし'),
      h('div', { class: 'go' },
        h('button', { type: 'button', class: 'primary start', onclick: () => start() }, '60びょう スタート'),
        autoSwitch(s, draft.changeSpeed)),
    ];
  }

  function clockForm() {
    const level = draft.clock;
    return [
      clockChoices(level, draft.changeClock),
      h('p', { class: 'detail' }, `1もん +${CLOCK_LEVELS[level].base}m ・ ゆっくり かんがえよう`),
      h('button', { type: 'button', class: 'primary start', onclick: () => start() }, 'とけいよみ スタート'),
    ];
  }

  function flashForm() {
    const s = draft.value;
    const detail = `${s.digits}桁 ・ ${s.terms}口 ・ 1口 ${s.seconds}秒 ・ ${setSizeLabel(s.setSize)}`;
    const levels = [...Object.entries(PRESETS).map(([id, p]) => [id, p.label]), ...(s.preset === 'custom' ? [['custom', 'カスタム']] : [])];
    return [
      choices('モード', MODES.map((m) => [m, m === 'mix' ? 'ミックス' : MODE_LABELS[m]]), s.mode, (mode) => draft.change({ mode }), 'modes'),
      choices('むずかしさ', levels, s.preset, (preset) => draft.change({ preset }), 'levels'),
      h('p', { class: 'detail' }, detail),
      h('button', { type: 'button', class: 'primary start', onclick: () => start() }, game.phase === 'complete' ? 'もういちど' : 'スタート'),
    ];
  }

  function renderHome() {
    const at = [...home.querySelectorAll('button')].indexOf(document.activeElement);
    const parts = speedResult
      ? [
        h('p', { class: 'detail' }, speedTitle(draft.speed)),
        h('button', { type: 'button', class: 'primary start', onclick: () => start() }, 'もういちど'),
        h('button', { type: 'button', class: 'plain change', onclick: changeMode }, 'モードをかえる'),
      ]
      : [
        kindSwitch(draft.kind, draft.setKind),
        h('p', { class: 'shared' }, '高さ・空・キャラ・アイテムは どちらも いっしょ'),
        ...(draft.kind === 'speed' ? speedForm() : draft.kind === 'clock' ? clockForm() : flashForm()),
      ];
    home.className = `home ${speedResult ? 'after' : draft.kind}`;
    home.replaceChildren(...parts, links(), ...(game.persistent ? [] : [h('p', { class: 'warn' }, 'このブラウザでは記録を保存できません')]));
    if (at >= 0) home.querySelectorAll('button')[at]?.focus({ preventScroll: true }); // キーボード操作で選び直せるように
  }

  function showTitle(message = 'けいさんして、星を つもう') {
    root.dataset.phase = game.phase;
    setCard('title', h('h1', {}, 'ホシツミ', h('span', {}, '暗算')), h('p', {}, message));
    renderHome();
    renderTools();
    renderInfo();
  }

  /** 結果から、あそびかたを選ぶ画面へ */
  function changeMode() {
    speedResult = false;
    showTitle();
  }

  // --- 解放のお祝い。1問で複数届いたら1枚にまとめ、数字の表示が始まる前に消す ---
  const REWARD_NAMES = { part: 'きせかえ', item: 'アイテム', action: 'アクション', trophy: 'トロフィー' };
  let toastTimer = 0;
  function hideToast() {
    clearTimeout(toastTimer);
    toast.classList.remove('show');
  }
  function celebrate({ type, label, autoEquipped }) {
    if (!toast.classList.contains('show')) toast.replaceChildren(h('strong', {}, '🎉 あたらしく かいほう！'));
    toast.append(h('span', {}, h('small', {}, REWARD_NAMES[type]), label, autoEquipped && h('small', {}, 'そうびしたよ')));
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, game.phase === 'speed' ? 2600 : 6000);
  }

  function showInput() {
    setCard('answer', h('p', {}, 'こたえは？'), h('output', { class: input ? '' : 'empty' }, input || '？'));
  }

  function setOverview(on) {
    if (on === overview || (on && overviewButton.disabled)) return;
    overview = on;
    root.classList.toggle('overview', on);
    actions.overview(on);
    renderTools();
  }

  // --- 操作 ---
  function start() {
    if (performance.now() < guardUntil) return;
    if (draft.kind === 'speed' && !isHome() && !speedPlay.counting) actions.end();
    speedResult = false;
    if (draft.kind === 'speed') {
      guardUntil = 0;
      home.inert = false;
      speedPlay.countdown(draft.speed);
    } else {
      speedPlay.cancel();
      if (draft.kind === 'clock') actions.startClock(draft.clock);
      else actions.start(draft.value);
    }
  }

  function press(k) {
    if (drawer.open) return;
    if (overview) setOverview(false);
    if (game.phase === 'speed') {
      speedPlay.press(k);
      return;
    }
    if (game.phase === 'clock') {
      clockPlay.press(k);
      return;
    }
    if (game.phase === 'confirm' || game.phase === 'clockConfirm') {
      if (k === 'ok') next();
      return;
    }
    if (game.phase !== 'answering') return;
    if (k === 'ok') {
      if (input) actions.submit(input);
      return;
    }
    if (k === 'del') input = input.slice(0, -1);
    else if (input.length < MAX_INPUT) input = input === '0' ? k : input + k;
    sound.key();
    showInput();
  }

  function next() {
    if (performance.now() - confirmAt > 450) actions.next();
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      drawer.set(false);
      setOverview(false);
      if (speedPlay.cancel()) showTitle();
      return;
    }
    if (drawer.open) return;
    if (/^[0-9]$/.test(e.key)) {
      if ((game.phase === 'speed' || game.phase === 'clock') && e.repeat) return; // 押しっぱなしで次の問題を誤答しない
      press(e.key);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      press('del');
    } else if (e.key === 'Enter') {
      const onButton = e.target instanceof HTMLButtonElement;
      if (speedPlay.counting) {
        e.preventDefault();
        return;
      }
      if (isHome()) {
        if (onButton || e.repeat) return; // 選択中のボタンの動作を優先する
        e.preventDefault();
        start();
        return;
      }
      // 上部のボタンや「つぎへ」にフォーカスがあっても二重に反応させない
      if (onButton && tools.contains(e.target)) return;
      e.preventDefault();
      if (!e.repeat) press('ok');
    }
  });
  // iOS のピンチズームと長押しメニューを抑える
  for (const type of ['gesturestart', 'contextmenu']) root.addEventListener(type, (e) => e.preventDefault());

  // --- ゲームのイベント ---
  const dots = (index) => {
    const n = game.settings.terms;
    return h('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: n }, (_, i) => h('i', { class: i <= index ? 'on' : '' })));
  };

  game.on('phase', ({ phase }) => {
    speedPlay.cancel();
    root.dataset.phase = phase;
    clockPlay.reset();
    if (phase === 'clock') {
      hideToast();
      setOverview(false);
      sound.ready();
      clockPlay.show();
    } else if (phase === 'ready') {
      input = '';
      hideToast();
      setOverview(false);
      sound.ready();
      setCard('ready', h('p', {}, 'よーく みてね'));
    } else if (phase === 'answering') {
      showInput();
    } else if (phase === 'speed') {
      hideToast();
      speedPlay.begin();
    } else if (phase === 'idle') {
      speedResult = false;
      showTitle();
    }
    if (isHome()) renderHome();
    renderTools();
    renderInfo();
  });

  game.on('flash:show', ({ index, value, isBase }) => {
    const kind = isBase ? 'base' : value < 0 ? 'minus' : 'plus';
    const digits = String(Math.abs(value));
    const sign = isBase ? null : h('span', { class: 'sign' }, value < 0 ? '−' : '+');
    setCard(`flash ${kind}`,
      isBase && h('p', { class: 'tag' }, 'スタート'),
      h('div', { class: 'number', style: `--len:${digits.length + (isBase ? 0 : 0.8)}` }, sign, digits),
      dots(index));
    if (isBase) sound.start();
    else if (value < 0) sound.minus(index);
    else sound.plus(index);
  });
  game.on('flash:blank', ({ index }) => setCard('flash blank', dots(index)));

  game.on('answer:correct', ({ answer, block, combo, exactZero, breakdown }) => {
    const rare = { crystal: 'クリスタル', aurora: 'オーロラ', galaxy: 'ギンガ' }[block.rarity];
    setCard('good',
      h('p', { class: 'cheer' }, exactZero ? 'ぴったり 0！' : combo >= 5 ? 'すごい！' : 'せいかい！'),
      h('p', { class: 'gain' }, `${answer}`, h('span', {}, `+${block.gain}m`)),
      breakdown.activeItems.length > 0 && h('p', { class: 'bonus' }, '（アイテムボーナス!）',
        h('small', {}, `きほん ${breakdown.base}${breakdown.itemBonus ? ` ＋${breakdown.itemBonus}` : ''}${breakdown.boost > 1 ? ` ×${breakdown.boost}` : ''}`)),
      rare && h('p', { class: 'extra' }, `${rare}ブロック ゲット`));
    renderInfo();
  });
  game.on('milestone', ({ altitude: m }) => {
    if (game.phase === 'correct' || game.phase === 'clockCorrect') card.append(h('p', { class: 'extra' }, `${meters(m)}m とっぱ！`));
  });
  game.on('clock:correct', ({ answer, block, combo, breakdown }) => {
    const rare = { crystal: 'クリスタル', aurora: 'オーロラ', galaxy: 'ギンガ' }[block.rarity];
    setCard('good clock-good',
      h('p', { class: 'cheer' }, combo >= 5 ? 'すごい！' : 'せいかい！'),
      h('p', { class: 'gain' }, formatTime(answer), h('span', {}, `+${block.gain}m`)),
      breakdown.activeItems.length > 0 && h('p', { class: 'bonus' }, '（アイテムボーナス!）',
        h('small', {}, `きほん ${breakdown.base}${breakdown.itemBonus ? ` ＋${breakdown.itemBonus}` : ''}${breakdown.boost > 1 ? ` ×${breakdown.boost}` : ''}`)),
      rare && h('p', { class: 'extra' }, `${rare}ブロック ゲット`));
    renderInfo();
  });
  game.on('clock:incorrect', (e) => {
    confirmAt = performance.now();
    clockPlay.showMiss(e, next);
    sound.wrong();
    renderInfo();
  });
  game.on('clock:end', ({ answered, correct, gained }) => {
    if (answered === 0) {
      showTitle('また あそぼうね');
      return;
    }
    setCard('result',
      h('p', { class: 'cheer' }, answered === correct ? 'ぜんもん せいかい！' : 'おつかれさま！'),
      h('p', { class: 'score' }, h('b', {}, String(correct)), ` / ${answered}問`),
      h('p', { class: 'extra' }, `+${meters(gained)}m つみました`));
  });
  game.on('speed:correct', renderInfo);
  game.on('speed:incorrect', renderInfo);
  game.on('reward', celebrate);

  game.on('answer:incorrect', ({ given, answer, expression }) => {
    confirmAt = performance.now();
    const [left] = expression.split(' = ');
    setCard('bad',
      h('p', { class: 'cheer' }, 'ざんねん… ', h('small', {}, `きみのこたえ ${given}`)),
      h('p', { class: `expression ${expression.length > 34 ? 'long' : ''}` }, `${left.replaceAll('-', '−')} = `, h('b', {}, String(answer))),
      h('button', { type: 'button', class: 'primary', onclick: next }, 'つぎへ'));
    sound.wrong();
    renderInfo();
  });

  game.on('set:end', ({ answered, correct, completed }) => {
    if (!completed && answered === 0) {
      showTitle('また あそぼうね');
      return;
    }
    setCard('result',
      h('p', { class: 'cheer' }, answered === correct ? 'ぜんもん せいかい！' : 'おつかれさま！'),
      h('p', { class: 'score' }, h('b', {}, String(correct)), ` / ${answered}問`));
  });

  game.on('speed:end', ({ settings, answered, correct, maxCombo, gained, best, isBestCorrect, isBestCombo, completed }) => {
    if (!completed && answered === 0) {
      showTitle('また あそぼうね');
      return;
    }
    speedResult = true;
    draft.speed = settings;
    if (completed) {
      guardUntil = performance.now() + END_GUARD;
      home.inert = true;
      setTimeout(() => { home.inert = false; }, END_GUARD);
    }
    const stat = (label, value, unit, isBest) => h('div', { class: isBest ? 'best' : '' }, h('span', {}, label), h('b', {}, value, h('small', {}, unit)));
    setCard('result speed-result',
      h('p', { class: 'cheer' }, completed ? '60びょう おわり！' : 'とちゅうで おしまい'),
      h('div', { class: 'stats' },
        stat('せいかい', String(correct), 'もん', isBestCorrect),
        stat('さいだいコンボ', String(maxCombo), 'れんぞく', isBestCombo),
        stat('かくとく高度', `+${meters(gained)}`, 'm')),
      isBestCorrect || isBestCombo
        ? h('p', { class: 'extra' }, '🎉 じこベスト こうしん！')
        : h('p', { class: 'best-note' }, `じこベスト ${best.correct}もん ・ ${best.combo}れんぞく`));
    renderHome();
    renderInfo();
  });

  game.on('slot', () => {
    hideToast();
    draft.value = game.slot.settings;
    draft.speed = game.slot.speed.settings;
    draft.clock = game.slot.clock.level;
    renderHome();
    renderInfo();
  });

  showTitle();

  return {
    stage,
    /** 毎フレーム（メニューを開いている間は呼ばない） */
    update: (dt) => speedPlay.update(dt),
    /** メニューを開いている間は出題を止める */
    get paused() {
      return drawer.open;
    },
  };
}
