// Holds the travel data, talks to the local server, and auto-saves changes.
import { uid, DATE_RE } from './util.js';
import { geo, countryAt, regionAt, regionInfo } from './geo.js';

const DEFAULT_SETTINGS = { theme: 'vintage', view: '2d', markBy: 'region', showWishlistOnMap: false, showCityLabels: false };
const GEOCACHE_MAX = 300;

const listeners = new Set();
export const store = {
  data: null,
  version: null,
  error: null, // set when data.json can't be parsed: the app goes read-only until it's fixed
  saving: false,
  lastChange: null, // { reason, id } for animations
};

export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = (change) => {
  store.lastChange = change;
  for (const fn of listeners) fn(change);
};

// ---------- loading ----------
export async function load(reason = 'load') {
  const res = await fetch('/api/data').then((r) => r.json());
  store.version = res.version;
  store.file = res.file;
  if (!res.ok) {
    store.error = res.error;
    if (!store.data) store.data = normalize({});
    emit({ reason: 'error' });
    return;
  }
  store.error = null;
  const { data, changed } = normalizeWithFlag(res.data);
  store.data = data;
  emit({ reason });
  if (changed) scheduleSave(); // fill in ids / country codes added by hand
}

function normalizeWithFlag(raw) {
  const before = JSON.stringify(raw);
  const data = normalize(raw);
  return { data, changed: before !== JSON.stringify(data) };
}

function normVisits(visits) {
  if (!Array.isArray(visits)) visits = visits ? [visits] : [];
  return visits
    .map((v) => (typeof v === 'string' ? { start: v } : v && typeof v === 'object' ? v : null))
    .filter(Boolean)
    .map((v) => {
      const out = {};
      if (v.start) out.start = String(v.start);
      if (v.end && v.end !== v.start) out.end = String(v.end);
      return out;
    });
}

const TYPES = ['country', 'region', 'place'];
function normMark(m, kind) {
  if (!m || typeof m !== 'object') return null;
  const type = TYPES.includes(m.type) ? m.type : m.lat != null && m.lng != null ? 'place' : m.region ? 'region' : 'country';
  const out = { id: m.id || uid(), type };
  if (m.country) out.country = String(m.country).toUpperCase();
  if (type === 'place') {
    out.name = m.name || 'Unnamed place';
    out.lat = +m.lat;
    out.lng = +m.lng;
    if (!out.country && geo.features.length) out.country = countryAt(out.lng, out.lat) || undefined;
  } else if (type === 'region') {
    if (!m.region) return null;
    out.region = String(m.region).toUpperCase();
    const info = regionInfo(out.region);
    if (!out.country) out.country = info?.country || out.region.split('-')[0];
    out.name = m.name || info?.name || out.region;
  } else if (m.name) out.name = m.name;
  if (!out.country && type !== 'place') return null;
  if (m.color) out.color = m.color;
  if (kind === 'visited') {
    const visits = normVisits(m.visits);
    if (visits.length) out.visits = visits;
  } else {
    if (m.priority) out.priority = +m.priority;
    if (m.target) out.target = String(m.target);
  }
  if (m.notes) out.notes = String(m.notes);
  // keep any extra fields people add by hand
  for (const [k, v] of Object.entries(m)) if (!(k in out) && !['visits', 'priority', 'target'].includes(k)) out[k] = v;
  return out;
}

/** If a country appears twice (easy to do when hand-editing), merge its visits and notes. */
function mergeCountries(list) {
  const seen = new Map();
  return list.filter((m) => {
    if (m.type === 'place') return true;
    const key = m.type === 'region' ? 'r:' + m.region : 'c:' + m.country;
    const first = seen.get(key);
    if (!first) return seen.set(key, m), true;
    if (m.visits) first.visits = [...(first.visits || []), ...m.visits];
    if (m.notes && m.notes !== first.notes) first.notes = [first.notes, m.notes].filter(Boolean).join('\n');
    return false;
  });
}

export function normalize(raw) {
  raw = raw && typeof raw === 'object' ? raw : {};
  return {
    ...raw,
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
    visited: mergeCountries((raw.visited || []).map((m) => normMark(m, 'visited')).filter(Boolean)),
    wishlist: (raw.wishlist || []).map((m) => normMark(m, 'wishlist')).filter(Boolean),
    geocodeCache: raw.geocodeCache && typeof raw.geocodeCache === 'object' ? raw.geocodeCache : {},
  };
}

