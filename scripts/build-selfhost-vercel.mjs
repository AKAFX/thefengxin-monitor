import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const deployment = path.join(root, 'selfhost/vercel');
const output = path.join(deployment, '.vercel/output');
const fn = path.join(output, 'functions/native.func');

function run(args) {
  execFileSync(process.execPath, args, {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, VITE_VARIANT: 'full', VITE_ANALYTICS_ENABLED: 'false' },
  });
}

// Retain the complete native dashboard, including all maps, workers and PWA.
// Skip the vendor's marketing/blog build; those are hosted website pages.
run(['scripts/generate-inventory-facts.mjs']);
run(['node_modules/@typescript/native/bin/tsc', '--noEmit']);
run(['node_modules/vite/bin/vite.js', 'build']);
await rm(output, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await cp(path.join(root, 'dist'), path.join(output, 'static'), { recursive: true });

async function discover(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await discover(full));
    else if (/\.(js|ts)$/.test(entry.name)
      && !/\.test\.|\.d\.ts$/.test(entry.name)) result.push(full);
  }
  return result;
}
const byOutput = new Map();
for (const file of await discover(path.join(root, 'api'))) {
  const key = file.replace(/\.(js|ts)$/, '.js');
  if (file.endsWith('.ts') || !byOutput.has(key)) byOutput.set(key, file);
}
await build({
  entryPoints: [...byOutput.values(), path.join(deployment, 'handler.mjs')],
  outdir: fn, outbase: root, entryNames: '[dir]/[name]',
  chunkNames: 'api/_chunks/_chunk-[hash]',
  bundle: true, splitting: true, format: 'esm', platform: 'node',
  target: 'node24', minify: true, treeShaking: true,
  alias: { '@': path.join(root, 'src') },
  loader: { '.ts': 'ts', '.wasm': 'file', '.woff': 'file', '.woff2': 'file' },
});
for (const dir of ['shared', 'data']) {
  await cp(path.join(root, dir), path.join(fn, dir), { recursive: true });
}
await mkdir(path.join(fn, 'src-tauri/sidecar'), { recursive: true });
await cp(path.join(root, 'src-tauri/sidecar/local-api-server.mjs'),
  path.join(fn, 'src-tauri/sidecar/local-api-server.mjs'));
await writeFile(path.join(fn, 'package.json'), '{"type":"module"}\n');
await writeFile(path.join(fn, '.vc-config.json'), JSON.stringify({
  runtime: 'nodejs24.x',
  handler: 'selfhost/vercel/handler.js',
  launcherType: 'Nodejs', shouldAddHelpers: false,
  maxDuration: 60,
}, null, 2));
const security = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
await writeFile(path.join(output, 'config.json'), JSON.stringify({
  version: 3,
  routes: [
    { src: '/api/(.*)', dest: '/native' },
    { src: '/', dest: '/dashboard.html', headers: { ...security, 'Cache-Control': 'no-cache' } },
    { src: '/assets/(.*)', headers: { ...security, 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/sw.js', headers: { 'Cache-Control': 'no-cache' }, continue: true },
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/dashboard.html', headers: { ...security, 'Cache-Control': 'no-cache' } },
  ],
}, null, 2));
const packageInfo = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
console.log(`Self-hosted WorldMonitor ${packageInfo.version}: ${byOutput.size} native API modules`);
