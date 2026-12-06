// Top-bar search: countries and cities offline, then OpenStreetMap (Photon) online. Results are cached.
import { html, flag, debounce } from '../util.js';
import { searchOffline, countryName } from '../geo.js';
import { store, cacheGeocode } from '../store.js';

export function initSearch(input, { onVisit, onWish }) {
  const box = html`<div class="search-results" hidden></div>`;
  input.parentElement.appendChild(box);
  let results = [];
  let active = -1;
  let seq = 0;

  const show = (list, note = '') => {
    results = list;
    active = list.length ? 0 : -1;
    box.hidden = !list.length && !note;
    box.replaceChildren(
      ...list.map(
        (r, i) => html`<div class="result ${i === active ? 'active' : ''}" data-i="${i}">
          <span class="r-flag">${flag(r.country)}</span>
          <span class="r-text"><b>${r.name}</b><small>${r.kind === 'country' ? 'Country' : r.label || countryName(r.country)}</small></span>
          <button class="btn small" data-act="visit" title="I've been here">${r.kind === 'country' ? 'Been there' : '📍 Pin'}</button>
          <button class="btn small ghost" data-act="wish" title="Add to wishlist">☆ Wish</button>
        </div>`,
      ),
      ...(note ? [html`<div class="search-note">${note}</div>`] : []),
    );
  };

  const highlight = () => box.querySelectorAll('.result').forEach((el, i) => el.classList.toggle('active', i === active));

  const runOnline = debounce(async (q, id) => {
    const key = q.trim().toLowerCase();
    let online = store.data.geocodeCache[key];
    let note = '';
    if (!online) {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`).then((r) => r.json());
        if (res.ok) {
          online = res.results.filter((r) => r.country);
          cacheGeocode(q, online);
        } else note = 'Offline: showing built-in countries and major cities only.';
      } catch {
        note = 'Offline: showing built-in countries and major cities only.';
      }
    }
    if (id !== seq) return;
    const offline = searchOffline(q);
    const merged = [...offline];
    for (const r of online || []) {
      if (r.kind === 'country' && offline.some((o) => o.kind === 'country' && o.country === r.country)) continue;
      if (merged.some((o) => o.name === r.name && o.country === r.country && Math.abs(o.lat - r.lat) < 0.3)) continue;
      merged.push(r);
    }
    show(merged.slice(0, 10), note);
  }, 300);

  input.addEventListener('input', () => {
    const q = input.value;
    const id = ++seq;
    if (q.trim().length < 2) return show([]);
    show(searchOffline(q), 'Searching…');
    runOnline(q, id);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') (active = Math.min(results.length - 1, active + 1)), highlight(), e.preventDefault();
    else if (e.key === 'ArrowUp') (active = Math.max(0, active - 1)), highlight(), e.preventDefault();
    else if (e.key === 'Enter' && results[active]) pick(results[active], e.shiftKey ? 'wish' : 'visit');
    else if (e.key === 'Escape') close();
  });
  box.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus in the input
  box.addEventListener('click', (e) => {
    const row = e.target.closest('.result');
    if (!row) return;
    pick(results[+row.dataset.i], e.target.closest('button')?.dataset.act || 'visit');
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('focus', () => results.length && (box.hidden = false));

  function close() {
    box.hidden = true;
  }
  function pick(r, act) {
    close();
    input.value = '';
    results = [];
    input.blur();
    (act === 'wish' ? onWish : onVisit)(r);
  }
  return { focus: () => input.focus() };
}
