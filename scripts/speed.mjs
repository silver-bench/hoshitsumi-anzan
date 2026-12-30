// スピード計算の通し検証。ビルド結果を Edge で開き、テンキーを実際に押して tmp_shots/speed_* へ撮影・計測する。
// 使い方: npm run build のあとに npm run speed [pc | iphone | ipad | small | sound] [full]
// full は60秒を飛ばさず実時間で通す。FPS は同時に動かすほかの処理で下がるので、pc / iphone / ipad は1つずつ実行する
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const [only, mode] = process.argv.slice(2);
const run = (name) => !only || name.startsWith(only);
const save = (extra = {}) => JSON.stringify({
  version: 2, altitude: 640, combo: 3, tower: Array.from({ length: 30 }, (_, i) => `${i % 5 === 4 ? 1 + (Math.floor(i / 5) % 3) : 0}0a`).join(''), ...extra,
});
const MAIN = [
  { name: 'pc_1280x720', size: [1280, 720], scale: 1, level: 3 },
  { name: 'iphone_390x844', size: [390, 844], scale: 3, touch: true, level: 1 },
  { name: 'ipad_1024x768', size: [1024, 768], scale: 2, touch: true, level: 5 },
];
// Safari のツールバーで縮んだ画面、横向きスマホなど
const SMALL = [[390, 664], [375, 553], [320, 568], [844, 390], [768, 1024]];

mkdirSync('tmp_shots', { recursive: true });
const server = await preview({ preview: { port: 4176 }, logLevel: 'error' });
const url = `${server.resolvedUrls.local[0]}?debug=1`;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const problems = [];
const expect = (ok, text) => { if (!ok) problems.push(text); };

async function open({ name, size, scale = 1, touch = false, data = save() }) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/AudioContext was not allowed/.test(m.text()) && problems.push(`${name}: ${m.text()}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${name}: ${r.status()} ${r.url()}`));
  await page.addInitScript((s) => {
    localStorage.setItem('hoshitsumi:slot:1', s);
    // 出力される音の大きさを測る
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode) {
        const meter = this.context.createAnalyser();
        connect.call(this, meter);
        const buffer = new Float32Array(meter.fftSize);
        window.__peak = 0;
        setInterval(() => {
          meter.getFloatTimeDomainData(buffer);
          for (const v of buffer) window.__peak = Math.max(window.__peak, Math.abs(v));
        }, 20);
      }
      return connect.call(this, to, ...rest);
    };
  }, data);
  await page.goto(url);
  await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  page.press1 = (selector) => (touch ? page.tap(selector) : page.click(selector));
  return page;
}
const shot = (page, name) => page.screenshot({ path: `tmp_shots/speed_${name}.jpg`, type: 'jpeg', quality: 84, scale: 'css' });

