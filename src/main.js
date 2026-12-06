import './styles.css';
document.body.classList.add('ready');
import { html } from './util.js';
import { loadGeo, geo, countryAt, countryName, nearestCity, regionAt } from './geo.js';
import { store, load, subscribe, setSetting, markCountry, markRegion, regionMark, wholeCountries, addPlace, addWish, findMark, countryMark, snapshot, restore, visitedCountries, onNotify } from './store.js';
import { THEMES, applyThemeVars } from './themes.js';
import { createMap2D } from './map2d.js';
import { initCard, openCard, closeCard, isEditingCard } from './ui/card.js';
import { initSidebar } from './ui/sidebar.js';
import { initSearch } from './ui/search.js';
import { toast, contextMenu, closeMenu } from './ui/dialogs.js';

const $ = (s) => document.querySelector(s);
const host = $('#map-host');
let map2d = null;
let globe = null;
let globePromise = null;
let globeDirty = true;
let sidebar = null;
let search = null;

const theme = () => THEMES[store.data.settings.theme] || THEMES.vintage;
const activeView = () => (store.data.settings.view === '3d' && globe ? globe : map2d);

// ---------- actions ----------
const handlers = {
  onCountryClick(code, pos, ll) {
    closeMenu();
    if (isEditingCard()) return;
    // Marking by region: the click fills just the state / province / prefecture under the cursor.
    const region = store.data.settings.markBy === 'region' && ll && !wholeCountries().has(code) ? regionAt(ll.lng, ll.lat, code) : null;
    if (region) {
      const existing = regionMark(region.id);
      if (existing) return openCard(existing.id, pos);
      const before = snapshot();
      const m = markRegion(region);
      openCard(m.id, pos, { fresh: true });
      toast(`Marked ${region.name} as visited`, { action: () => (restore(before), closeCard()) });
      return;
    }
    if (wholeCountries().has(code) || (visitedCountries().has(code) && store.data.settings.markBy !== 'region')) {
      const m = countryMark(code) || markCountry(code);
      return openCard(m.id, pos);
    }
    const before = snapshot();
    const m = markCountry(code);
    openCard(m.id, pos, { fresh: true });
    toast(`Marked ${countryName(code)} as visited`, { action: () => (restore(before), closeCard()) });
  },
  onMarkClick(id, pos) {
    closeMenu();
    if (isEditingCard()) return;
    openCard(id, pos);
  },
  onContextMenu({ lng, lat, x, y }) {
    if (isEditingCard()) return;
    closeCard();
    const code = countryAt(lng, lat);
    const near = nearestCity(lng, lat, 30);
    let name = near?.name || (code ? `Place in ${countryName(code)}` : 'Pinned place');
    let label = near ? `Near ${near.name}${code ? ', ' + countryName(code) : ''}` : code ? countryName(code) : 'Open water';
    const items = [
      { icon: '📍', label: 'Pin this spot as visited', run: () => dropPin({ name, lat, lng, country: code }, { x, y }, true) },
      { icon: '☆', label: 'Add this spot to wishlist', run: () => wish({ kind: 'place', name, lat, lng, country: code }) },
    ];
    const region = code ? regionAt(lng, lat, code) : null;
    if (region && !regionMark(region.id) && !wholeCountries().has(code))
      items.push({ icon: '✓', label: `Mark ${region.name} visited`, run: () => handlers.onCountryClick(code, { x, y }, { lng, lat }) });
    if (code && !wholeCountries().has(code))
      items.push({ icon: '✓', label: `Mark all of ${countryName(code)} visited`, run: () => {
        const m = markCountry(code);
        openCard(m.id, { x, y }, { fresh: true });
      } });
    const menu = contextMenu({ x, y, title: label, items });
    fetch(`/api/reverse?lat=${lat}&lng=${lng}`)
      .then((r) => r.json())
      .then((res) => {
        if (res.result?.name) {
          name = res.result.name;
          menu.setTitle(`${res.result.name}${res.result.label ? ' · ' + res.result.label : ''}`);
        }
      })
      .catch(() => {});
  },
};

