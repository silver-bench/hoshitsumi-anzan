// ゲーム進行。render / ui はこの公開APIとイベントだけを使う。
import { CHAR_DISPLAYS, CHARACTERS, LAYERS, UNLOCKS } from './config.js';
import { applyCorrect, applyIncorrect, normalizeEquipped } from './progress.js';
import { generateQuestion } from './questions.js';
import { createSaveStore } from './save.js';
import { isEndless, normalizeSettings } from './settings.js';
import { createTimeline } from './timeline.js';

/**
 * phase: idle → ready → flashing → answering → correct | confirm → ready … → complete
 * confirm は不正解後の「つぎへ」待ち。correct も演出が終わったら next() で進める。
 */
export function createGame({ store = createSaveStore(), rng = Math.random } = {}) {
  const listeners = new Map();
  let slotNumber = store.getActiveSlot();
  let { data: slot, status: loadStatus } = store.load(slotNumber);
  let phase = 'idle';
  let settings = slot.settings;
  let question = null;
  let timeline = null;
  let result = { answered: 0, correct: 0 };

  const emit = (type, detail = {}) => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn(detail);
  };
  const setPhase = (next) => {
    phase = next;
    emit('phase', { phase });
  };
  const commit = (next) => {
    slot = next;
    store.save(slotNumber, slot);
  };
  const prepare = () => {
    question = generateQuestion(settings, rng);
    timeline = createTimeline(settings);
    setPhase('ready');
  };
  const finish = (completed) => {
    question = null;
    timeline = null;
    phase = 'complete';
    emit('phase', { phase });
    emit('set:end', { ...result, completed });
  };
  const openSlot = (n) => {
    slotNumber = n;
    ({ data: slot, status: loadStatus } = store.load(n));
    settings = slot.settings;
    question = null;
    timeline = null;
    result = { answered: 0, correct: 0 };
    phase = 'idle';
    emit('phase', { phase });
    emit('slot', { slot: n, status: loadStatus });
  };

  return {
    get phase() {
      return phase;
    },
    /** 現在のスロットデータ（凍結済み・読み取り専用） */
    get slot() {
      return slot;
    },
    get slotNumber() {
      return slotNumber;
    },
    get loadStatus() {
      return loadStatus;
    },
    get settings() {
      return settings;
    },
    get question() {
      return question;
    },
    get result() {
      return { ...result };
    },
    get flash() {
      return timeline?.current ?? null;
    },
    get persistent() {
      return store.persistent;
    },

    /** イベント購読。戻り値を呼ぶと解除 */
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },

    /** セット開始。省略した項目は前回の設定を引き継ぐ */
    startSet(changes = {}) {
      settings = normalizeSettings({ ...slot.settings, ...changes });
      commit(Object.freeze({ ...slot, settings }));
      result = { answered: 0, correct: 0 };
      prepare();
    },

    /** ready → flashing。カウントダウン演出などが終わってから呼ぶ */
    beginFlash() {
      if (phase !== 'ready') return false;
      setPhase('flashing');
      return true;
    },

    /** 毎フレーム呼ぶ。delta は秒 */
    tick(delta) {
      if (phase !== 'flashing') return;
      for (const { phase: part, index } of timeline.tick(delta)) {
        if (part === 'show') {
          const isBase = question.mode === 'sub' && index === 0;
          emit('flash:show', { index, value: question.terms[index], isBase });
        } else if (part === 'blank') {
          emit('flash:blank', { index });
        } else {
          setPhase('answering');
        }
        if (phase !== 'flashing') return; // 受け手がセットを中断した場合
      }
    },

    /** 回答。受け付けられない状態・空欄・数字以外なら null、それ以外は正誤を返す */
    submitAnswer(input) {
      if (phase !== 'answering') return null;
      const text = String(input).trim();
      if (!/^-?\d+$/.test(text)) return null;
      const given = Number(text);
      const { answer, expression, exactZero } = question;
      result.answered += 1;

      if (given !== answer) {
        const lostCombo = slot.combo;
        commit(applyIncorrect(slot));
        phase = 'confirm';
        emit('phase', { phase });
        emit('answer:incorrect', { given, answer, expression, lostCombo });
        return false;
      }

      result.correct += 1;
      const outcome = applyCorrect(slot, settings);
      commit(outcome.slot);
      const { altitude, combo, layer, tower } = outcome.slot;
      phase = 'correct';
      emit('phase', { phase });
      emit('answer:correct', {
        answer,
        expression,
        exactZero,
        block: outcome.block,
        blockIndex: tower.length - 1,
        altitude,
        combo,
      });
      for (const m of outcome.milestones) emit('milestone', { altitude: m });
      if (outcome.layerChanged) emit('layer', { layer, id: LAYERS[layer] });
      for (const id of outcome.newParts) emit('unlock', UNLOCKS.find((u) => u.id === id));
      return true;
    },

    /** correct / confirm から次の問題へ。規定数に達していればセット終了 */
    next() {
      if (phase !== 'correct' && phase !== 'confirm') return false;
      if (!isEndless(settings) && result.answered >= settings.setSize) finish(true);
      else prepare();
      return true;
    },

    /** セットを途中で終える（エンドレスの終了もこれ）。出題中の問題は数えず、コンボも変えない */
    endSet() {
      if (phase === 'idle' || phase === 'complete') return false;
      finish(false);
      return true;
    },

    listSlots: () => store.list(),
    /** スロット切替。進行中のセットは破棄する */
    selectSlot(n) {
      store.setActiveSlot(n);
      openSlot(n);
    },
    deleteSlot(n) {
      store.remove(n);
      if (n === slotNumber) openSlot(n);
    },

    /** 着せ替え。未解放・不明な指定は false */
    setEquipped(character, part, on) {
      if (!CHARACTERS.includes(character) || !slot.unlocked.includes(part)) return false;
      const wanted = {
        ...slot.equipped,
        [character]: { ...slot.equipped[character], [part]: on === true },
      };
      commit(Object.freeze({ ...slot, equipped: normalizeEquipped(wanted, slot.unlocked) }));
      emit('appearance', { equipped: slot.equipped, charDisplay: slot.charDisplay });
      return true;
    },
    setCharDisplay(charDisplay) {
      if (!CHAR_DISPLAYS.includes(charDisplay)) return false;
      commit(Object.freeze({ ...slot, charDisplay }));
      emit('appearance', { equipped: slot.equipped, charDisplay });
      return true;
    },
  };
}
