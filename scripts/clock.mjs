// とけいよみの通し検証。ビルド結果を Edge で開き、テンキーを実際に押して tmp_shots/clock_* へ撮影する。
// 使い方: npm run build のあとに npm run clock [pc | iphone | ipad | small]
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const [only] = process.argv.slice(2);
const run = (name) => !only || name.startsWith(only);
// とけいよみ追加前の形のセーブ（clock の項目がない）
const SAVE = JSON.stringify({ version: 2, altitude: 640, combo: 3, tower: Array.from({ length: 30 }, () => '00a').join('') });
const MAIN = [
  { name: 'pc_1280x720', size: [1280, 720], scale: 1 },
  { name: 'iphone_390x844', size: [390, 844], scale: 3, touch: true },
  { name: 'ipad_1024x768', size: [1024, 768], scale: 2, touch: true },
];
const SMALL = [[390, 664], [375, 553], [320, 568], [844, 390], [768, 1024]];

mkdirSync('tmp_shots', { recursive: true });
const server = await preview({ preview: { port: 4177 }, logLevel: 'error' });
const url = `${server.resolvedUrls.local[0]}?debug=1`;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const problems = [];
const expect = (ok, text) => { if (!ok) problems.push(text); };

async function open({ name, size, scale = 1, touch = false }) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/AudioContext was not allowed/.test(m.text()) && problems.push(`${name}: ${m.text()}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${name}: ${r.status()} ${r.url()}`));
  // 読み直しのときは上書きしない
  await page.addInitScript((s) => localStorage.getItem('hoshitsumi:slot:1') ?? localStorage.setItem('hoshitsumi:slot:1', s), SAVE);
  await page.goto(url);
  await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  page.press1 = (selector) => (touch ? page.tap(selector) : page.click(selector));
  await page.press1('.tools button:first-child'); // 問題を早送りするので音は切る
  return page;
}
const shot = (page, name) => page.screenshot({ path: `tmp_shots/clock_${name}.jpg`, type: 'jpeg', quality: 86, scale: 'css' });

/** 見切れと重なり */
async function layout(page, name) {
  const found = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect();
    const seen = (e) => box(e).width > 0 && getComputedStyle(e).visibility !== 'hidden';
    const all = (s) => [...document.querySelectorAll(s)].filter(seen);
    const out = [];
    const label = (e) => `${e.getAttribute('class') || e.tagName}「${e.textContent.slice(0, 14)}」`;
    const outside = (e, p) => {
      const [r, q] = [box(e), box(p)];
      return r.left < q.left - 1 || r.top < q.top - 1 || r.right > q.right + 1 || r.bottom > q.bottom + 1;
    };
    for (const e of all('.panel button, .tools button, .info, .card, .home > *, .kinds strong, .box, .hint, .ask, .time-answer, .clock-face')) {
      const r = box(e);
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(`画面外 ${label(e)}`);
      if (e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1) out.push(`文字あふれ ${label(e)}`);
    }
    for (const card of all('.card.clock, .card.good')) {
      for (const e of card.querySelectorAll('button, p, .clock-face, .time-answer')) if (seen(e) && outside(e, card)) out.push(`カード外 ${label(e)}`);
    }
    for (const e of all('.home > *')) if (outside(e, document.querySelector('.panel'))) out.push(`パネル外 ${label(e)}`);
    const solid = all('.info, .tools button, .card, .home, .keypad');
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
  return { phase: game.phase, clock: game.clock, combo: game.slot.combo, clockCombo: game.slot.clock.combo, altitude: game.slot.altitude, blocks: game.slot.tower.length };
});
const key = (page, k) => page.press1(k === 'ok' || k === 'del' ? `.keypad .${k}` : `.keypad button:text-is("${k}")`);
/** 表示中の問題に、テンキーで time を入力して OK */
async function enter(page, time) {
  const { clock } = await state(page);
  for (const d of String(time.hour)) await key(page, d);
  if (clock.level > 1) {
    if (time.hour === 1) await key(page, 'ok'); // つぎへ
    for (const d of String(time.minute).padStart(2, '0')) await key(page, d);
  }
  await key(page, 'ok');
}
const waitPhase = (page, phase) => page.waitForFunction((p) => window.__hoshitsumi.game.phase === p, phase, { timeout: 20000 });
/** 条件に合う問題が出るまで、正解して進める（画面を通さない） */
const seek = (page, source) => page.evaluate((s) => {
  const { game, render } = window.__hoshitsumi;
  const match = new Function('q', `return ${s}`);
  for (let i = 0; i < 400 && !match(game.clock.question); i++) {
    game.submitClock({ ...game.clock.question.answer });
    game.next();
  }
  render.showSlot(game.slot); // 画面を通さず積んだぶんを塔に反映する
  render.setMood('think');
}, source);
async function start(page, level) {
  await page.press1('.kinds .clock');
  await page.press1(`.clock-levels button:nth-child(${level})`);
  await page.press1('.start');
  await waitPhase(page, 'clock');
  await page.waitForTimeout(400);
}
const openMenu = async (page) => {
  await page.press1('.tools button:nth-child(3)');
  await page.waitForTimeout(400);
};

