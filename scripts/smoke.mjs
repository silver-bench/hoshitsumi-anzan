// ビルド結果を Windows の Edge で開き、__gameReady とエラーの有無を確認する
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const server = await preview({ preview: { port: 4173 } });
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__gameReady === true, null, { timeout: 10000 });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('smoke: OK');
} finally {
  await browser?.close();
  await server.close();
}
