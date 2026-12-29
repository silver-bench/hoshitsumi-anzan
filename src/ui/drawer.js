// 管理パネル: 出題設定・着せ替え・セーブ。操作パネルと同じ場所に重ね、3D側は隠さない。
import {
  CHAR_DISPLAYS, CHARACTERS, ENDLESS, LAYERS, LIMITS, MODE_LABELS, MODES, PRESETS, SET_SIZES, UNLOCKS,
} from '../core/index.js';
import { choices, h } from './dom.js';

export const CHAR_NAMES = { all: '3体みんな', hoshinoko: 'ホシノコ', tsumirobo: 'ツミロボ', tobodori: 'トボドリ' };
const LAYER_NAMES = { sunrise: 'あさやけの空', bluesky: 'あおぞら', sunset: 'ピーチの夕やけ', aurora: 'オーロラの空', galaxy: 'ほしの海' };
export const layerName = (index) => LAYER_NAMES[LAYERS[index]];
export const setSizeLabel = (n) => (n === ENDLESS ? 'エンドレス' : `${n}問`);
const TABS = [['settings', 'せってい'], ['dress', 'きせかえ'], ['slots', 'セーブ']];

export function createDrawer({ game, draft, onStart, onEnd, onToggle }) {
  let tab = 'settings';
  let open = false;
  let dressing = CHARACTERS[0];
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

  const views = {
    settings() {
      const s = draft.value;
      const update = (changes) => {
        draft.change(changes);
        render();
      };
      const playing = game.phase !== 'idle' && game.phase !== 'complete';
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
        h('div', { class: 'drawer-actions' },
          h('button', { type: 'button', class: 'primary', onclick: () => { set(false); onStart(); } }, playing ? 'このせっていで はじめから' : 'このせっていで スタート'),
          playing && h('button', { type: 'button', class: 'plain', onclick: () => { set(false); onEnd(); } }, 'セットをやめる')),
      ];
    },

    dress() {
      const { slot } = game;
      return [
        h('h3', {}, 'だれを出す？'),
        choices('表示するキャラ', CHAR_DISPLAYS.map((c) => [c, CHAR_NAMES[c]]), slot.charDisplay, (c) => {
          game.setCharDisplay(c);
          if (c !== 'all') dressing = c;
          render();
        }),
        h('h3', {}, 'きせかえ'),
        slot.charDisplay === 'all' && choices('着せ替えるキャラ', CHARACTERS.map((c) => [c, CHAR_NAMES[c]]), dressing, (c) => {
          dressing = c;
          render();
        }),
        h('div', { class: 'parts' }, UNLOCKS.map(({ id, label, altitude }) => {
          const ready = slot.unlocked.includes(id);
          const on = slot.equipped[dressing][id];
          return h('button', {
            type: 'button', disabled: !ready, 'aria-pressed': String(on),
            onclick: () => {
              game.setEquipped(dressing, id, !on);
              render();
            },
          }, h('strong', {}, label), h('span', {}, ready ? (on ? 'つけている' : 'はずしている') : `${altitude}m で かいほう`));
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
              h('span', {}, empty ? 'まだ つんでいません' : `${s.altitude}m ・ ${s.blocks}こ ・ ${layerName(s.layer)}`),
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
    tabs.replaceChildren(...TABS.map(([id, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(id === tab), onclick: () => { tab = id; deleting = 0; render(); body.scrollTop = 0; } }, label)));
    body.replaceChildren(...views[tab]().flat().filter(Boolean));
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
