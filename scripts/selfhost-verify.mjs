import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = new URL(process.env.MONITOR_URL || 'https://thefengxin-monitor-phi.vercel.app');
assert.equal(base.protocol, 'https:');
assert.ok(['thefengxin-monitor-phi.vercel.app', 'monitor.thefengxin.com'].includes(base.hostname));
const evidence = [];
await mkdir('selfhost-evidence', { recursive: true });
try {
  const home = await fetch(base, { signal: AbortSignal.timeout(60_000) });
  const html = await home.text();
  evidence.push({ name: 'https', status: home.status, title: html.match(/<title>(.*?)<\/title>/s)?.[1] });
  assert.equal(home.status, 200);
  assert.match(html, /World Monitor|WorldMonitor/);
  const http = await fetch(new URL(base.href.replace('https:', 'http:')), { redirect: 'manual' });
  evidence.push({ name: 'http-redirect', status: http.status, location: http.headers.get('location') });
  assert.ok([301, 302, 307, 308].includes(http.status));
  const minted = await fetch(new URL('/api/wm-session', base), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    signal: AbortSignal.timeout(60_000),
  });
  const session = await minted.json();
  evidence.push({ name: 'session', status: minted.status, tokenPresent: Boolean(session.token), error: session.error });
  assert.equal(minted.status, 200);
  assert.ok(session.token);
  const headers = { 'X-WorldMonitor-Key': session.token };
  for (const pathname of [
    '/api/bootstrap?tier=fast', '/api/seismology/v1/list-earthquakes',
    '/api/news/v1/list-feed-digest?variant=full&lang=en', '/api/local-status',
  ]) {
    const response = await fetch(new URL(pathname, base), { headers, signal: AbortSignal.timeout(60_000) });
    const data = await response.json();
    const summary = {
      path: pathname, status: response.status, keys: Object.keys(data).slice(0, 15),
      earthquakes: data.earthquakes?.length,
      categories: data.categories ? Object.keys(data.categories).length : undefined,
      error: data.error,
    };
    evidence.push(summary);
    console.log(JSON.stringify(summary));
    assert.equal(response.status, pathname === '/api/local-status' ? 403 : 200);
    if (pathname.includes('earthquakes')) assert.ok(data.earthquakes?.length > 0);
    if (pathname.includes('feed-digest')) assert.ok(Object.keys(data.categories ?? {}).length > 0);
  }
  const denied = await fetch(new URL('/api/wm-session', base), { headers: { Origin: 'https://untrusted.example' } });
  evidence.push({ name: 'cross-origin', status: denied.status });
  assert.equal(denied.status, 403);
  const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.getByRole('button', { name: 'SETTINGS', exact: true }).waitFor({ timeout: 60_000 });
    await page.locator('canvas').first().waitFor({ timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.screenshot({ path: 'selfhost-evidence/desktop.png' });
    await page.getByRole('button', { name: 'SETTINGS', exact: true }).click();
    assert.ok(await page.locator('a[href="https://github.com/AKAFX/thefengxin-monitor"]').count());
    const settings = page.getByRole('dialog', { name: 'SETTINGS', exact: true });
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
    await settings.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Search country, topic, ticker, panel…', exact: true }).click();
    const search = page.getByRole('combobox', { name: 'Search or type a command...', exact: true });
    await search.fill('China');
    const china = page.locator('.search-overlay .search-result-title').filter({ hasText: /China/i }).first();
    await expect(china).toBeVisible({ timeout: 15_000 }).catch(async error => {
      evidence.push({
        name: 'search-diagnostic', input: await search.inputValue(),
        options: await page.locator('.search-overlay [role=option]').allTextContents(),
      });
      await page.screenshot({ path: 'selfhost-evidence/search-failure.png' });
      throw error;
    });
    const options = await page.locator('.search-overlay [role=option]').allTextContents();
    await page.screenshot({ path: 'selfhost-evidence/search.png' });
    await china.click();
    await search.waitFor({ state: 'hidden' });
    const textureLoaded = page.waitForResponse(response =>
      response.url().includes('/textures/earth-') && response.status() === 200, { timeout: 30_000 });
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const textureResponse = await textureLoaded;
    await textureResponse.finished();
    await page.locator('canvas').first().waitFor();
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    evidence.push({
      name: 'desktop-browser', search: options.slice(0, 3),
      texture: textureResponse.url(), textureStatus: textureResponse.status(),
      canvases: await page.locator('canvas').count(), errors,
    });
    await page.screenshot({ path: 'selfhost-evidence/globe.png' });
    assert.deepEqual(errors, []);
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await mobile.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await mobile.locator('canvas').first().waitFor({ timeout: 60_000 });
    const width = await mobile.evaluate(() => ({ viewport: innerWidth, scroll: document.documentElement.scrollWidth }));
    evidence.push({ name: 'mobile-browser', ...width });
    assert.ok(width.scroll <= width.viewport + 1);
    await mobile.screenshot({ path: 'selfhost-evidence/mobile.png' });
  } finally {
    await browser.close();
  }
} finally {
  await writeFile('selfhost-evidence/result.json', JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
}
