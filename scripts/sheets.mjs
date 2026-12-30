// 10,000m・全解放のテスト用セーブを localStorage に入れてビルド結果を開き、装着の確認シートと本番画面を撮る。
// 使い方: npm run sheets [hats | wear | play | actions | skies]（省略時は hats・wear・play の4枚）
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';
import { ACTIONS, CHARACTERS, PARTS, STAGES } from '../src/core/index.js';

const only = process.argv[2];
const run = (name) => (only ? only === name : ['hats', 'wear', 'play'].includes(name));
const of = (slot) => PARTS.filter((p) => p.slot === slot);
const NAMES = { hoshinoko: 'ホシノコ', tsumirobo: 'ツミロボ', tobodori: 'トボドリ' };
const FULL = {
  hoshinoko: { color: 'sunsetGold', hat: 'grandCrown', face: 'starShades', back: 'auraWings' },
  tsumirobo: { color: 'crystalPearl', hat: 'spaceCap', face: 'cyberVisor', back: 'rainbowMantle' },
  tobodori: { color: 'galaxy', hat: 'wizardHat', face: 'roundGlasses', back: 'miniPlanet' },
};
const save = (extra = {}) => JSON.stringify({
  version: 2, altitude: 10000, combo: 4, tower: Array.from({ length: 340 }, (_, i) => `${i % 5 === 4 ? 1 + (Math.floor(i / 5) % 3) : 0}0t`).join(''),
  outfit: FULL, items: { plus: 'galaxyEngine', boost: 'auroraFeather' }, action: 'finaleParade', charDisplay: 'all', ...extra,
});

mkdirSync('tmp_shots', { recursive: true });
const server = await preview({ preview: { port: 4175 }, logLevel: 'error' });
const url = `${server.resolvedUrls.local[0]}?debug=1`;
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const problems = [];

async function open({ size, scale = 1, touch = false, data = save() }) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/AudioContext was not allowed/.test(m.text()) && problems.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  await page.addInitScript((s) => localStorage.setItem('hoshitsumi:slot:1', s), data);
  await page.goto(url);
  await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  return page;
}
const shot = (page, name) => page.screenshot({ path: `tmp_shots/${name}.jpg`, type: 'jpeg', quality: 88, scale: 'css' });

/** rows = [{ title, cells: [{ label, image }] }] を1枚のJPEGに並べる */
async function sheet(name, rows, cell) {
  const page = await browser.newPage({ viewport: { width: 100, height: 100 } });
  await page.setContent(`<style>body{margin:0;background:#fff;font:700 13px "Yu Gothic UI",sans-serif;color:#223;width:max-content;padding:6px}
    div.r{display:flex;align-items:center}h3{writing-mode:vertical-rl;margin:0 4px;font-size:13px}figure{margin:2px;position:relative}
    img{width:${cell}px;height:${cell}px;display:block}figcaption{position:absolute;left:5px;top:3px}</style>
    ${rows.map((r) => `<div class="r"><h3>${r.title}</h3>${r.cells.map((c) => `<figure><img src="data:image/jpeg;base64,${c.image}"><figcaption>${c.label}</figcaption></figure>`).join('')}</div>`).join('')}`);
  const box = await page.locator('body').boundingBox();
  await page.setViewportSize({ width: Math.ceil(box.width), height: Math.ceil(box.height) });
  await page.screenshot({ path: `tmp_shots/${name}.jpg`, type: 'jpeg', quality: 88 });
  await page.close();
  console.log(`tmp_shots/${name}.jpg`);
}

/** 1体だけを固定カメラで撮る */
async function studio() {
  const page = await open({ size: [800, 520], scale: 1 }); // 3D側は 520x520
  await page.addStyleTag({ content: '.card,.tools,.hud,.toast,.info{display:none!important}' });
  return async (who, wear, view) => {
    await page.evaluate(([w, o, v]) => {
      const { game, render } = window.__hoshitsumi;
      game.setCharDisplay(w);
      for (const [slot, id] of Object.entries({ color: 'basic', hat: 'none', face: 'none', back: 'none', ...o })) game.setOutfit(w, slot, id);
      render.inspect(v);
      return new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))); });
    }, [who, wear, view]);
    return (await page.screenshot({ type: 'jpeg', quality: 90, clip: { x: 0, y: 0, width: 520, height: 520 } })).toString('base64');
  };
}
const D45 = Math.PI / 4;
// 頭まわりの高さはキャラごとに違う
const HEAD = { hoshinoko: 1.2, tsumirobo: 1.28, tobodori: 1.32 };

