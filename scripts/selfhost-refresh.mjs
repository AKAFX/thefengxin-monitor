import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const group = process.argv[2] ?? 'core';
const groups = {
  core: ['seed-earthquakes.mjs', 'seed-weather-alerts.mjs', 'seed-crypto-quotes.mjs'],
  news: ['selfhost-news.mjs'],
  slow: [
    'seed-natural-events.mjs', 'seed-climate-anomalies.mjs',
    'seed-service-statuses.mjs', 'seed-prediction-markets.mjs',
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
    }, script === 'seed-imf-macro.mjs' ? 600000 : 180000);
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