try {
  for (const c of MAIN.filter((m) => run(m.name))) {
    const page = await open(c);
    await page.press1('.kinds .clock');
    await layout(page, `${c.name} 開始`);
    await shot(page, `${c.name}_0home`);
    await start(page, 3);
    await seek(page, 'q.hour === 3 && q.minute === 50');
    await page.waitForTimeout(1500);
    await layout(page, `${c.name} 出題`);
    await shot(page, `${c.name}_1question`);
    await page.press1('.hint');
    await layout(page, `${c.name} ヒント`);
    await shot(page, `${c.name}_2hint`);

    // 正解 → タワーが伸びる
    const before = await state(page);
    await enter(page, before.clock.question.answer);
    await page.waitForTimeout(1300);
    const good = await state(page);
    expect(good.phase === 'clockCorrect' && good.blocks === before.blocks + 1 && good.altitude >= before.altitude + 40, `${c.name}: 正解の結果 ${JSON.stringify(good)}`);
    await layout(page, `${c.name} 正解`);
    await shot(page, `${c.name}_3good`);
    await waitPhase(page, 'clock');

    // +1時間のまちがい → やさしい解説、塔はそのまま
    await seek(page, 'q.minute >= 45');
    await page.waitForTimeout(300);
    const asked = await state(page);
    const { answer } = asked.clock.question;
    await enter(page, { hour: (answer.hour % 12) + 1, minute: answer.minute });
    await page.waitForTimeout(900);
    const bad = await state(page);
    expect(bad.phase === 'clockConfirm' && bad.blocks === asked.blocks && bad.combo === 3 && bad.clockCombo === 0, `${c.name}: 不正解の結果 ${JSON.stringify(bad)}`);
    expect((await page.textContent('.advice')).startsWith('おしい！ みじかい針は'), `${c.name}: 解説が違う`);
    await layout(page, `${c.name} 不正解`);
    await shot(page, `${c.name}_4bad`);
    await page.press1('.card .primary');
    await waitPhase(page, 'clock');

    // Lv.1（ふん固定）と Lv.5（なんぷんご）
    for (const level of [1, 5]) {
      await openMenu(page);
      await page.press1(`.drawer .clock-levels button:nth-child(${level})`);
      await page.press1('.drawer-actions .primary');
      await waitPhase(page, 'clock');
      await page.waitForTimeout(500);
      await layout(page, `${c.name} Lv.${level}`);
      await shot(page, `${c.name}_5lv${level}`);
      const q = await state(page);
      await enter(page, q.clock.question.answer);
      await page.waitForTimeout(300);
      expect((await state(page)).phase === 'clockCorrect', `${c.name}: Lv.${level} を正解できない`);
      await waitPhase(page, 'clock');
    }
    // 「1」の待ち状態は OK が「つぎへ」
    await seek(page, 'q.answer.hour === 1');
    await key(page, '1');
    expect(await page.textContent('.keypad .ok') === 'つぎへ', `${c.name}: つぎへ表示にならない`);
    await shot(page, `${c.name}_6pending`);

    // 終了 → 既存モードへ
    await openMenu(page);
    await page.press1('.drawer-actions .plain');
    await page.waitForTimeout(500);
    await layout(page, `${c.name} 結果`);
    await shot(page, `${c.name}_7result`);
    expect((await state(page)).phase === 'complete' && await page.textContent('.keypad .ok') === 'OK', `${c.name}: 終了できない`);

    await page.press1('.kinds .flash');
    await page.press1('.start');
    await waitPhase(page, 'answering');
    const flashBefore = await state(page);
    for (const d of String(await page.evaluate(() => window.__hoshitsumi.game.question.answer))) await key(page, d);
    await key(page, 'ok');
    await page.waitForTimeout(500);
    const flash = await state(page);
    expect(flash.phase === 'correct' && flash.combo === 4 && flash.blocks === flashBefore.blocks + 1, `${c.name}: フラッシュ暗算 ${JSON.stringify(flash)}`);
    await shot(page, `${c.name}_8flash`);

    await page.waitForTimeout(1500);
    await openMenu(page);
    await page.press1('.drawer .kinds .speed');
    await page.press1('.drawer-actions .primary');
    await waitPhase(page, 'speed');
    const speedBefore = await state(page);
    for (const d of String(await page.evaluate(() => window.__hoshitsumi.game.speed.question.answer))) await key(page, d);
    await page.waitForTimeout(300);
    expect((await state(page)).blocks === speedBefore.blocks + 1, `${c.name}: スピード計算で積めない`);
    await shot(page, `${c.name}_9speed`);

    // 読み直しても記録が残り、復旧扱いにならない
    await page.reload();
    await page.waitForFunction(() => window.__gameReady === true);
    expect(await page.evaluate(() => window.__hoshitsumi.game.loadStatus) === 'ok', `${c.name}: 再読込が ok でない`);
    await page.context().close();
  }

  if (run('small')) await Promise.all(SMALL.map(async (size) => {
    const name = `small_${size.join('x')}`;
    const page = await open({ name, size, scale: 2, touch: true });
    await page.press1('.kinds .clock');
    await layout(page, `${name} 開始`);
    await shot(page, `${name}_home`);
    await start(page, 5);
    await page.press1('.hint');
    await layout(page, `${name} ヒント`);
    await shot(page, `${name}_hint`);
    const q = await state(page);
    const { answer } = q.clock.question;
    await enter(page, { hour: answer.hour, minute: (answer.minute + 1) % 60 });
    await page.waitForTimeout(700);
    await layout(page, `${name} 不正解`);
    await shot(page, `${name}_bad`);
    await page.context().close();
  }));
} finally {
  await browser.close();
  await server.close();
}
console.log(problems.length ? `問題 ${problems.length}件\n  ${[...new Set(problems)].join('\n  ')}` : 'エラー・404・見切れ・重なり 0');
process.exitCode = problems.length ? 1 : 0;
