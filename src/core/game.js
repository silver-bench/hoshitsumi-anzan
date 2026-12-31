// ゲーム進行。render / ui はこの公開APIとイベントだけを使う。
import { CLOCK_LEVELS, clockAdvice, classifyClockMistake, generateClockQuestion, isClockAnswer, normalizeClockLevel } from './clock.js';
import { CHAR_DISPLAYS, CHARACTERS, LAYERS, SPEED_LEVELS, UNLOCKS } from './config.js';
import { normalizeItems } from './items.js';
import {
  ACTION_RANDOM, applyLegacyPart, canWear, legacyEquipped, normalizeOutfit, pickAction,
} from './outfit.js';
import { applyBlock, applyCorrect, applyIncorrect } from './progress.js';
import { generateQuestion } from './questions.js';
import { ITEM_SLOTS, STAGES } from './roadmap.js';
import { createSaveStore } from './save.js';
import { isEndless, normalizeSettings } from './settings.js';
import {
  createSpeedSession, normalizeSpeedSettings, speedBaseGain, speedRecord, updateSpeedRecord,
} from './speed.js';
import { createTimeline } from './timeline.js';

/**
 * phase: idle → ready → flashing → answering → correct | confirm → ready … → complete
 * confirm は不正解後の「つぎへ」待ち。correct も演出が終わったら next() で進める。
 * スピード計算は startSpeed() で idle / complete → speed → complete（ready などは通らない）。
 * とけいよみは startClock() で clock → clockCorrect | clockConfirm → next() → clock …。endSet() で complete。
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
  let session = null; // スピード計算の進行中だけ
  let speedGained = 0; // スピード計算1回で積んだ高度
  let recordBefore = null; // スピード計算を始めたときの自己ベスト
  let clock = null; // とけいよみの進行中だけ { level, question, answered, correct, gained }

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
  const changeOutfit = (outfit) => {
    const next = normalizeOutfit(outfit, slot.unlocks.parts);
    commit(Object.freeze({ ...slot, outfit: next, equipped: legacyEquipped(next) }));
    emitAppearance();
  };
  const emitAppearance = () =>
    emit('appearance', {
      equipped: slot.equipped,
      charDisplay: slot.charDisplay,
      outfit: slot.outfit,
      action: slot.action,
    });
  /** ブロックを積んだ結果の節目と解放を知らせる（両モード共通） */
  const emitProgress = ({ slot: { layer, stage }, ...outcome }) => {
    for (const m of outcome.milestones) emit('milestone', { altitude: m });
    if (outcome.layerChanged) emit('layer', { layer, id: LAYERS[layer] });
    for (const id of outcome.newParts) emit('unlock', UNLOCKS.find((u) => u.id === id));
    if (outcome.stageChanged) emit('stage', { stage, ...STAGES[stage] });
    for (const reward of outcome.rewards) emit('reward', reward);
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
  const finishSpeed = (completed) => {
    const { settings: played, answered, correct, maxCombo } = session.state;
    session = null;
    const best = speedRecord(slot.speed, played);
    const summary = {
      settings: played,
      answered,
      correct,
      maxCombo,
      gained: speedGained,
      best,
      isBestCorrect: best.correct > recordBefore.correct,
      isBestCombo: best.combo > recordBefore.combo,
      completed,
    };
    phase = 'complete';
    emit('phase', { phase });
    emit('speed:end', summary);
  };
  const askClock = (previous = null) => {
    clock.question = generateClockQuestion(clock.level, rng, previous);
    setPhase('clock');
  };
  const finishClock = () => {
    const { level, answered, correct, gained } = clock;
    clock = null;
    phase = 'complete';
    emit('phase', { phase });
    emit('clock:end', { level, answered, correct, gained });
  };
  const tickSpeed = (delta) => {
    const current = session;
    for (const type of current.tick(delta)) {
      if (session !== current) return; // 受け手が中断した場合
      if (type === 'end') finishSpeed(true);
      else emit('speed:burst:end');
    }
  };
  const judgeSpeed = (outcome) => {
    if (outcome === null) return null;
    const { isCorrect, given, question: asked, seconds, combo, inBurst } = outcome;
    const { settings: played, ...state } = session.state;
    const { answer, expression, exactZero } = asked;
    if (!isCorrect) {
      emit('speed:incorrect', { given, answer, expression, lostCombo: outcome.lostCombo, next: state.question });
      return false;
    }
    const applied = applyBlock(slot, {
      mode: asked.op,
      base: speedBaseGain(played.level, seconds),
      points: SPEED_LEVELS[played.level].points,
      combo,
      answer,
      inBurst,
      // 1問ごとに記録するので、途中でタブを閉じても自己ベストが残る
      changes: { speed: updateSpeedRecord(slot.speed, played, state) },
    });
    commit(applied.slot);
    speedGained += applied.block.gain;
    emit('speed:correct', {
      answer,
      expression,
      exactZero,
      block: applied.block,
      blockIndex: applied.slot.tower.length - 1,
      altitude: applied.slot.altitude,
      breakdown: applied.breakdown,
      combo,
      gauge: state.gauge,
      burst: state.burst,
      extended: outcome.extended,
      next: state.question,
    });
    if (outcome.burstStarted) emit('speed:burst:start', { ...state.burst });
    emitProgress(applied);
    return true;
  };
  const openSlot = (n) => {
    session = null;
    clock = null;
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
    /** スピード計算の状態（残り時間・問題・コンボ・ゲージ・バースト）。進行中でなければ null */
    get speed() {
      return session?.state ?? null;
    },
    /** とけいよみの状態（出題・正解数など）。進行中でなければ null */
    get clock() {
      return clock && Object.freeze({ ...clock });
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
      session = null;
      clock = null;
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
      if (session) {
        tickSpeed(delta);
        return;
      }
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
      const outcome = applyCorrect(slot, settings, answer);
      commit(outcome.slot);
      const { altitude, combo, tower } = outcome.slot;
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
        breakdown: outcome.breakdown,
      });
      emitProgress(outcome);
      return true;
    },

    /** correct / confirm から次の問題へ。規定数に達していればセット終了 */
    next() {
      if (phase === 'clockCorrect' || phase === 'clockConfirm') {
        askClock(clock.question);
        return true;
      }
      if (phase !== 'correct' && phase !== 'confirm') return false;
      if (!isEndless(settings) && result.answered >= settings.setSize) finish(true);
      else prepare();
      return true;
    },

    /** セットを途中で終える（エンドレスの終了もこれ）。出題中の問題は数えず、コンボも変えない */
    endSet() {
      if (session) {
        finishSpeed(false);
        return true;
      }
      if (clock) {
        finishClock();
        return true;
      }
      if (phase === 'idle' || phase === 'complete') return false;
      finish(false);
      return true;
    },

    /**
     * スピード計算を始める（その瞬間から60秒）。省略した項目は前回の設定を引き継ぐ。
     * カウントダウンなどの前置きは、呼ぶ前に済ませる。フラッシュ暗算のコンボには触れない
     */
    startSpeed(changes = {}) {
      const next = normalizeSpeedSettings({ ...slot.speed.settings, ...changes });
      question = null;
      timeline = null;
      clock = null;
      commit(Object.freeze({ ...slot, speed: Object.freeze({ ...slot.speed, settings: next }) }));
      recordBefore = speedRecord(slot.speed, next);
      speedGained = 0;
      session = createSpeedSession(next, rng);
      setPhase('speed');
    },
    /** タブが隠れた・メニューを開いたときに true、戻ったら false。停止中は回答も受け付けない */
    setSpeedPaused(on) {
      if (!session) return false;
      session.setPaused(on);
      return true;
    },
    /** 入力中の数字。autoSubmit がONで桁数がそろえば判定して true / false、それ以外は null */
    inputSpeed: (text) => (session ? judgeSpeed(session.input(text)) : null),
    /** 「OK」での答え合わせ。受け付けられなければ null */
    submitSpeed: (text) => (session ? judgeSpeed(session.submit(text)) : null),

    /** とけいよみを始める。時間制限はない。level を省略すると前回のレベル */
    startClock(changes = {}) {
      const level = normalizeClockLevel(changes.level ?? slot.clock.level);
      session = null;
      question = null;
      timeline = null;
      commit(Object.freeze({ ...slot, clock: Object.freeze({ ...slot.clock, level }) }));
      clock = { level, question: null, answered: 0, correct: 0, gained: 0 };
      askClock();
    },
    /** とけいよみの回答。受け付けられなければ null、それ以外は正誤を返す */
    submitClock(given) {
      if (phase !== 'clock') return null;
      const { hour, minute } = given ?? {};
      if (!Number.isInteger(hour) || hour < 1 || hour > 12 || !Number.isInteger(minute) || minute < 0 || minute > 59) return null;
      const asked = clock.question;
      const { answer } = asked;
      clock.answered += 1;

      if (!isClockAnswer(given, answer)) {
        const lostCombo = slot.clock.combo;
        commit(Object.freeze({ ...slot, clock: Object.freeze({ ...slot.clock, combo: 0 }) }));
        setPhase('clockConfirm');
        emit('clock:incorrect', {
          given: { hour, minute },
          question: asked,
          answer,
          mistake: classifyClockMistake(given, answer),
          advice: clockAdvice(asked, given),
          lostCombo,
        });
        return false;
      }

      const combo = slot.clock.combo + 1;
      const { base, points } = CLOCK_LEVELS[asked.level];
      const outcome = applyBlock(slot, {
        mode: 'clock',
        base,
        points,
        combo,
        answer: null,
        changes: { clock: Object.freeze({ ...slot.clock, combo }) },
      });
      commit(outcome.slot);
      clock.correct += 1;
      clock.gained += outcome.block.gain;
      setPhase('clockCorrect');
      emit('clock:correct', {
        question: asked,
        answer,
        exactZero: false,
        block: outcome.block,
        blockIndex: outcome.slot.tower.length - 1,
        altitude: outcome.slot.altitude,
        combo,
        breakdown: outcome.breakdown,
      });
      emitProgress(outcome);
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

    /** 着せ替え4枠（color / hat / face / back）。外すときは 'basic' / 'none'。未解放・不明な指定は false */
    setOutfit(character, part, id) {
      if (!CHARACTERS.includes(character) || !canWear(part, id, slot.unlocks.parts)) return false;
      changeOutfit({ ...slot.outfit, [character]: { ...slot.outfit[character], [part]: id } });
      return true;
    },
    /** 特殊アイテム（plus / boost）。外すときは null。次の正解から効く */
    setItem(itemSlot, id) {
      if (!ITEM_SLOTS.includes(itemSlot)) return false;
      const items = normalizeItems({ ...slot.items, [itemSlot]: id }, slot.unlocks.items);
      if (items[itemSlot] !== id) return false;
      commit(Object.freeze({ ...slot, items }));
      emit('items', { items });
      return true;
    },
    /** 'random'（おまかせ）か、解放済みアクションの id（お気に入り固定） */
    setAction(action) {
      if (action !== ACTION_RANDOM && !slot.unlocks.actions.includes(action)) return false;
      commit(Object.freeze({ ...slot, action }));
      emitAppearance();
      return true;
    },
    /** 今回演じるアクション { id, label, actor }。未解放なら null */
    pickAction: () => pickAction(slot, rng),

    /** 旧3パーツ（color / hat / ring）のON/OFF。Phase 3B/3C までの互換用 */
    setEquipped(character, part, on) {
      if (!CHARACTERS.includes(character) || !slot.unlocked.includes(part)) return false;
      changeOutfit({
        ...slot.outfit,
        [character]: applyLegacyPart(slot.outfit[character], part, on === true),
      });
      return true;
    },
    setCharDisplay(charDisplay) {
      if (!CHAR_DISPLAYS.includes(charDisplay)) return false;
      commit(Object.freeze({ ...slot, charDisplay }));
      emitAppearance();
      return true;
    },
  };
}
