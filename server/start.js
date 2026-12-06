// `npm run dev` / `npm start`: build the app, then serve it from a small local server.
// Serving a finished build (instead of Vite's dev server) means nothing is bundled on the fly,
// so the page loads the same way every time you open it: no hard refresh needed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { createDataApi } from './data-api.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const file = (process.env.TRAVELMAP_DATA || path.join(root, 'data.json')).replace(/^~(?=\/)/, process.env.HOME);
const HOST = '127.0.0.1'; // local only: nothing on your network can reach it
const START_PORT = Number(process.env.PORT) || 5173;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ---- build only when needed: at first start, and after the code changes (e.g. a git pull) ----
const SOURCES = ['index.html', 'src', 'public', 'vite.config.js', 'package-lock.json'].map((p) => path.join(root, p));
function newestMtime(p) {
  if (!fs.existsSync(p)) return 0;
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.mtimeMs;
  return Math.max(st.mtimeMs, ...fs.readdirSync(p).map((f) => newestMtime(path.join(p, f))));
}
const builtAt = () => (fs.existsSync(path.join(dist, 'index.html')) ? fs.statSync(path.join(dist, 'index.html')).mtimeMs : 0);
let building = null;
async function ensureBuilt() {
  if (building) return building;
  if (builtAt() >= Math.max(...SOURCES.map(newestMtime))) return;
  console.log('  [travelmap] preparing the app…');
  building = build({ root, logLevel: 'warn', configFile: path.join(root, 'vite.config.js') }).finally(() => (building = null));
  return building;
}
await ensureBuilt();

const api = createDataApi({ file });

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const target = path.join(dist, rel);
  if (!target.startsWith(dist + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  // Built files under /assets have a content hash in their name, so they can be cached forever.
  // Everything else (index.html, map data) is checked every time, so an update shows up right away.
  const cache = rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] || 'application/octet-stream', 'Cache-Control': cache });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer((req, res) =>
  api.handle(req, res, async () => {
    // opening the page re-checks for code updates, so a background server never serves a stale app
    if (req.url === '/' || req.url.startsWith('/index.html')) {
      try {
        await ensureBuilt();
      } catch (err) {
        console.error('  [travelmap] build failed:', err.message);
      }
    }
    serveStatic(req, res);
  }),
);

async function alreadyRunning(port) {
  try {
    const res = await fetch(`http://${HOST}:${port}/api/data`, { signal: AbortSignal.timeout(1500) });
    return res.ok && 'ok' in (await res.json());
  } catch {
    return false;
  }
}

function listen(port) {
  server.once('error', async (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    if (await alreadyRunning(port)) {
      // Been There is already running in the background: just open it.
      const url = `http://${HOST}:${port}/`;
      console.log(`  Been There is already running at ${url}`);
      if (!process.env.NO_OPEN) openBrowser(url);
      api.close();
      setTimeout(() => process.exit(0), 300);
      return;
    }
    if (port < START_PORT + 20) return listen(port + 1);
    throw err;
  });
  server.listen(port, HOST, () => {
    const url = `http://${HOST}:${port}/`;
    console.log(`\n  Been There is running at ${url}\n  Press Ctrl+C to stop.\n`);
    if (!process.env.NO_OPEN) openBrowser(url);
  });
}

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

process.on('SIGINT', () => {
  api.close();
  server.close();
  process.exit(0);
});

listen(START_PORT);
