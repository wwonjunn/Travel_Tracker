// Tiny local "server" for the travel map, mounted inside the Vite dev server.
//   GET  /api/data            -> current contents of data.json (+ version hash)
//   PUT  /api/data            -> write data.json (backup first), rejects if the file changed on disk
//   GET  /api/geocode?q=...   -> place search via Photon (OSM), Nominatim fallback
//   GET  /api/reverse?lat&lng -> reverse geocode
// It also watches data.json and tells the open page when you edit the file by hand.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const USER_AGENT = 'travelmap-local/1.0 (personal offline travel map)';
const SNAPSHOT_DAYS = 30;

export const EMPTY_DATA = {
  settings: { theme: 'vintage', view: '2d', showWishlistOnMap: false, showCityLabels: false },
  visited: [],
  wishlist: [],
  geocodeCache: {},
};

const hash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);

export function createDataApi({ file }) {
  const dataFile = path.resolve(file);
  const dir = path.dirname(dataFile);
  const base = path.basename(dataFile, '.json');
  const backupFile = path.join(dir, `${base}.backup.json`);
  const snapshotDir = path.join(dir, 'backups');
  let lastWritten = null; // hash of the last content *we* wrote, to ignore our own file events

  function ensureFile() {
    if (!fs.existsSync(dataFile)) {
      fs.writeFileSync(dataFile, JSON.stringify(EMPTY_DATA, null, 2) + '\n');
      console.log(`  [travelmap] created ${dataFile}`);
    }
  }

  function readData() {
    ensureFile();
    const text = fs.readFileSync(dataFile, 'utf8');
    const version = hash(text);
    try {
      return { ok: true, version, file: dataFile, data: JSON.parse(text) };
    } catch (err) {
      return { ok: false, version, file: dataFile, error: describeJsonError(text, err) };
    }
  }

  function snapshot(text) {
    const day = new Date().toISOString().slice(0, 10);
    const target = path.join(snapshotDir, `${base}-${day}.json`);
    if (fs.existsSync(target)) return;
    fs.mkdirSync(snapshotDir, { recursive: true });
    fs.writeFileSync(target, text);
    const old = fs.readdirSync(snapshotDir).filter((f) => f.startsWith(`${base}-`) && f.endsWith('.json')).sort();
    for (const f of old.slice(0, Math.max(0, old.length - SNAPSHOT_DAYS))) fs.unlinkSync(path.join(snapshotDir, f));
  }

  function writeData(data) {
    const text = JSON.stringify(data, null, 2) + '\n';
    if (fs.existsSync(dataFile)) {
      const current = fs.readFileSync(dataFile, 'utf8');
      fs.writeFileSync(backupFile, current); // previous version, always
      snapshot(current); // first write of the day keeps a dated copy
    }
    const tmp = `${dataFile}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, dataFile); // atomic: never leaves a half-written file
    lastWritten = hash(text);
    return lastWritten;
  }

  // ---- live updates: tell open pages when the file is edited by hand (Server-Sent Events) ----
  const clients = new Set();
  let timer;
  const watcher = fs.watch(dir, (event, name) => {
    if (name && name !== path.basename(dataFile)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!fs.existsSync(dataFile)) return;
      const result = readData();
      if (result.version === lastWritten) {
        lastWritten = null; // our own write: ignore it once
        return;
      }
      console.log(`  [travelmap] ${path.basename(dataFile)} changed on disk, updating the page`);
      for (const res of clients) res.write(`data: ${JSON.stringify({ version: result.version })}\n\n`);
    }, 150);
  });
  const keepAlive = setInterval(() => {
    for (const res of clients) res.write(': ping\n\n');
  }, 25000);

  ensureFile();
  console.log(`  [travelmap] data file: ${dataFile}`);

  async function handle(req, res, next) {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return next();
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    try {
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write(': connected\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (url.pathname === '/api/data' && req.method === 'GET') return send(200, readData());
      if (url.pathname === '/api/data' && req.method === 'PUT') {
        const body = JSON.parse(await readBody(req));
        const current = readData();
        if (body.baseVersion && body.baseVersion !== current.version) {
          return send(409, { ok: false, error: 'The data file changed on disk since the page loaded it.', version: current.version });
        }
        if (!current.ok && !body.force) {
          return send(409, { ok: false, error: 'The data file has a syntax error; fix it before saving from the app.' });
        }
        const data = body.data;
        if (!data || typeof data !== 'object' || !Array.isArray(data.visited) || !Array.isArray(data.wishlist)) {
          return send(400, { ok: false, error: 'Refusing to save: data must have "visited" and "wishlist" arrays.' });
        }
        return send(200, { ok: true, version: writeData(data) });
      }
      if (url.pathname === '/api/geocode') return send(200, await geocode(url.searchParams.get('q') || ''));
      if (url.pathname === '/api/reverse') {
        return send(200, await reverse(+url.searchParams.get('lat'), +url.searchParams.get('lng')));
      }
      return send(404, { ok: false, error: 'not found' });
    } catch (err) {
      console.error('  [travelmap]', err);
      return send(500, { ok: false, error: String(err.message || err) });
    }
  }

  function close() {
    watcher.close();
    clearInterval(keepAlive);
    for (const res of clients) res.end();
  }

  return { handle, close, file: dataFile };
}

/** The same API mounted inside Vite's dev server (`npm run dev:vite`, for working on the app). */
export function travelDataApi({ file }) {
  let api;
  return {
    name: 'travelmap-data-api',
    configureServer(server) {
      api = createDataApi({ file });
      server.middlewares.use((req, res, next) => api.handle(req, res, next));
      server.httpServer?.on('close', () => api.close());
    },
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function describeJsonError(text, err) {
  const m = /position (\d+)/.exec(err.message);
  if (!m) return err.message;
  const pos = +m[1];
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  const col = pos - before.lastIndexOf('\n');
  return `${err.message.replace(/ in JSON at position \d+.*/, '')} (line ${line}, column ${col})`;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

function fromPhoton(f) {
  const p = f.properties;
  const [lng, lat] = f.geometry.coordinates;
  const context = [p.city !== p.name ? p.city : null, p.state, p.country].filter(Boolean);
  return {
    name: p.name || p.city || p.country,
    label: context.join(', '),
    country: (p.countrycode || '').toUpperCase(),
    kind: p.type === 'country' ? 'country' : 'place',
    lat: +lat.toFixed(5),
    lng: +lng.toFixed(5),
  };
}

function fromNominatim(r) {
  const a = r.address || {};
  return {
    name: r.name || a.city || a.town || a.village || r.display_name.split(',')[0],
    label: r.display_name.split(',').slice(1, 4).join(',').trim(),
    country: (a.country_code || '').toUpperCase(),
    kind: r.addresstype === 'country' ? 'country' : 'place',
    lat: +(+r.lat).toFixed(5),
    lng: +(+r.lon).toFixed(5),
  };
}

async function geocode(q) {
  q = q.trim();
  if (q.length < 2) return { ok: true, results: [] };
  try {
    const j = await fetchJson(`https://photon.komoot.io/api/?limit=8&lang=en&q=${encodeURIComponent(q)}`);
    return { ok: true, source: 'photon', results: j.features.map(fromPhoton) };
  } catch (err) {
    try {
      const j = await fetchJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&q=${encodeURIComponent(q)}`);
      return { ok: true, source: 'nominatim', results: j.map(fromNominatim) };
    } catch (err2) {
      return { ok: false, error: `Online search unavailable (${err2.message})`, results: [] };
    }
  }
}

async function reverse(lat, lng) {
  try {
    const j = await fetchJson(`https://photon.komoot.io/reverse?lang=en&lat=${lat}&lon=${lng}`);
    const f = j.features[0];
    if (!f) return { ok: true, result: null };
    const r = fromPhoton(f);
    r.name = f.properties.city || f.properties.name || f.properties.state || r.name;
    return { ok: true, result: r };
  } catch {
    try {
      const j = await fetchJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${lat}&lon=${lng}`);
      return { ok: true, result: j && !j.error ? fromNominatim(j) : null };
    } catch (err) {
      return { ok: false, error: err.message, result: null };
    }
  }
}