function dropPin(place, pos, edit = false) {
  const m = addPlace(place);
  setTimeout(() => openCard(m.id, pos || stageCenter(), { fresh: true, edit }), edit ? 200 : 450);
  toast(`Pinned ${place.name}`);
}

function wish(r) {
  const country = r.country || countryAt(r.lng, r.lat);
  addWish(r.kind === 'country' ? { type: 'country', name: countryName(country), country } : { type: 'place', name: r.name, country, lat: r.lat, lng: r.lng });
  sidebar.showTab('wishlist');
  if (!$('.layout').classList.contains('side-open')) toggleSidebar(true);
  toast(`Added ${r.kind === 'country' ? countryName(country) : r.name} to your wishlist`);
}

function stageCenter() {
  const r = host.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Fly the current view to a mark and open its card. */
function focusMark(id, opts = {}) {
  const m = findMark(id);
  if (!m) return;
  closeCard();
  const view = activeView();
  if (m.type === 'place') view.flyToPoint(m.lng, m.lat);
  else if (m.type === 'region') view.flyToRegion(m.region);
  else view.flyToCountry(m.country);
  setTimeout(() => openCard(id, stageCenter(), opts), 750);
}

// ---------- views ----------
async function ensureGlobe() {
  if (globe) return globe;
  globePromise ||= import('./globe3d.js').then(({ createGlobe }) => createGlobe(host, handlers));
  globe = await globePromise;
  globe.setTheme(theme());
  return globe;
}

async function showView(view) {
  document.querySelectorAll('#view-toggle button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  closeCard();
  if (view === '3d') {
    $('#loading').hidden = !!globe;
    $('#loading').textContent = 'Spinning up the globe…';
    await ensureGlobe();
    $('#loading').hidden = true;
    if (store.data.settings.view !== '3d') return; // switched back while loading
    globe.el.hidden = false;
    map2d.el.hidden = true;
    globe.resume();
    globe.resize();
    if (globeDirty) globe.render();
    globeDirty = false;
  } else {
    map2d.el.hidden = false;
    map2d.resize();
    if (globe) {
      globe.el.hidden = true;
      globe.pause();
    }
  }
}

function setTheme(name) {
  setSetting('theme', name);
  applyTheme();
}
function applyTheme() {
  const t = theme();
  applyThemeVars(t);
  document.body.dataset.theme = store.data.settings.theme;
  document.querySelectorAll('#theme-picker button').forEach((b) => b.classList.toggle('on', b.dataset.theme === store.data.settings.theme));
  map2d?.setTheme(t);
  globe?.setTheme(t);
}

function toggleSidebar(force) {
  const open = $('.layout').classList.toggle('side-open', force);
  localStorage.setItem('travelmap.sidebar', open ? '1' : '0');
}

// ---------- top bar ----------
function initTopbar() {
  $('#theme-picker').replaceChildren(
    ...Object.entries(THEMES).map(
      ([key, t]) => html`<button data-theme="${key}" title="${t.label}" style="--a:${t.ocean};--b:${t.land};--c:${t.visited}"><i></i></button>`,
    ),
  );
  $('#theme-picker').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setTheme(b.dataset.theme);
  });
  $('#view-toggle').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    setSetting('view', b.dataset.view);
    showView(b.dataset.view);
  });
  $('#toggle-sidebar').addEventListener('click', () => toggleSidebar());
  document.querySelector('.zoom-controls').addEventListener('click', (e) => {
    const z = e.target.closest('button')?.dataset.zoom;
    const v = activeView();
    if (z === 'in') v.zoomBy(1.8);
    if (z === 'out') v.zoomBy(1 / 1.8);
    if (z === 'reset') v.resetView();
  });

  const menu = $('#menu');
  const renderMenu = () => {
    const s = store.data.settings;
    menu.replaceChildren(html`<div>
      <div class="menu-label">Clicking the map marks</div>
      <div class="menu-item seg small" data-markby>
        <button data-v="region" class="${s.markBy === 'region' ? 'on' : ''}">States &amp; regions</button><button data-v="country" class="${s.markBy !== 'region' ? 'on' : ''}">Whole countries</button>
      </div>
      <hr/>
      <label class="menu-item"><input type="checkbox" data-setting="showWishlistOnMap" ${s.showWishlistOnMap ? 'checked' : ''}/> Show wishlist on map</label>
      <label class="menu-item"><input type="checkbox" data-setting="showCityLabels" ${s.showCityLabels ? 'checked' : ''}/> Major city labels (2D)</label>
      <hr/>
      <button class="menu-item" data-act="export">Export map as PNG…</button>
      <hr/>
      <div class="menu-note">Your data is saved to<br/><code>${store.file || 'data.json'}</code><br/>with a backup next to it.</div>
    </div>`);
  };
  $('#menu-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    renderMenu();
    menu.hidden = !menu.hidden;
  });
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !e.target.closest('.menu-wrap')) menu.hidden = true;
  });
  menu.addEventListener('change', (e) => {
    const k = e.target.dataset.setting;
    if (k) setSetting(k, e.target.checked);
  });
  menu.addEventListener('click', async (e) => {
    const mb = e.target.closest('[data-markby] button');
    if (mb) {
      setSetting('markBy', mb.dataset.v);
      renderMenu();
      return;
    }
    if (e.target.closest('[data-act="export"]')) {
      menu.hidden = true;
      if (store.data.settings.view === '3d') {
        setSetting('view', '2d');
        await showView('2d');
      }
      const blob = await map2d.exportPng(3);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `travel-map-${store.data.settings.theme}-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Exported the map at 3× resolution');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.target.closest('input, textarea, select')) {
      e.preventDefault();
      search.focus();
    }
  });
}

function renderStatus() {
  const el = $('#save-status');
  if (store.error) el.textContent = 'Editing paused';
  else if (store.saveError) el.textContent = 'Not saved';
  else if (store.saving) el.textContent = 'Saving…';
  else el.textContent = 'Saved';
  el.classList.toggle('bad', !!(store.error || store.saveError));

  const banner = $('#error-banner');
  banner.hidden = !store.error;
  if (store.error)
    banner.replaceChildren(html`<div><b>Your data file has a typo, so editing is paused.</b> ${store.error}<br/>
      Fix it in your text editor and save; the map updates by itself. Nothing has been overwritten. (Last good version: <code>data.backup.json</code>)</div>`);
}

// ---------- boot ----------
async function boot() {
  await loadGeo();
  await load();
  onNotify((msg) => toast(msg, { ms: 6000 }));

  map2d = createMap2D(host, handlers);
  initTopbar();
  applyTheme();
  initCard({ focusMark, theme });
  sidebar = initSidebar($('#sidebar'), { focusMark, theme, focusSearch: () => search.focus() });
  search = initSearch($('#search'), {
    onVisit(r) {
      const code = r.country && geo.byId.has(r.country) ? r.country : countryAt(r.lng, r.lat);
      if (r.kind === 'country') {
        activeView().flyToCountry(code);
        setTimeout(() => {
          if (visitedCountries().has(code)) openCard((countryMark(code) || markCountry(code)).id, stageCenter());
          else handlers.onCountryClick(code, stageCenter());
        }, 800);
      } else {
        activeView().flyToPoint(r.lng, r.lat);
        setTimeout(() => dropPin({ name: r.name, lat: r.lat, lng: r.lng, country: code }, stageCenter()), 850);
      }
    },
    onWish: wish,
  });
  if (localStorage.getItem('travelmap.sidebar') !== '0') toggleSidebar(true);

  subscribe((change) => {
    renderStatus();
    if (change.reason === 'saving' || change.reason === 'saved') return;
    if (change.reason === 'external' || change.reason === 'settings' || change.reason === 'load') {
      if (document.body.dataset.theme !== store.data.settings.theme) applyTheme();
    }
    map2d.render(change);
    if (globe && store.data.settings.view === '3d') globe.render(change);
    else globeDirty = true;
  });
  renderStatus();
  $('#loading').hidden = true;
  await showView(store.data.settings.view);
}

boot().catch((err) => {
  console.error(err);
  $('#loading').hidden = false;
  $('#loading').textContent = `Something went wrong while starting: ${err.message}. Try a hard refresh (Cmd+Shift+R); if it keeps happening, restart the app.`;
});