/** 見切れと重なり */
async function layout(page, name) {
  const found = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect();
    const seen = (e) => box(e).width > 0 && getComputedStyle(e).visibility !== 'hidden';
    const all = (s) => [...document.querySelectorAll(s)].filter(seen);
    const out = [];
    const label = (e) => `${e.className || e.tagName}「${e.textContent.slice(0, 14)}」`;
    for (const e of all('.panel button, .tools button, .info, .card, .speed-hud, .home > *, .sum, .stats > div')) {
      const r = box(e);
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(`画面外 ${label(e)}`);
      if (e.scrollWidth > e.clientWidth + 1) out.push(`文字あふれ ${label(e)}`);
    }
    const panel = document.querySelector('.panel').getBoundingClientRect();
    for (const e of all('.home > *')) if (box(e).top < panel.top - 0.5 || box(e).bottom > panel.bottom + 0.5) out.push(`パネル外 ${label(e)}`);
    const solid = all('.info, .tools button, .card, .speed-hud, .home, .keypad');
    solid.forEach((a, i) => solid.slice(i + 1).forEach((b) => {
      const [p, q] = [box(a), box(b)];
      if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push(`重なり ${label(a)} × ${label(b)}`);
    }));
    return out;
  });
  problems.push(...found.map((t) => `${name}: ${t}`));
}
const state = (page) => page.evaluate(() => {
  const { game } = window.__hoshitsumi;
  return { phase: game.phase, speed: game.speed, combo: game.slot.combo, altitude: game.slot.altitude, blocks: game.slot.tower.length };
});
const type = async (page, value) => { for (const d of String(value)) await page.press1(`.keypad button:text-is("${d}")`); };
const answer = async (page) => type(page, (await state(page)).speed.question.answer);
const waitPhase = (page, phase) => page.waitForFunction((p) => window.__hoshitsumi.game.phase === p, phase, { timeout: 20000 });
/** 残り時間を seconds まで飛ばす */
const skipTo = (page, seconds) => page.evaluate((s) => { const { game } = window.__hoshitsumi; while (game.speed && game.speed.remaining > s) game.tick(0.05); }, seconds);
/** 計測の開始。止めるまでのフレーム時間と描画量を集める */
const meter = (page) => page.evaluate(() => {
  const m = (window.__meter = { dt: [], calls: 0, triangles: 0, on: true });
  let last = performance.now();
  const step = (now) => {
    m.dt.push(now - last);
    last = now;
    const s = window.__hoshitsumi.render.stats;
    m.calls = Math.max(m.calls, s.calls);
    m.triangles = Math.max(m.triangles, s.triangles);
    if (m.on) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
});
const readMeter = (page) => page.evaluate(() => {
  const m = window.__meter;
  m.on = false;
  const dt = m.dt.slice(1).sort((a, b) => a - b);
  const at = (q) => dt[Math.min(dt.length - 1, Math.floor(dt.length * q))].toFixed(1);
  const s = window.__hoshitsumi.render.stats;
  return `FPS ${(1000 / (dt.reduce((a, b) => a + b, 0) / dt.length)).toFixed(1)} / フレーム時間 95% ${at(0.95)}ms 最長 ${at(1)}ms / Draw最大 ${m.calls} / Tris最大 ${m.triangles.toLocaleString('en-US')} / 解像度倍率 ${s.ratio.toFixed(2)}`;
});

try {
  for (const c of MAIN.filter((m) => run(m.name))) {
    const page = await open(c);
    await layout(page, `${c.name} 開始(フラッシュ)`);
    await shot(page, `${c.name}_0home_flash`);
    await page.press1('.kinds .speed');
    await page.press1('.ops button:nth-child(5)');
    await page.press1(`.speed-levels button:nth-child(${c.level})`);
    await layout(page, `${c.name} 開始(スピード)`);
    await shot(page, `${c.name}_1home_speed`);
    await page.press1('.start');
    await page.waitForTimeout(300);
    await layout(page, `${c.name} カウントダウン`);
    await shot(page, `${c.name}_2count`);
    await waitPhase(page, 'speed');
    const before = await state(page);

    // 不正解 → 0.6秒は入力を受け付けない
    const { question } = before.speed;
    const wrong = String(question.answer).split('').map((d) => (d === '9' ? 8 : Number(d) + 1)).join('');
    await type(page, wrong);
    await page.evaluate(() => { for (const b of document.querySelectorAll('.keypad .num')) b.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })); });
    expect((await state(page)).speed.answered === 1, `${c.name}: 不正解の表示中に次の回答が入った`);
    await shot(page, `${c.name}_3miss`);
    await layout(page, `${c.name} 不正解`);
    await page.waitForSelector('.card.speed:not(.miss) output.empty', { timeout: 2000 });

    await page.waitForTimeout(300);
    await shot(page, `${c.name}_4play`);
    await layout(page, `${c.name} プレイ中`);
    for (let i = 0; i < 5; i++) { await answer(page); await page.waitForTimeout(260); }
    expect((await state(page)).speed.burst !== null, `${c.name}: 5連続でバーストが始まらない`);
    await page.waitForTimeout(250);
    await shot(page, `${c.name}_5burst_start`);
    await page.waitForTimeout(900);
    for (let i = 0; i < 12; i++) {
      await answer(page);
      if (i === 5) {
        await page.waitForTimeout(170);
        await shot(page, `${c.name}_6burst`);
        await layout(page, `${c.name} バースト中`);
      }
      await page.waitForTimeout(260);
    }
    // 2回目のバーストで計測する。撮影中の引っかかりを混ぜない
    while ((await state(page)).speed.burst) await page.evaluate(() => window.__hoshitsumi.game.tick(0.05));
    await page.waitForTimeout(600);
    await meter(page);
    const t0 = Date.now();
    for (let i = 0; i < 17; i++) { await answer(page); await page.waitForTimeout(260); }
    const rate = 17 / ((Date.now() - t0) / 1000);
    console.log(`${c.name}\n  連続正解中（毎秒${rate.toFixed(1)}問） ${await readMeter(page)}`);
    if (mode !== 'full') await skipTo(page, 11);
    while ((await state(page)).speed?.remaining > 6) { await answer(page); await page.waitForTimeout(330); }
    await shot(page, `${c.name}_7hurry`);
    await layout(page, `${c.name} 残り10秒`);
    const { speed } = await state(page);
    await waitPhase(page, 'complete');
    // 時間切れ直後の連打で始まらないこと
    await page.evaluate(() => document.querySelector('.start').click());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1200);
    const after = await state(page);
    expect(after.phase === 'complete' && await page.isVisible('.speed-result'), `${c.name}: 結果画面が残っていない`);
    const text = (await page.textContent('.speed-result')).replace(/\s+/g, ' ');
    expect(text.includes(`せいかい${speed.correct}もん`) && text.includes(`+${(after.altitude - before.altitude).toLocaleString('ja-JP')}m`) && text.includes('こうしん'), `${c.name}: 結果の数値が違う ${text}`);
    expect(after.blocks - before.blocks === speed.correct, `${c.name}: 塔の段数が正解数と違う`);
    await layout(page, `${c.name} 結果`);
    await shot(page, `${c.name}_8result`);
    console.log(`  結果 ${text}`);
    expect(after.combo === 3, `${c.name}: 保存コンボが変わった ${after.combo}`);

    // フラッシュ暗算へ切り替えて1問
    await page.press1('.change');
    await page.press1('.kinds .flash');
    await layout(page, `${c.name} モードをかえる`);
    await page.press1('.start');
    await page.waitForSelector('.card.flash');
    await shot(page, `${c.name}_9flash`);
    await waitPhase(page, 'answering');
    expect(!(await page.isVisible('.speed-hud')), `${c.name}: フラッシュ暗算にスピード計算の表示が残る`);
    await type(page, await page.evaluate(() => window.__hoshitsumi.game.question.answer));
    await page.press1('.keypad .ok');
    await page.waitForTimeout(400);
    const flash = await state(page);
    expect(flash.phase === 'correct' && flash.combo === 4 && flash.blocks === after.blocks + 1, `${c.name}: フラッシュ暗算の続きが違う ${JSON.stringify(flash)}`);
    await layout(page, `${c.name} フラッシュ正解`);
    // 途中からスピード計算へ。コンボは0から始まり、保存コンボは残る
    await page.waitForTimeout(1500);
    await page.press1('.tools button:nth-child(3)');
    await page.waitForTimeout(400);
    await page.press1('.drawer .kinds .speed');
    await page.press1('.drawer .auto');
    await page.press1('.drawer-actions .primary');
    await waitPhase(page, 'speed');
    const again = await state(page);
    expect(again.speed.combo === 0 && again.combo === 4, `${c.name}: コンボが混ざった`);
    // 手動確定: OK を押すまで判定しない
    await answer(page);
    expect((await state(page)).speed.answered === 0, `${c.name}: オート判定OFFなのに判定した`);
    await page.press1('.keypad .ok');
    expect((await state(page)).speed.correct === 1, `${c.name}: OK で判定されない`);
    // メニューを開いている間は止まる
    await page.press1('.tools button:nth-child(3)');
    await page.waitForTimeout(400);
    const [p, q] = [await state(page), (await page.waitForTimeout(700), await state(page))];
    expect(p.speed.remaining === q.speed.remaining, `${c.name}: メニュー中に時間が進む`);
    await page.context().close();
  }

  // FPS を測らないので、画面サイズごとに同時に進める
  if (run('small')) await Promise.all(SMALL.map(async (size) => {
    const name = `small_${size.join('x')}`;
    const page = await open({ name, size, scale: 2, touch: true });
    await layout(page, `${name} 開始(フラッシュ)`);
    await page.press1('.kinds .speed');
    await page.press1('.ops button:nth-child(1)');
    await page.press1('.speed-levels button:nth-child(5)'); // いちばん長い式
    await layout(page, `${name} 開始(スピード)`);
    await shot(page, `${name}_home`);
    await page.press1('.start');
    await waitPhase(page, 'speed');
    for (let i = 0; i < 6; i++) { await answer(page); await page.waitForTimeout(150); }
    await page.waitForTimeout(1200);
    await layout(page, `${name} バースト中`);
    await shot(page, `${name}_burst`);
    await skipTo(page, 0.1);
    await waitPhase(page, 'complete');
    await page.waitForTimeout(1000);
    await layout(page, `${name} 結果`);
    await shot(page, `${name}_result`);
    await page.context().close();
  }));

  // 音: ONでは鳴り、OFFでは完全に無音
  if (run('sound')) for (const on of [true, false]) {
    const page = await open({ name: `sound_${on}`, size: [900, 600] });
    if (!on) await page.click('.tools button:first-child');
    await page.click('.kinds .speed');
    await page.click('.start');
    await waitPhase(page, 'speed');
    for (let i = 0; i < 7; i++) { await answer(page); await page.waitForTimeout(150); }
    await skipTo(page, 3.5);
    await waitPhase(page, 'complete');
    await page.waitForTimeout(1200);
    const peak = await page.evaluate(() => window.__peak ?? -1);
    console.log(`音 ${on ? 'ON' : 'OFF'}: 出力の最大 ${peak.toFixed(4)}`);
    expect(on ? peak > 0.01 : peak === 0, `音${on ? 'ON' : 'OFF'}の出力が違う: ${peak}`);
    await page.context().close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(problems.length ? `問題 ${problems.length}件\n  ${[...new Set(problems)].join('\n  ')}` : 'エラー・404・見切れ・重なり 0');
process.exitCode = problems.length ? 1 : 0;
