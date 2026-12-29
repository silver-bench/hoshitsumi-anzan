// ビルド結果を Windows の Edge で開き、実際に1問ずつ遊んで tmp_shots/ へ撮影・計測する
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const slot = (n, extra = {}) => JSON.stringify({
  version: 1, altitude: 0, combo: 0,
  tower: Array.from({ length: n }, (_, i) => `${i % 5 === 4 ? 1 + (Math.floor(i / 5) % 3) : 0}0a`).join(''), ...extra,
});
const wear = { color: true, hat: true, ring: true };
const CASES = [
  { name: 'pc_1280x720', size: [1280, 720], scale: 1, save: slot(14), stop: 'flash' },
  { name: 'iphone_390x844', size: [390, 844], scale: 3, touch: true, save: slot(24), stop: 'answer' },
  { name: 'ipad_1024x768', size: [1024, 768], scale: 2, touch: true, save: slot(44, { combo: 4, equipped: { hoshinoko: wear, tsumirobo: wear, tobodori: wear } }), stop: 'correct' },
];

mkdirSync('tmp_shots', { recursive: true });
const server = await preview({ preview: { port: 4174 } });
const url = `${server.resolvedUrls.local[0]}?debug=1`;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
let failed = false;
try {
  for (const c of CASES) {
    const context = await browser.newContext({ viewport: { width: c.size[0], height: c.size[1] }, deviceScaleFactor: c.scale, hasTouch: !!c.touch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // AudioContext の警告は、最初のタップ前に音声を準備するため必ず出る（タップで解除される）
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/AudioContext was not allowed/.test(m.text()) && errors.push(`${m.type()}: ${m.text()}`));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
    await page.addInitScript((save) => localStorage.setItem('hoshitsumi:slot:1', save), c.save);
    await page.goto(url);
    await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 20000 });
    await page.waitForTimeout(700);
    await page.click('.modes button:nth-child(2)');
    await page.click('.start');
    const shot = () => page.screenshot({ path: `tmp_shots/${c.name}.jpg`, type: 'jpeg', quality: 78, scale: 'css' });
    if (c.stop === 'flash') {
      await page.waitForSelector('.card.minus');
      await shot();
    }
    await page.waitForFunction(() => window.__hoshitsumi.game.phase === 'answering', null, { timeout: 20000 });
    const answer = await page.evaluate(() => window.__hoshitsumi.game.question.answer);
    for (const d of String(answer)) await page.click(`.keypad button:text-is("${d}")`);
    const typed = await page.textContent('.card output');
    if (typed !== String(answer)) errors.push(`入力の表示が違う: ${typed} / ${answer}`);
    if (c.stop === 'answer') await shot();
    // 画面外・枠外にはみ出した操作部品を探す
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.keypad button, .tools button, .info')].filter((b) => {
      const r = b.getBoundingClientRect();
      return r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || b.scrollWidth > b.clientWidth + 1;
    }).map((b) => b.textContent));
    await page.click('.keypad .ok');
    if (c.stop === 'correct') {
      await page.waitForTimeout(1500);
      await shot();
    }
    await page.waitForTimeout(1200);
    const hud = (await page.textContent('#debug-hud')).replaceAll('\n', ' | ');
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    });
    failed ||= errors.length > 0 || clipped.length > 0;
    console.log(`${c.name}: ${hud}\n  GPU ${gpu}\n  エラー ${errors.length ? errors.join('\n    ') : '0'} / 見切れ ${clipped.length ? clipped.join(', ') : '0'}`);
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed ? 1 : 0;
