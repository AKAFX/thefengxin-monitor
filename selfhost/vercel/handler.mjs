import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let initialization;

async function nativeApp() {
  if (!initialization) {
    initialization = (async () => {
      if ((process.env.WM_SESSION_SECRET ?? '').length < 32) {
        throw new Error('WM_SESSION_SECRET must contain at least 32 characters');
      }
      process.env.LOCAL_API_MODE = 'docker';
      if (!process.env.UPSTASH_REDIS_REST_URL && process.env.KV_REST_API_URL) {
        process.env.UPSTASH_REDIS_REST_URL = process.env.KV_REST_API_URL;
      }
      if (!process.env.UPSTASH_REDIS_REST_TOKEN && process.env.KV_REST_API_TOKEN) {
        process.env.UPSTASH_REDIS_REST_TOKEN = process.env.KV_REST_API_TOKEN;
      }
      process.env.LOCAL_API_RESOURCE_DIR = root;
      process.env.LOCAL_API_DATA_DIR = '/tmp/worldmonitor';
      process.env.LOCAL_API_TOKEN = randomBytes(32).toString('base64url');
      const { mkdir } = await import('node:fs/promises');
      await mkdir(process.env.LOCAL_API_DATA_DIR, { recursive: true });
      const { createLocalApiServer } = await import(
        pathToFileURL(path.join(root, 'src-tauri/sidecar/local-api-server.mjs')).href
      );
      const app = await createLocalApiServer({
        port: 0, resourceDir: root, dataDir: process.env.LOCAL_API_DATA_DIR,
        mode: 'docker', publicHttps: '1',
      });
      await app.start();
      process.env.LOCAL_API_PORT = String(app.context.port);
      app.server.unref();
      return app;
    })().catch(error => {
      initialization = undefined;
      throw error;
    });
  }
  return initialization;
}

export default async function handler(req, res) {
  const host = String(req.headers.host ?? '');
  const origin = req.headers.origin;
  const allowedHosts = new Set([
    'monitor.thefengxin.com',
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
    ...(process.env.VERCEL ? [] : [host]),
  ].filter(Boolean));
  if (!allowedHosts.has(host) || (origin && origin !== `https://${host}`
    && !(process.env.VERCEL === undefined && origin === `http://${host}`))) {
    res.writeHead(403, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'Origin not allowed' }));
    return;
  }
  try {
    const app = await nativeApp();
    // Match nginx's transport hop. Public callers cannot supply this identity,
    // the original Authorization and desktop-key cookies remain caller-owned.
    req.headers['x-worldmonitor-local-token'] = process.env.LOCAL_API_TOKEN;
    req.headers['x-real-ip'] = process.env.VERCEL
      ? String(req.headers['x-vercel-forwarded-for'] ?? 'unknown').split(',')[0].trim()
      : req.socket.remoteAddress;
    req.headers['x-forwarded-for'] = req.headers['x-real-ip'];
    req.headers['x-forwarded-host'] = host;
    req.headers['x-forwarded-proto'] = process.env.VERCEL ? 'https' : 'http';
    await app.handleRequest(req, res);
  } catch (error) {
    console.error('[selfhost] request failed:', error.message);
    if (!res.headersSent) {
      res.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: 'Self-hosted API unavailable' }));
    } else {
      res.destroy();
    }
  }
}