// ---------- saving ----------
let saveTimer = null;
let pendingSave = false;
function scheduleSave() {
  if (store.error) return;
  pendingSave = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 350);
}

async function save() {
  if (store.saving) return scheduleSave();
  store.saving = true;
  pendingSave = false;
  emit({ reason: 'saving' });
  try {
    const res = await fetch('/api/data', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseVersion: store.version, data: store.data }),
    });
    const body = await res.json();
    if (res.status === 409) {
      store.saving = false;
      notify('Your data file changed on disk, so the app reloaded it. Please redo your last change.');
      return load('external');
    }
    if (!body.ok) throw new Error(body.error);
    store.version = body.version;
    store.saveError = null;
  } catch (err) {
    store.saveError = String(err.message || err);
    notify(`Couldn't save: ${store.saveError}`);
  } finally {
    store.saving = false;
    emit({ reason: 'saved' });
  }
}

let notifier = () => {};
export const onNotify = (fn) => (notifier = fn);
const notify = (msg) => notifier(msg);

/** Live updates: the local server tells us when data.json was edited by hand. */
function listenForFileChanges() {
  const events = new EventSource('/api/events');
  events.onmessage = (e) => {
    const { version } = JSON.parse(e.data);
    if (version === store.version) return;
    if (pendingSave || store.saving) return; // our own pending write wins; the server answers 409 if it truly conflicts
    load('external').then(() => !store.error && notify('Reloaded your edits from the data file.'));
  };
}
if (typeof EventSource !== 'undefined') listenForFileChanges();

// ---------- mutations ----------
function commit(change) {
  if (store.error) {
    notify('Fix the error in your data file first; editing is paused so nothing gets overwritten.');
    return false;
  }
  scheduleSave();
  emit(change);
  return true;
}

export const findMark = (id) => store.data.visited.find((m) => m.id === id) || store.data.wishlist.find((m) => m.id === id);
export const countryMark = (code) => store.data.visited.find((m) => m.type === 'country' && m.country === code);
export const placesIn = (code) => store.data.visited.filter((m) => m.type === 'place' && m.country === code);
export const regionsIn = (code) => store.data.visited.filter((m) => m.type === 'region' && m.country === code);
export const regionMark = (id) => store.data.visited.find((m) => m.type === 'region' && m.region === id);

/** Countries filled completely (marked as a whole). Others with regions or pins are "partly visited". */
export function wholeCountries() {
  const s = new Set();
  for (const m of store.data.visited) if (m.type === 'country') s.add(m.country);
  return s;
}

export function markRegion(info) {
  let m = regionMark(info.id);
  if (m) return m;
  m = { id: uid(), type: 'region', region: info.id, country: info.country, name: info.name };
  store.data.visited.push(m);
  commit({ reason: 'add', id: m.id, region: info.id, country: info.country });
  return m;
}

/** Set of ISO codes counted as visited: marked countries plus any country that holds a pin. */
export function visitedCountries() {
  const s = new Set();
  for (const m of store.data.visited) if (m.country) s.add(m.country);
  return s;
}
export function wishCountries() {
  const s = new Set();
  for (const m of store.data.wishlist) if (m.type === 'country' && m.country) s.add(m.country);
  return s;
}

export function setSetting(key, value) {
  if (store.data.settings[key] === value) return;
  store.data.settings[key] = value;
  if (!store.error) scheduleSave();
  emit({ reason: 'settings', key });
}

export function markCountry(code, extra = {}) {
  let m = countryMark(code);
  if (m) return m;
  m = { id: uid(), type: 'country', country: code, ...extra };
  store.data.visited.push(m);
  commit({ reason: 'add', id: m.id, country: code });
  return m;
}

