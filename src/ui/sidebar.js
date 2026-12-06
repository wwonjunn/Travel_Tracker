// Left panel: the list of visited places, the wishlist, and small stats.
import { html, flag, formatVisit, latestDate, earliestDate } from '../util.js';
import { geo, countryName } from '../geo.js';
import { store, subscribe, visitedCountries, moveWish, setSetting } from '../store.js';
import { markWishVisited } from './card.js';

const CONTINENTS = ['Europe', 'Asia', 'Africa', 'North America', 'South America', 'Oceania', 'Antarctica'];

export function initSidebar(el, app) {
  const ui = { tab: 'visited', query: '', sort: 'recent', filter: 'all' };
  el.innerHTML = '';
  el.append(html`<div class="side-inner">
    <nav class="tabs" role="tablist">
      <button class="tab on" data-tab="visited">Visited <span class="count" data-count="visited"></span></button>
      <button class="tab" data-tab="wishlist">Wishlist <span class="count" data-count="wishlist"></span></button>
    </nav>
    <section class="pane" data-pane="visited">
      <div class="list-tools">
        <input class="filter-input" type="search" placeholder="Filter your places" />
        <div class="tool-row">
          <div class="seg small" data-group="filter">
            <button data-v="all" class="on">All</button><button data-v="country">Countries</button><button data-v="region">Regions</button><button data-v="place">Places</button>
          </div>
          <select class="sort" title="Sort">
            <option value="recent">Newest trip</option>
            <option value="oldest">Oldest trip</option>
            <option value="name">Name</option>
            <option value="country">Country</option>
          </select>
        </div>
      </div>
      <ul class="mark-list"></ul>
    </section>
    <section class="pane" data-pane="wishlist" hidden>
      <div class="list-tools">
        <div class="tool-row">
          <button class="btn small" data-act="add-wish">+ Add a place</button>
          <label class="toggle"><input type="checkbox" data-setting="showWishlistOnMap" /> Show on map</label>
        </div>
      </div>
      <ol class="wish-list"></ol>
    </section>
    <section class="stats"></section>
  </div>`);

  const $ = (s) => el.querySelector(s);
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) {
      ui.tab = t.dataset.tab;
      el.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b === t));
      el.querySelectorAll('.pane').forEach((p) => (p.hidden = p.dataset.pane !== ui.tab));
    }
    if (t.closest('[data-group="filter"]')) {
      ui.filter = t.dataset.v;
      t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
      renderList();
    }
    if (t.dataset.act === 'add-wish') app.focusSearch('wish');
    if (t.dataset.act === 'wish-visited') return markWishVisited(t.closest('li').dataset.id);
    if (t.dataset.act === 'toggle-stats') {
      el.querySelector('.stats').classList.toggle('open');
    }
  });
  el.addEventListener('click', (e) => {
    if (e.target.closest('button, input, select, .drag')) return;
    const li = e.target.closest('li[data-id]');
    if (li) app.focusMark(li.dataset.id);
  });
  $('.filter-input').addEventListener('input', (e) => ((ui.query = e.target.value.toLowerCase()), renderList()));
  $('.sort').addEventListener('change', (e) => ((ui.sort = e.target.value), renderList()));
  el.querySelector('[data-setting]').addEventListener('change', (e) => setSetting(e.target.dataset.setting, e.target.checked));

  // ---- visited list ----
  function renderList() {
    const items = store.data.visited.map((m) => ({
      m,
      name: m.type === 'place' ? m.name : m.name || countryName(m.country),
      date: latestDate(m),
    }));
    let list = items.filter(({ m, name }) => {
      if (ui.filter !== 'all' && m.type !== ui.filter) return false;
      if (!ui.query) return true;
      return (name + ' ' + countryName(m.country) + ' ' + (m.notes || '')).toLowerCase().includes(ui.query);
    });
    const byName = (a, b) => a.name.localeCompare(b.name);
    if (ui.sort === 'name') list.sort(byName);
    else if (ui.sort === 'country') {
      const rank = { country: 0, region: 1, place: 2 };
      list.sort((a, b) => countryName(a.m.country).localeCompare(countryName(b.m.country)) || rank[a.m.type] - rank[b.m.type] || byName(a, b));
    }
    else {
      const dir = ui.sort === 'recent' ? -1 : 1;
      const key = (x) => (ui.sort === 'recent' ? x.date : earliestDate(x.m));
      list.sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        if (!ka && !kb) return byName(a, b);
        if (!ka) return 1; // undated last
        if (!kb) return -1;
        return dir * ka.localeCompare(kb) || byName(a, b);
      });
    }
    const ul = $('.mark-list');
    if (!store.data.visited.length) {
      ul.replaceChildren(html`<li class="empty">Click a country on the map to mark it visited, or search above to drop a pin on a city.<br/><br/>Right-click the map to pin any spot.</li>`);
      return;
    }
    if (!list.length) return ul.replaceChildren(html`<li class="empty">Nothing matches.</li>`);
    ul.replaceChildren(
      ...list.map(({ m, name }) => {
        const visits = m.visits || [];
        const last = visits.length ? formatVisit(visits[visits.length - 1]) : '';
        const sub = m.type === 'region' ? [regionType(m), countryName(m.country)].filter(Boolean).join(' · ') : m.type === 'place' ? (m.country ? countryName(m.country) : `${m.lat.toFixed(2)}°, ${m.lng.toFixed(2)}°`) : [geo.byId.get(m.country)?.continent, placesCount(m.country)].filter(Boolean).join(' · ');
        return html`<li data-id="${m.id}" class="${m.type}">
          ${m.type === 'place'
            ? html`<span class="li-pin" style="--c:${m.color || app.theme().pin}"></span>`
            : html`<span class="li-flag">${flag(m.country)}</span>`}
          <span class="li-text"><b>${name}</b><small>${sub}</small></span>
          <span class="li-date">${last}${visits.length > 1 ? html`<em> +${visits.length - 1}</em>` : ''}</span>
        </li>`;
      }),
    );
  }
  const regionType = (m) => geo.regionsById.get(m.region)?.properties.type || '';
  const placesCount = (code) => {
    const n = store.data.visited.filter((m) => m.type === 'place' && m.country === code).length;
    return n ? `${n} ${n === 1 ? 'place' : 'places'}` : '';
  };

  // ---- wishlist (drag to reorder) ----
  let dragId = null;
  function renderWish() {
    const ol = $('.wish-list');
    el.querySelector('[data-setting="showWishlistOnMap"]').checked = !!store.data.settings.showWishlistOnMap;
    if (!store.data.wishlist.length) {
      ol.replaceChildren(html`<li class="empty">Places you'd love to go. Add one with the button above, or search and choose ☆ Wish.</li>`);
      return;
    }
    const prio = { 1: 'High', 2: 'Medium', 3: 'Someday' };
    ol.replaceChildren(
      ...store.data.wishlist.map(
        (m) => html`<li data-id="${m.id}" draggable="true">
          <span class="drag" title="Drag to reorder">⋮⋮</span>
          <span class="li-flag">${flag(m.country)}</span>
          <span class="li-text"><b>${m.name || countryName(m.country)}</b>
            <small>${[m.type === 'place' ? countryName(m.country) : null, m.target ? 'by ' + formatVisit({ start: m.target }) : null, m.notes].filter(Boolean).join(' · ')}</small></span>
          ${m.priority ? html`<span class="prio p${m.priority}">${prio[m.priority]}</span>` : ''}
          <button class="icon-btn" data-act="wish-visited" title="Mark as visited">✓</button>
        </li>`,
      ),
    );
  }
  const ol = $('.wish-list');
  ol.addEventListener('dragstart', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    dragId = li.dataset.id;
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  ol.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const li = e.target.closest('li[data-id]');
    ol.querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    if (!li || li.dataset.id === dragId) return;
    const r = li.getBoundingClientRect();
    li.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
  });
  ol.addEventListener('drop', (e) => {
    e.preventDefault();
    const target = ol.querySelector('.drop-before, .drop-after');
    if (target && dragId) {
      let idx = store.data.wishlist.findIndex((m) => m.id === target.dataset.id);
      if (target.classList.contains('drop-after')) idx += 1;
      moveWish(dragId, idx);
    }
  });
  ol.addEventListener('dragend', () => {
    dragId = null;
    ol.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((n) => n.classList.remove('dragging', 'drop-before', 'drop-after'));
  });

  // ---- stats ----
  function renderStats() {
    const visited = visitedCountries();
    const sovereign = [...visited].filter((id) => geo.byId.get(id)?.sovereign);
    const territories = [...visited].filter((id) => geo.byId.has(id) && !geo.byId.get(id).sovereign);
    const total = geo.totalCountries;
    const pct = ((sovereign.length / total) * 100).toFixed(1);
    const places = store.data.visited.filter((m) => m.type === 'place').length;
    const regionCount = store.data.visited.filter((m) => m.type === 'region').length;
    const byCont = CONTINENTS.map((c) => {
      const all = [...geo.byId.values()].filter((x) => x.continent === c && (x.sovereign || c === 'Antarctica'));
      const n = all.filter((x) => visited.has(x.id)).length;
      return { c, n, total: all.length };
    }).filter((x) => x.total);
    const open = el.querySelector('.stats').classList.contains('open');
    const s = el.querySelector('.stats');
    s.replaceChildren(html`<div>
      <button class="stats-head" data-act="toggle-stats" title="Show by continent">
        <span class="big">${sovereign.length}<small> / ${total}</small></span>
        <span class="stats-line">countries · ${pct}% of the world<br/>${places} ${places === 1 ? 'place' : 'places'} pinned${regionCount ? ` · ${regionCount} ${regionCount === 1 ? 'region' : 'regions'}` : ''}${territories.length ? ` · ${territories.length} ${territories.length === 1 ? 'territory' : 'territories'}` : ''}</span>
        <span class="chev">${open ? '▾' : '▸'}</span>
      </button>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <ul class="continents">${byCont.map(
        (x) => html`<li><span>${x.c}</span><span class="cbar"><i style="width:${(x.n / x.total) * 100}%"></i></span><span class="cn">${x.n}/${x.total}</span></li>`,
      )}</ul>
    </div>`);
  }

  function renderCounts() {
    el.querySelector('[data-count="visited"]').textContent = visitedCountries().size || '';
    el.querySelector('[data-count="wishlist"]').textContent = store.data.wishlist.length || '';
  }

  const renderAll = () => {
    renderList();
    renderWish();
    renderStats();
    renderCounts();
  };
  subscribe((c) => {
    if (c.reason === 'saving' || c.reason === 'saved') return;
    renderAll();
  });
  renderAll();
  return { showTab: (tab) => el.querySelector(`[data-tab="${tab}"]`).click() };
}
