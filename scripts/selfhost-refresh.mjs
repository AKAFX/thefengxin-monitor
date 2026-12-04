import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const group = process.argv[2] ?? 'core';
const groups = {
  core: ['seed-earthquakes.mjs', 'seed-weather-alerts.mjs', 'seed-crypto-quotes.mjs'],
  news: ['selfhost-news.mjs'],
  slow: [
    'seed-natural-events.mjs', 'seed-climate-zone-normals.mjs', 'seed-climate-anomalies.mjs',
    'seed-prediction-markets.mjs',
    'seed-market-quotes.mjs', 'seed-commodity-quotes.mjs',
    'seed-submarine-cables.mjs', 'seed-military-bases.mjs',
    'seed-webcams.mjs', 'seed-imf-macro.mjs',
  ],
};
if (!(group in groups)) throw new Error(`Unknown refresh group: ${group}`);
if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  throw new Error('Dedicated WorldMonitor Redis settings are required');
}

const results = [];
async function run(script) {
  if (script === 'seed-military-bases.mjs'
    && !existsSync('/data/military-bases-final.json')
    && !existsSync(path.join(root, 'scripts/data/military-bases-final.json'))
    && !(process.env.CLOUDFLARE_R2_ACCOUNT_ID
      && (process.env.CLOUDFLARE_R2_TOKEN || process.env.CLOUDFLARE_API_TOKEN))) {
    return { script, ok: true, skipped: true, reason: 'The optional military-base corpus is not configured' };
  }
  if (script === 'seed-climate-zone-normals.mjs') {
    const response = await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/get/climate%3Azone-normals%3Av1`, {
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Climate baseline cache check failed: ${response.status}`);
    const { result } = await response.json();
    if (result) return { script, ok: true, skipped: true, reason: 'The native climate baseline is already seeded' };
  }
  const start = Date.now();
  const args = script === 'selfhost-news.mjs'
    ? ['--import', 'tsx', path.join(root, 'scripts', script)]
    : [path.join(root, 'scripts', script)];
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, {
      cwd: root, env: process.env, stdio: 'inherit',
    });
    let timedOut = false;
    let kill;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      kill = setTimeout(() => child.kill('SIGKILL'), 5000);
    }, script === 'seed-imf-macro.mjs' ? 600000
      : script === 'seed-climate-zone-normals.mjs' ? 1200000 : 180000);
    child.once('error', error => {
      clearTimeout(timer);
      clearTimeout(kill);
      resolve({ script, ok: false, error: error.message });
    });
    child.once('close', code => {
      clearTimeout(timer);
      clearTimeout(kill);
      resolve({ script, ok: code === 0 && !timedOut, code, timedOut, durationMs: Date.now() - start });
    });
  });
}
for (const script of groups[group]) results.push(await run(script));
// The native /api/bootstrap endpoint reads these canonical Redis publications.
// The separate upstream Cloudflare KV publisher is an optional hosted CDN path.
console.log(JSON.stringify({ group, completedAt: new Date().toISOString(), results }, null, 2));
if (results.some(result => !result.ok)) process.exitCode = 1;
