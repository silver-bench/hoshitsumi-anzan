// 管理パネル: 出題設定・着せ替え・アイテム・アクション・ロードマップ・セーブ。操作パネルと同じ場所に重ね、3D側は隠さない。
import {
  ACTION_RANDOM, ACTIONS, CHAR_DISPLAYS, CHARACTERS, ENDLESS, ITEMS, LIMITS, MODE_LABELS, MODES, PART_DEFAULTS, PART_SLOTS,
  PARTS, PRESETS, ROADMAP, roadmapProgress, SET_SIZES, STAGES, TROPHIES,
} from '../core/index.js';
import { choices, h } from './dom.js';
import { autoSwitch, clockChoices, kindSwitch, levelChoices, opChoices } from './setup.js';

export const CHAR_NAMES = { all: '3体みんな', hoshinoko: 'ホシノコ', tsumirobo: 'ツミロボ', tobodori: 'トボドリ' };
export const stageName = (index) => STAGES[index].label;
export const meters = (n) => n.toLocaleString('ja-JP');
const SLOT_NAMES = { color: 'カラー', hat: 'あたま', face: 'かお', back: 'せなか' };
export const setSizeLabel = (n) => (n === ENDLESS ? 'エンドレス' : `${n}問`);
const TABS = [['settings', 'せってい'], ['dress', 'きせかえ'], ['items', 'アイテム'], ['actions', 'アクション'], ['road', 'ロードマップ'], ['slots', 'セーブ']];

/** 効果の説明。数値は core の定義から作る */
function itemEffect({ bonus, zeroBonus, comboFrom, comboBonus, multiplier, shortensRare }) {
  if (zeroBonus) return `こたえが 0なら +${zeroBonus}m、ほかは +${bonus}m`;
  if (comboFrom) return `${comboFrom}れんぞくから +${comboBonus}m`;
  if (shortensRare) return `高さ ${multiplier}倍 ＋ レアブロックが 出やすい`;
  return multiplier ? `高さ ${multiplier}倍` : `いつでも +${bonus}m`;
}

