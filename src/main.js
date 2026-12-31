// 起動と進行。core / render / ui をつなぐのはここだけ。
import { CHARACTERS, createGame, MAX_DELTA } from './core/index.js';
import { createRender } from './render/index.js';
import { createDebugHud } from './ui/debugHud.js';
import { createUI } from './ui/index.js';
import { createSound } from './ui/sound.js';

const READY_TIME = 1.0; // 「よーく みてね」の長さ
const root = document.querySelector('#app');
const loading = document.querySelector('#loading');

async function boot() {
  const game = createGame();
  const sound = createSound();
  let render = null;
  let timer = 0; // ready / correct から次へ進むまでの残り秒
  let special = null; // submitAnswer の間に届いたイベントをまとめる

  const ui = createUI({
    root, game, sound,
    actions: {
      start: (settings) => game.startSet(settings),
      submit: (text) => submit(() => game.submitAnswer(text)),
      startClock: (level) => game.startClock({ level }),
      submitClock: (time) => submit(() => game.submitClock(time)),
      next: () => game.next(),
      end: () => game.endSet(),
      overview: (on) => render?.setOverview(on),
      preview: (action) => render?.preview(action),
    },
  });

  function submit(judge) {
    special = { answer: null, milestone: false };
    judge();
    const { answer, milestone } = special;
    special = null;
    if (!answer) return;
    const big = milestone || answer.exactZero || answer.combo % 5 === 0;
    const seconds = render.correct({
      tower: game.slot.tower, combo: answer.combo, big, onLand: sound.land,
      action: big ? game.pickAction() : null, // 節目・ぴったり0・5れんぞくのごほうび
    });
    if (big) sound.fanfare();
    else sound.correct(answer.combo);
    timer = Math.max(milestone ? 3.1 : big ? 2.7 : 1.6, big ? seconds : 0);
  }

  game.on('answer:correct', (e) => { if (special) special.answer = e; });
  game.on('clock:correct', (e) => { if (special) special.answer = e; });
  game.on('milestone', () => { if (special) special.milestone = true; });

  render = await createRender(ui.stage, CHARACTERS);
  game.on('stage', ({ stage }) => render.setStage(stage));
  game.on('answer:incorrect', () => render.incorrect());
  game.on('clock:incorrect', () => render.incorrect());
  game.on('slot', () => render.showSlot(game.slot));
  game.on('appearance', (e) => render.setAppearance(e));
  // スピード計算: 演出を待たずに次の問題へ進む
  game.on('speed:correct', ({ combo, breakdown }) => {
    const burst = breakdown.burst > 1;
    render.correctRapid({ tower: game.slot.tower, burst });
    sound.speedCorrect(combo, burst);
  });
  game.on('speed:incorrect', () => {
    render.incorrect(0.9);
    sound.wrong();
  });
  game.on('speed:burst:start', () => {
    render.setBurst(true);
    sound.burstStart();
  });
  game.on('speed:burst:end', () => {
    render.setBurst(false);
    sound.burstEnd();
  });
  game.on('speed:end', ({ completed, correct }) => {
    if (!completed) return;
    if (correct > 0) render.finale(game.pickAction());
    sound.fanfare();
  });
  // タブを離れている間は残り時間を止める
  document.addEventListener('visibilitychange', () => game.setSpeedPaused(document.hidden || ui.paused));
  game.on('phase', ({ phase }) => {
    if (phase === 'speed') render.setRapid(true);
    else render.setBurst(false);
    if (phase === 'ready' || phase === 'clock') render.setRapid(false);
    if (phase === 'clock') render.setMood('think');
    if (phase === 'speed') render.setMood('watch');
    if (phase === 'ready') timer = READY_TIME;
    if (phase === 'ready' || phase === 'flashing') render.setMood('watch');
    else if (phase === 'answering') render.setMood('think');
    else if (phase === 'idle' || phase === 'complete') render.setMood('idle');
  });
  render.showSlot(game.slot);

  const hud = createDebugHud(root, () => render.stats);
  if (new URLSearchParams(location.search).get('debug') === '1') window.__hoshitsumi = { game, render };

  let last = performance.now();
  let first = true;
  const frame = (now) => {
    const raw = Math.max(0, (now - last) / 1000);
    last = now;
    const dt = Math.min(raw, MAX_DELTA);
    game.setSpeedPaused(ui.paused);
    if (!ui.paused) {
      ui.update(dt);
      if (game.phase === 'ready' || game.phase === 'correct' || game.phase === 'clockCorrect') {
        timer -= dt;
        if (timer <= 0) {
          if (game.phase === 'ready') game.beginFlash();
          else game.next();
        }
      }
      game.tick(dt);
    }
    render.update(dt);
    render.watchPace(raw);
    hud(raw);
    if (first) {
      first = false;
      loading.classList.add('done');
      setTimeout(() => loading.remove(), 500);
      window.__gameReady = true;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  loading.textContent = 'よみこめませんでした。ページを ひらきなおしてください。';
});
