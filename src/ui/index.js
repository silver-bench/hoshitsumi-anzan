// 画面と入力。ゲームは公開APIとイベントだけを使い、描画の内部には触れない。
import { isEndless, MILESTONE, MODE_LABELS, MODES, normalizeSettings, PRESETS } from '../core/index.js';
import { choices, h } from './dom.js';
import { createDrawer, layerName, setSizeLabel } from './drawer.js';
import './style.css';

const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'del', '0', 'ok'];
const MAX_INPUT = 6;

/**
 * actions: { start(settings), submit(text), next(), end(), overview(on) }
 */
export function createUI({ root, game, sound, actions }) {
  // 次のセットに使う設定。開始するまで保存されない
  const draft = {
    value: game.slot.settings,
    change(changes) {
      draft.value = normalizeSettings({ ...draft.value, ...changes });
      if (isHome()) renderHome();
    },
  };
  const isHome = () => game.phase === 'idle' || game.phase === 'complete';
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
  const stage = h('section', { class: 'stage', 'aria-label': 'ゲーム画面' }, card, tools);

  const keypad = h('div', { class: 'keypad' }, KEYS.map((k) => {
    const label = k === 'del' ? 'けす' : k === 'ok' ? 'OK' : k;
    return h('button', {
      type: 'button', class: k === 'del' || k === 'ok' ? k : 'num',
      // 連打に強いよう、押した瞬間に反応させる。click はキーボード操作の分だけ拾う
      onpointerdown: (e) => { if (e.button === 0) press(k); },
      onclick: (e) => { if (e.detail === 0) press(k); },
    }, label);
  }));
  const home = h('div', { class: 'home' });
  const panel = h('section', { class: 'panel', 'aria-label': '操作パネル' }, keypad, home);

  const drawer = createDrawer({
    game, draft,
    onStart: () => start(),
    onEnd: () => actions.end(),
    onToggle: (open) => {
      root.classList.toggle('drawer-open', open);
      if (open) setOverview(false);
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
    overviewButton.disabled = game.phase === 'flashing' || game.phase === 'ready' || game.phase === 'correct';
  }

  function renderInfo() {
    const { slot, settings, result } = game;
    altitude.replaceChildren(String(slot.altitude), h('small', {}, 'm'));
    layerText.textContent = layerName(slot.layer);
    gauge.style.width = `${slot.altitude % MILESTONE}%`;
    comboText.textContent = slot.combo >= 2 ? `${slot.combo}れんぞく` : '';
    const n = result.answered + (game.phase === 'correct' || game.phase === 'confirm' ? 0 : 1);
    progress.textContent = isHome() ? `ブロック ${slot.tower.length}こ` : isEndless(settings) ? `${n}問め` : `${n} / ${settings.setSize}問`;
  }

  function renderHome() {
    const s = draft.value;
    const detail = `${s.digits}桁 ・ ${s.terms}口 ・ 1口 ${s.seconds}秒 ・ ${setSizeLabel(s.setSize)}`;
    const levels = [...Object.entries(PRESETS).map(([id, p]) => [id, p.label]), ...(s.preset === 'custom' ? [['custom', 'カスタム']] : [])];
    home.replaceChildren(
      choices('モード', MODES.map((m) => [m, m === 'mix' ? 'ミックス' : MODE_LABELS[m]]), s.mode, (mode) => draft.change({ mode }), 'modes'),
      choices('むずかしさ', levels, s.preset, (preset) => draft.change({ preset }), 'levels'),
      h('p', { class: 'detail' }, detail),
      h('button', { type: 'button', class: 'primary start', onclick: () => start() }, game.phase === 'complete' ? 'もういちど' : 'スタート'),
      h('div', { class: 'links' },
        h('button', { type: 'button', class: 'plain', onclick: () => drawer.set(true, 'settings') }, 'せってい'),
        h('button', { type: 'button', class: 'plain', onclick: () => drawer.set(true, 'dress') }, 'きせかえ'),
        h('button', { type: 'button', class: 'plain', onclick: () => drawer.set(true, 'slots') }, 'セーブ')),
      !game.persistent && h('p', { class: 'warn' }, 'このブラウザでは記録を保存できません'));
    for (const c of [...home.childNodes]) if (c.nodeType === 3) c.remove();
  }

  const setCard = (kind, ...children) => {
    card.className = `card ${kind}`;
    card.replaceChildren(...children.filter(Boolean));
  };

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
    actions.start(draft.value);
  }

  function press(k) {
    if (drawer.open) return;
    if (overview) setOverview(false);
    if (game.phase === 'confirm') {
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
      return;
    }
    if (drawer.open) return;
    if (/^[0-9]$/.test(e.key)) {
      press(e.key);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      press('del');
    } else if (e.key === 'Enter') {
      const onButton = e.target instanceof HTMLButtonElement;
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
    root.dataset.phase = phase;
    if (phase === 'ready') {
      input = '';
      setOverview(false);
      sound.ready();
      setCard('ready', h('p', {}, 'よーく みてね'));
    } else if (phase === 'answering') {
      showInput();
    } else if (phase === 'idle') {
      setCard('title', h('h1', {}, 'ホシツミ', h('span', {}, '暗算')), h('p', {}, 'かずを たして、星を つもう'));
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

  game.on('answer:correct', ({ answer, block, combo, exactZero }) => {
    const rare = { crystal: 'クリスタル', aurora: 'オーロラ', galaxy: 'ギンガ' }[block.rarity];
    setCard('good',
      h('p', { class: 'cheer' }, exactZero ? 'ぴったり 0！' : combo >= 5 ? 'すごい！' : 'せいかい！'),
      h('p', { class: 'gain' }, `${answer}`, h('span', {}, `+${block.gain}m`)),
      rare && h('p', { class: 'extra' }, `${rare}ブロック ゲット`));
    renderInfo();
  });
  game.on('milestone', ({ altitude: m }) => card.append(h('p', { class: 'extra' }, `${m}m とっぱ！`)));
  game.on('unlock', ({ label }) => card.append(h('p', { class: 'extra' }, `きせかえ「${label}」かいほう`)));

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
      setCard('title', h('h1', {}, 'ホシツミ', h('span', {}, '暗算')), h('p', {}, 'また あそぼうね'));
      return;
    }
    setCard('result',
      h('p', { class: 'cheer' }, answered === correct ? 'ぜんもん せいかい！' : 'おつかれさま！'),
      h('p', { class: 'score' }, h('b', {}, String(correct)), ` / ${answered}問`));
  });

  game.on('slot', () => {
    draft.value = game.slot.settings;
    renderHome();
    renderInfo();
  });

  root.dataset.phase = game.phase;
  setCard('title', h('h1', {}, 'ホシツミ', h('span', {}, '暗算')), h('p', {}, 'かずを たして、星を つもう'));
  renderHome();
  renderTools();
  renderInfo();

  return {
    stage,
    /** メニューを開いている間は出題を止める */
    get paused() {
      return drawer.open;
    },
  };
}
