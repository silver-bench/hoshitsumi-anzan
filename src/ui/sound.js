// 音。Tone.js は起動後に裏で読み込み、最初のタップで鳴らせる状態にする（iOS Safari 対策）。
const KEY = 'hoshitsumi:sound';
const SCALE = ['C', 'D', 'E', 'G', 'A'];
const note = (step, octave) => `${SCALE[step % 5]}${octave + Math.floor(step / 5)}`;

const readOn = () => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};

export function createSound() {
  let on = readOn();
  let Tone = null;
  let kit = null;

  import('tone').then((m) => (Tone = m)).catch((e) => console.warn('音を読み込めませんでした', e));

  function build() {
    Tone.getContext().lookAhead = 0.02; // 数字の表示と音のずれを抑える
    const out = new Tone.Limiter(-3).toDestination();
    const room = new Tone.FeedbackDelay({ delayTime: 0.17, feedback: 0.22, wet: 0.16 }).connect(out);
    // 足し算: 澄んだベル
    const bell = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3.5, modulationIndex: 5, oscillator: { type: 'sine' }, modulation: { type: 'sine' },
      envelope: { attack: 0.002, decay: 0.9, sustain: 0, release: 0.5 },
      modulationEnvelope: { attack: 0.002, decay: 0.28, sustain: 0, release: 0.2 },
      volume: -4,
    }).connect(room);
    // 引き算: 低めの木琴
    const wood = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 4, modulationIndex: 2.4, oscillator: { type: 'sine' }, modulation: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.26, sustain: 0, release: 0.1 },
      modulationEnvelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.05 },
      volume: 3,
    }).connect(out);
    const soft = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' }, envelope: { attack: 0.005, decay: 0.2, sustain: 0, release: 0.12 }, volume: -9,
    }).connect(out);
    const boing = new Tone.MembraneSynth({ pitchDecay: 0.09, octaves: 2.2, envelope: { attack: 0.001, decay: 0.34, sustain: 0, release: 0.1 }, volume: -4 }).connect(out);
    return { bell, wood, soft, boing };
  }

  /** タップ・キー入力のたびに呼ぶ。止められた音声の再開も兼ねる */
  function unlock() {
    if (!Tone) return;
    const context = Tone.getContext();
    if (context.state !== 'running') Tone.start().catch(() => {});
    if (!kit) {
      kit = build();
      Tone.getDestination().mute = !on;
    }
  }
  for (const type of ['touchend', 'pointerup', 'click', 'keydown']) {
    window.addEventListener(type, unlock, { capture: true, passive: true });
  }

  const play = (fn) => {
    if (!on || !kit || Tone.getContext().state !== 'running') return;
    try {
      fn(kit, Tone.now());
    } catch (e) {
      console.warn('音を鳴らせませんでした', e); // 音の失敗でゲームを止めない
    }
  };

  return {
    get on() {
      return on;
    },
    toggle() {
      on = !on;
      if (kit) Tone.getDestination().mute = !on;
      try {
        localStorage.setItem(KEY, on ? 'on' : 'off');
      } catch {
        // 保存できない環境ではこのタブの中だけで有効
      }
      return on;
    },
    key: () => play((k, t) => k.soft.triggerAttackRelease('G5', 0.05, t, 0.45)),
    ready: () => play((k, t) => k.soft.triggerAttackRelease('C5', 0.1, t, 0.7)),
    start: () => play((k, t) => {
      k.bell.triggerAttackRelease(['C5', 'G5'], 0.3, t, 0.8);
      k.bell.triggerAttackRelease('C6', 0.4, t + 0.09, 0.8);
    }),
    plus: (i) => play((k, t) => k.bell.triggerAttackRelease(note(i % 8, 5), 0.25, t, 0.9)),
    minus: (i) => play((k, t) => k.wood.triggerAttackRelease(note(7 - (i % 8), 3), 0.18, t, 1)),
    correct: (combo) => play((k, t) => {
      const base = Math.min(combo - 1, 5);
      [0, 2, 4].forEach((s, i) => k.bell.triggerAttackRelease(note(base + s, 5), 0.3, t + i * 0.08, 0.7));
    }),
    land: () => play((k, t) => k.boing.triggerAttackRelease('A2', 0.3, t, 0.9)),
    fanfare: () => play((k, t) => {
      ['C5', 'E5', 'G5', 'C6', 'E6'].forEach((n, i) => k.bell.triggerAttackRelease(n, 0.4, t + 0.3 + i * 0.1, 0.75));
      k.bell.triggerAttackRelease(['C5', 'G5', 'C6'], 0.8, t + 0.9, 0.6);
    }),
    /** スピード計算の正解。短く、バースト中は和音のベル */
    speedCorrect: (combo, burst) => play((k, t) => {
      const base = (combo - 1) % 5;
      if (burst) {
        k.bell.triggerAttackRelease([note(base, 5), note(base + 2, 5), note(base + 4, 5)], 0.35, t, 0.62);
        k.bell.triggerAttackRelease(note(base + 7, 5), 0.3, t + 0.07, 0.5);
        k.bell.triggerAttackRelease(note(base + 9, 5), 0.3, t + 0.13, 0.42);
      } else {
        k.bell.triggerAttackRelease(note(base, 5), 0.2, t, 0.7);
        k.bell.triggerAttackRelease(note(base + 2, 5), 0.25, t + 0.06, 0.7);
      }
    }),
    burstStart: () => play((k, t) => {
      for (let i = 0; i < 8; i++) k.bell.triggerAttackRelease(note(i, 5), 0.25, t + 0.12 + i * 0.045, 0.5);
      k.bell.triggerAttackRelease(['C5', 'E5', 'G5', 'C6'], 0.8, t + 0.52, 0.6);
    }),
    burstEnd: () => play((k, t) => ['G5', 'E5', 'C5'].forEach((n, i) => k.soft.triggerAttackRelease(n, 0.12, t + i * 0.08, 0.6))),
    /** 残り10秒からの秒読み。最後の3秒は高く */
    tick: (second) => play((k, t) => {
      k.wood.triggerAttackRelease(second <= 3 ? 'C6' : 'G5', 0.08, t, 0.75);
      if (second <= 3) k.wood.triggerAttackRelease('C6', 0.08, t + 0.12, 0.5);
    }),
    wrong: () => play((k, t) => {
      k.wood.triggerAttackRelease('E3', 0.2, t, 0.8);
      k.wood.triggerAttackRelease('C3', 0.3, t + 0.2, 0.8);
    }),
  };
}