export function addPlace({ name, lat, lng, country, color, visits, notes }) {
  country = country || countryAt(lng, lat) || undefined;
  const m = { id: uid(), type: 'place', name, country, lat: +(+lat).toFixed(5), lng: +(+lng).toFixed(5) };
  if (color) m.color = color;
  if (visits?.length) m.visits = visits;
  if (notes) m.notes = notes;
  store.data.visited.push(m);
  // Pinning a place also marks where it is: its region (state, province...) when marking by
  // region, otherwise the whole country.
  let newCountry = false;
  let newRegion = null;
  if (country && geo.byId.has(country) && !countryMark(country)) {
    const region = store.data.settings.markBy === 'region' ? regionAt(m.lng, m.lat, country) : null;
    if (region) {
      if (!regionMark(region.id)) {
        store.data.visited.push({ id: uid(), type: 'region', region: region.id, country, name: region.name });
        newRegion = region.id;
      }
    } else {
      store.data.visited.push({ id: uid(), type: 'country', country });
      newCountry = true;
    }
  }
  commit({ reason: 'add', id: m.id, country: newCountry || newRegion ? country : null, region: newRegion });
  return m;
}

export function updateMark(id, patch) {
  const m = findMark(id);
  if (!m) return;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === '' || v === null || (Array.isArray(v) && !v.length)) delete m[k];
    else m[k] = v;
  }
  // keep the file tidy: same key order as everything else
  const list = store.data.visited.includes(m) ? store.data.visited : store.data.wishlist;
  list[list.indexOf(m)] = normMark(m, list === store.data.visited ? 'visited' : 'wishlist');
  commit({ reason: 'update', id });
}

export function deleteMark(id, { withPlaces = false } = {}) {
  const m = findMark(id);
  if (!m) return;
  const list = store.data.visited.includes(m) ? 'visited' : 'wishlist';
  store.data[list] = store.data[list].filter((x) => x !== m);
  if (withPlaces && m.type === 'country') store.data.visited = store.data.visited.filter((x) => !(x.type !== 'country' && x.country === m.country));
  commit({ reason: 'delete', id, country: m.country, region: m.region });
}

/** Put back a deleted/added state (used by Undo). */
export function restore(snapshot) {
  store.data.visited = snapshot.visited;
  store.data.wishlist = snapshot.wishlist;
  commit({ reason: 'restore' });
}
export const snapshot = () => ({ visited: structuredClone(store.data.visited), wishlist: structuredClone(store.data.wishlist) });

export function addWish(item) {
  const m = { id: uid(), type: item.type || (item.lat != null ? 'place' : 'country'), name: item.name, country: item.country };
  if (m.type === 'place') Object.assign(m, { lat: +(+item.lat).toFixed(5), lng: +(+item.lng).toFixed(5) });
  for (const k of ['priority', 'target', 'notes']) if (item[k]) m[k] = item[k];
  store.data.wishlist.push(m);
  commit({ reason: 'wish-add', id: m.id });
  return m;
}

export function moveWish(id, toIndex) {
  const list = store.data.wishlist;
  const from = list.findIndex((m) => m.id === id);
  if (from < 0) return;
  const [m] = list.splice(from, 1);
  list.splice(toIndex > from ? toIndex - 1 : toIndex, 0, m);
  commit({ reason: 'wish-move', id });
}

/** Move a wishlist item to visited. Returns the new visited mark. */
export function wishToVisited(id) {
  const w = store.data.wishlist.find((m) => m.id === id);
  if (!w) return null;
  store.data.wishlist = store.data.wishlist.filter((m) => m !== w);
  let mark;
  if (w.type === 'place') {
    mark = addPlace({ name: w.name, lat: w.lat, lng: w.lng, country: w.country, notes: w.notes });
  } else {
    mark = countryMark(w.country) || markCountry(w.country, w.notes ? { notes: w.notes } : {});
    if (w.notes && !mark.notes) mark.notes = w.notes;
    commit({ reason: 'add', id: mark.id, country: w.country });
  }
  return mark;
}

export function cacheGeocode(query, results) {
  const c = store.data.geocodeCache;
  const key = query.trim().toLowerCase();
  delete c[key];
  c[key] = results.map(({ name, label, country, kind, lat, lng }) => ({ name, label, country, kind, lat, lng }));
  const keys = Object.keys(c);
  for (const k of keys.slice(0, Math.max(0, keys.length - GEOCACHE_MAX))) delete c[k];
  if (!store.error) scheduleSave(); // quiet: no emit, nothing visible changed
}

export const validDate = (d) => !d || DATE_RE.test(d);