try {
  if (run('hats')) {
    const snap = await studio();
    const rows = [];
    for (const who of CHARACTERS) {
      for (const [title, yaw] of [['正面', 0], ['斜め45°', D45]]) {
        const cells = [];
        for (const p of of('hat')) cells.push({ label: p.label, image: await snap(who, { hat: p.id }, { yaw, pitch: 0.1, span: 1.5, y: HEAD[who] }) });
        rows.push({ title: `${NAMES[who]} ${title}`, cells });
      }
    }
    await sheet('sheet_hats', rows, 270);
  }

  if (run('wear')) {
    const snap = await studio();
    const rows = [];
    for (const who of CHARACTERS) {
      const cells = [];
      const face = { pitch: 0.05, span: 1.0, y: who === 'tobodori' ? 1.1 : 0.9 };
      for (const p of of('face')) {
        cells.push({ label: p.label, image: await snap(who, { face: p.id }, { ...face, yaw: 0 }) });
        cells.push({ label: `${p.label} 45°`, image: await snap(who, { face: p.id }, { ...face, yaw: D45 }) });
      }
      rows.push({ title: `${NAMES[who]} かお`, cells });
      const back = [];
      const behind = [];
      for (const p of of('back')) {
        back.push({ label: p.label, image: await snap(who, { back: p.id }, { yaw: 0, pitch: 0.12, span: 2.3, y: 0.8 }) });
        behind.push({ label: `${p.label} 後ろ`, image: await snap(who, { back: p.id }, { yaw: Math.PI - 0.7, pitch: 0.12, span: 2.3, y: 0.8 }) });
      }
      rows.push({ title: `${NAMES[who]} せなか`, cells: back }, { title: `${NAMES[who]} 後ろ`, cells: behind });
      const colors = [];
      for (const id of ['basic', ...of('color').map((p) => p.id)]) {
        colors.push({ label: of('color').find((p) => p.id === id)?.label ?? 'もとのいろ', image: await snap(who, { color: id }, { yaw: 0.25, pitch: 0.06, span: 1.85, y: 0.82 }) });
      }
      rows.push({ title: `${NAMES[who]} カラー`, cells: colors });
    }
    await sheet('sheet_wear', rows, 230);
  }

  if (run('play')) {
    const near = Array.from({ length: 333 }, () => '00u').join(''); // 9,990m。1問で10,000mの解放が届く
    for (const c of [{ name: 'final_pc_1280x720', size: [1280, 720] }, { name: 'final_iphone_390x844', size: [390, 844], scale: 3, touch: true }]) {
      const page = await open(c);
      await page.click('.start');
      await page.waitForFunction(() => window.__hoshitsumi.game.phase === 'answering', null, { timeout: 30000 });
      await page.waitForTimeout(600);
      const measure = async () => (await page.textContent('#debug-hud')).replaceAll('\n', ' | ');
      const idle = await measure();
      await shot(page, c.name);
      const clipped = () => page.evaluate(() => [...document.querySelectorAll('.keypad button, .tools button, .info, .card, .toast.show, .drawer.open button, .drawer.open li')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5 || (!b.closest('.drawer-body') && (r.top < 0 || r.bottom > innerHeight + 0.5)) || b.scrollWidth > b.clientWidth + 1);
      }).map((b) => b.textContent.slice(0, 20)));
      const cut = await clipped();
      const answer = await page.evaluate(() => window.__hoshitsumi.game.question.answer);
      for (const d of String(answer)) await page.click(`.keypad button:text-is("${d}")`);
      await page.click('.keypad .ok');
      let peak = [0, 0];
      for (let i = 0; i < 26; i++) {
        await page.waitForTimeout(200);
        const s = await page.evaluate(() => { const { calls, triangles } = window.__hoshitsumi.render.stats; return [calls, triangles]; });
        peak = peak.map((v, k) => Math.max(v, s[k]));
        if (i === 7) {
          await shot(page, `${c.name}_correct`);
          cut.push(...await clipped());
        }
      }
      const busy = await measure();
      await page.evaluate(() => window.__hoshitsumi.game.endSet());
      for (const [i, tab] of ['settings', 'dress', 'items', 'actions', 'road', 'slots'].entries()) {
        if (i === 0) await page.click('.tools button:nth-child(3)');
        await page.click(`.drawer-tabs button:nth-child(${i + 1})`);
        await page.waitForTimeout(i ? 80 : 450);
        cut.push(...(await clipped()).map((t) => `${tab}: ${t}`));
        await shot(page, `menu_${tab}_${c.size[0]}`);
      }
      console.log(`${c.name}\n  待機中   ${idle}\n  演出直後 ${busy}\n  演出中の最大 Draw ${peak[0]} / Tris ${peak[1].toLocaleString('en-US')}\n  見切れ ${cut.length ? cut.join(' / ') : '0'}`);
      if (cut.length) problems.push(`${c.name}: 見切れ`);
      await page.context().close();
      const last = await open({ ...c, data: save({ altitude: 9990, tower: near, items: { plus: null, boost: null }, action: 'random' }) });
      await last.click('.start');
      await last.waitForFunction(() => window.__hoshitsumi.game.phase === 'answering', null, { timeout: 30000 });
      for (const d of await last.evaluate(() => String(window.__hoshitsumi.game.question.answer))) await last.click(`.keypad button:text-is("${d}")`);
      await last.click('.keypad .ok');
      await last.waitForTimeout(900);
      await shot(last, `reward_${c.size[0]}`);
      await last.context().close();
    }
  }

  if (run('actions')) {
    const page = await open({ size: [1000, 560] });
    await page.addStyleTag({ content: '.card,.tools,.hud,.toast,.info{display:none!important}' });
    const rows = [];
    for (const a of ACTIONS) {
      await page.evaluate((x) => window.__hoshitsumi.render.preview(x), a);
      const cells = [];
      const began = Date.now();
      for (const t of [0.5, 1.3, 1.8, 2.15, 2.45, 3.0]) {
        await page.waitForTimeout(Math.max(0, t * 1000 - (Date.now() - began)));
        cells.push({ label: `${a.label} ${t}s`, image: (await page.screenshot({ type: 'jpeg', quality: 80, clip: { x: 45, y: 0, width: 560, height: 560 } })).toString('base64') });
      }
      rows.push({ title: a.id, cells });
      await page.waitForTimeout(3200);
    }
    await sheet('sheet_actions', rows, 250);
  }

  if (run('skies')) {
    const cells = [];
    for (const size of [[1280, 720], [390, 844]]) {
      const page = await open({ size });
      await page.addStyleTag({ content: '.card,.tools,.hud,.toast,.info{display:none!important}' });
      const list = [];
      for (const [i, s] of STAGES.entries()) {
        await page.evaluate(([n]) => { const { game, render } = window.__hoshitsumi; render.showSlot({ ...game.slot, stage: n }); }, [i]);
        await page.waitForTimeout(350);
        const draw = await page.evaluate(() => window.__hoshitsumi.render.stats.calls);
        const clip = size[0] > 1000 ? { x: 56, y: 0, width: 720, height: 720 } : { x: 0, y: 0, width: 390, height: 390 };
        list.push({ label: `${s.altitude}m ${s.label} (${draw})`, image: (await page.screenshot({ type: 'jpeg', quality: 82, clip })).toString('base64') });
      }
      cells.push(...list);
    }
    await sheet('sheet_skies', [0, 1, 2, 3].map((r) => ({ title: r < 2 ? 'PC横' : 'iPhone縦', cells: cells.slice(r * 8, r * 8 + 8) })), 250);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`エラー ${problems.length ? problems.join('\n  ') : '0'}`);
process.exitCode = problems.length ? 1 : 0;