export function createDrawer({ game, draft, onStart, onEnd, onToggle, onPreview }) {
  let tab = 'settings';
  let open = false;
  let dressing = CHARACTERS[0];
  let slotTab = PART_SLOTS[0];
  let deleting = 0; // 削除の確認中のスロット
  let opener = null;

  const body = h('div', { class: 'drawer-body' });
  const tabs = h('div', { class: 'drawer-tabs' });
  const el = h('section', { class: 'drawer', 'aria-label': 'メニュー', inert: true },
    h('header', {}, tabs, h('button', { type: 'button', class: 'close', 'aria-label': 'メニューをとじる', onclick: () => set(false) }, '×')),
    body);

  function slider(label, key, step, format) {
    const [min, max] = LIMITS[key];
    const value = h('output', {}, format(draft.value[key]));
    const input = h('input', {
      type: 'range', min, max, step, value: draft.value[key], 'aria-label': label,
      oninput: () => {
        // 数値を動かしたら自由カスタムに切り替わる
        draft.change({ preset: 'custom', [key]: Number(input.value) });
        value.textContent = format(draft.value[key]);
        for (const b of body.querySelectorAll('.presets button')) b.setAttribute('aria-pressed', String(b.textContent === 'カスタム'));
      },
    });
    return h('label', { class: 'slider' }, h('span', {}, label, value), input);
  }

  /** 選択タイル。未解放なら押せず「◯◯mで解放」と出す */
  function tile({ label, altitude, on, state, detail, icon, pick }) {
    const ready = altitude <= game.slot.altitude;
    return h('button', {
      type: 'button', disabled: !ready, 'aria-pressed': String(on),
      onclick: () => {
        pick();
        render();
      },
    }, icon, h('strong', {}, label), detail && h('span', {}, detail),
    (on || !ready) && h('span', { class: 'state' }, ready ? state : `${meters(altitude)}mで解放`));
  }

  function flashSettings() {
    const s = draft.value;
    const update = (changes) => {
      draft.change(changes);
      render();
    };
    return [
      h('h3', {}, 'モード'),
      choices('モード', MODES.map((m) => [m, MODE_LABELS[m]]), s.mode, (mode) => update({ mode })),
      h('h3', {}, 'むずかしさ'),
      choices('むずかしさ', [...Object.entries(PRESETS).map(([id, p]) => [id, p.label]), ['custom', 'カスタム']], s.preset, (preset) => update({ preset }), 'presets'),
      slider('けた数', 'digits', 1, (v) => `${v}桁`),
      slider('口数', 'terms', 1, (v) => `${v}口`),
      slider('はやさ', 'seconds', 0.05, (v) => `1口 ${v.toFixed(2)}秒`),
      h('h3', {}, '1セット'),
      choices('1セット', SET_SIZES.map((n) => [n, setSizeLabel(n)]), s.setSize, (setSize) => update({ setSize })),
      s.mode === 'mix' && h('label', { class: 'check' },
        h('input', { type: 'checkbox', ...(s.allowNegative ? { checked: true } : {}), onchange: (e) => draft.change({ allowNegative: e.target.checked }) }),
        'とちゅうでマイナスになってもよい'),
    ];
  }

  function speedSettings() {
    const update = (changes) => {
      draft.changeSpeed(changes);
      render();
    };
    return [
      h('h3', {}, 'けいさん'),
      opChoices(draft.speed, update),
      h('h3', {}, 'むずかしさ'),
      levelChoices(draft.speed, update),
      h('h3', {}, 'こたえあわせ'),
      autoSwitch(draft.speed, update),
      h('p', { class: 'note' }, draft.speed.autoSubmit ? 'こたえと おなじ けた数を いれたら、すぐ こたえあわせ します。' : 'OK を おしたら こたえあわせ します。'),
    ];
  }

  function clockSettings() {
    return [
      h('h3', {}, 'むずかしさ'),
      clockChoices(draft.clock, (level) => {
        draft.changeClock(level);
        render();
      }),
      h('p', { class: 'note' }, 'じかん せいげんは ありません。やめるときは「とけいよみを おわる」。'),
    ];
  }

  const views = {
    settings() {
      const playing = game.phase !== 'idle' && game.phase !== 'complete';
      return [
        h('h3', {}, 'あそびかた'),
        kindSwitch(draft.kind, (kind) => {
          draft.setKind(kind);
          render();
        }),
        ...(draft.kind === 'speed' ? speedSettings() : draft.kind === 'clock' ? clockSettings() : flashSettings()),
        h('div', { class: 'drawer-actions' },
          h('button', { type: 'button', class: 'primary', onclick: () => { set(false); onStart(); } }, playing ? 'このせっていで はじめから' : 'このせっていで スタート'),
          playing && h('button', { type: 'button', class: 'plain', onclick: () => { set(false); onEnd(); } }, game.phase === 'speed' ? 'とちゅうで やめる' : game.clock ? 'とけいよみを おわる' : 'セットをやめる')),
      ];
    },

    dress() {
      const { slot } = game;
      const wear = slot.outfit[dressing];
      const none = { id: PART_DEFAULTS[slotTab], label: slotTab === 'color' ? 'もとのいろ' : 'なし', altitude: 0 };
      return [
        h('div', { class: 'inline' }, h('h3', {}, 'だす'), choices('表示するキャラ', CHAR_DISPLAYS.map((c) => [c, CHAR_NAMES[c]]), slot.charDisplay, (c) => {
          game.setCharDisplay(c);
          if (c !== 'all') dressing = c;
          render();
        }, 'tight')),
        slot.charDisplay === 'all' && h('div', { class: 'inline' }, h('h3', {}, 'きせる'), choices('着せ替えるキャラ', CHARACTERS.map((c) => [c, CHAR_NAMES[c]]), dressing, (c) => {
          dressing = c;
          render();
        }, 'tight')),
        choices('着せ替える場所', PART_SLOTS.map((s) => [s, SLOT_NAMES[s]]), slotTab, (s) => {
          slotTab = s;
          render();
        }, 'segment'),
        h('div', { class: 'parts' }, [none, ...PARTS.filter((p) => p.slot === slotTab)].map((p) =>
          tile({
            ...p,
            icon: slotTab === 'color' ? h('i', { class: `swatch ${p.id}`, 'aria-hidden': 'true' }) : null,
            on: wear[slotTab] === p.id,
            state: 'つけている',
            pick: () => game.setOutfit(dressing, slotTab, p.id),
          }))),
      ];
    },

    items() {
      const { slot } = game;
      const group = (itemSlot, title, note) => [
        h('h3', {}, title, h('small', {}, note)),
        h('div', { class: 'rows' }, [{ id: null, label: 'なし', altitude: 0 }, ...ITEMS.filter((i) => i.slot === itemSlot)].map((i) =>
          tile({ ...i, on: slot.items[itemSlot] === i.id, state: 'そうび中', detail: i.id ? itemEffect(i) : 'つけない', pick: () => game.setItem(itemSlot, i.id) }))),
      ];
      return [
        ...group('plus', 'プラス枠', 'せいかいのたびに たす'),
        ...group('boost', 'ブースト枠', 'たしたあとに かける'),
        h('p', { class: 'note' }, 'もらえる高さ ＝（きほん ＋ プラス）× ブースト。つぎの せいかいから ききます。'),
      ];
    },

    actions() {
      const { slot } = game;
      const seen = ({ actor }) => actor === 'all' || slot.charDisplay === 'all' || slot.charDisplay === actor;
      const list = [{ id: ACTION_RANDOM, label: 'おまかせ', altitude: 0, note: 'かいほうした中から ランダム' }, ...ACTIONS];
      return [
        h('p', { class: 'note' }, '5れんぞく・ぴったり0・100mごとの お祝いで 見られます。'),
        h('div', { class: 'rows' }, list.map((a) => {
          const ready = a.altitude <= slot.altitude;
          const row = tile({
            ...a, on: slot.action === a.id, state: a.actor ? 'お気に入り' : 'えらんでいる',
            detail: a.note ?? (seen(a) ? CHAR_NAMES[a.actor] : `${CHAR_NAMES[a.actor]}を 出しているときだけ`),
            pick: () => game.setAction(a.id),
          });
          return a.actor && ready
            ? h('div', { class: 'with-play' }, row, h('button', { type: 'button', class: 'play', disabled: !seen(a), 'aria-label': `${a.label}を見る`, onclick: () => onPreview(a) }, '▶'))
            : row;
        })),
      ];
    },

    road() {
      const { altitude, unlocks } = game.slot;
      const { current, next, ratio } = roadmapProgress(altitude);
      const [trophy] = TROPHIES;
      const won = unlocks.trophies.includes(trophy.id);
      const name = { part: 'きせかえ', item: 'アイテム', action: 'アクション', trophy: 'トロフィー' };
      return [
        h('div', { class: `trophy${won ? ' won' : ''}` },
          h('span', { class: 'cup', 'aria-hidden': 'true' }, '🏆'),
          h('div', {}, h('strong', {}, trophy.label), h('span', {}, won ? 'おめでとう！ ホシツミ天球に とうたつ' : `あと ${meters(trophy.altitude - altitude)}m`))),
        h('div', { class: 'journey' },
          h('p', {}, h('span', {}, 'いま ', h('b', {}, `${meters(altitude)}m`)), next && h('span', {}, 'つぎ ', h('b', {}, `${meters(next.altitude)}m`))),
          h('div', { class: 'gauge', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.floor(ratio * 100), 'aria-label': 'つぎの節目までの進み' },
            h('i', { style: `width:${ratio * 100}%` })),
          h('p', { class: 'note' }, next ? `あと ${meters(next.altitude - altitude)}m` : 'すべての空を かいほうしました。塔は まだまだ のびます')),
        h('ol', { class: 'road' }, [...ROADMAP].reverse().map((step) => {
          const done = altitude >= step.altitude;
          return h('li', { class: done ? (step === current ? 'here' : 'done') : step === next ? 'next' : 'locked' },
            h('b', {}, `${meters(step.altitude)}m`),
            h('div', {},
              step.sky && h('strong', {}, step.sky.label),
              step.unlocks.map((u) => h('span', {}, `${name[u.type]}: ${u.label}`))));
        })),
      ];
    },

    slots() {
      return [
        h('h3', {}, 'セーブデータ'),
        game.listSlots().map((s) => {
          const current = s.slot === game.slotNumber;
          const empty = s.blocks === 0;
          return h('div', { class: `slot${current ? ' current' : ''}` },
            h('div', {},
              h('strong', {}, `スロット ${s.slot}`),
              h('span', {}, empty ? 'まだ つんでいません' : `${meters(s.altitude)}m ・ ${s.blocks}こ ・ ${stageName(s.stage)}`),
              s.status === 'recovered' && h('span', { class: 'warn' }, 'こわれたデータから復旧しました')),
            deleting === s.slot
              ? h('div', { class: 'slot-actions' },
                h('button', { type: 'button', class: 'danger', onclick: () => { deleting = 0; game.deleteSlot(s.slot); render(); } }, '本当に消す'),
                h('button', { type: 'button', class: 'plain', onclick: () => { deleting = 0; render(); } }, 'やめる'))
              : h('div', { class: 'slot-actions' },
                current ? h('span', { class: 'using' }, 'しようちゅう')
                  : h('button', { type: 'button', class: 'primary', onclick: () => { game.selectSlot(s.slot); render(); } }, 'きりかえる'),
                !empty && h('button', { type: 'button', class: 'plain', onclick: () => { deleting = s.slot; render(); } }, '消す')));
        }),
        h('p', { class: 'note' }, 'セットの とちゅうで きりかえると、そのセットは おわります。'),
        !game.persistent && h('p', { class: 'warn' }, 'このブラウザでは保存できません。ページを閉じると記録が消えます。'),
      ];
    },
  };

  function render() {
    // 選び直しで一覧の位置とフォーカスを失わない
    const at = [...body.querySelectorAll('button')].indexOf(document.activeElement);
    tabs.replaceChildren(...TABS.map(([id, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(id === tab), onclick: () => { tab = id; deleting = 0; render(); body.scrollTop = 0; } }, label)));
    body.replaceChildren(...views[tab]().flat().filter(Boolean));
    if (at >= 0) body.querySelectorAll('button')[at]?.focus({ preventScroll: true });
  }

  function set(next, nextTab = tab) {
    tab = nextTab;
    if (next) render();
    if (next === open) return;
    open = next;
    deleting = 0;
    if (open) opener = document.activeElement;
    el.classList.toggle('open', open);
    el.toggleAttribute('inert', !open);
    if (open) el.querySelector('.close').focus({ preventScroll: true });
    else opener?.focus?.({ preventScroll: true });
    onToggle(open);
  }

  return { el, set, get open() { return open; } };
}
