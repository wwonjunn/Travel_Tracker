// The popup card for a mark: shows only the fields you've filled in, and edits everything.
import { html, flag, formatVisit, PIN_COLORS, DATE_RE } from '../util.js';
import { geo, countryName, regionAt, regionInfo } from '../geo.js';
import { store, findMark, placesIn, regionsIn, markCountry, updateMark, deleteMark, snapshot, restore, wishToVisited, subscribe } from '../store.js';
import { confirmDialog, toast, placeNear } from './dialogs.js';
import { pinSvg } from '../pin.js';

let el = null;
let current = null; // { id, editing, pos }
let app = null;

export function initCard(appApi) {
  app = appApi;
  subscribe((change) => {
    if (!current) return;
    if (!findMark(current.id)) return closeCard();
    if (!current.editing && change.reason !== 'saving' && change.reason !== 'saved') renderCard();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current && !document.querySelector('.modal-backdrop')) closeCard();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!el || el.contains(e.target) || current?.editing) return;
    if (e.target.closest('.modal-backdrop, .ctx-menu, .sidebar, .toasts, .topbar')) return;
    // a click on the map will open another card or mark a country; close this one first
    closeCard();
  });
}

export function closeCard() {
  el?.remove();
  el = null;
  current = null;
}

export const isEditingCard = () => !!current?.editing;

export function openCard(id, pos, opts = {}) {
  closeCard();
  current = { id, pos, editing: !!opts.edit, fresh: !!opts.fresh, addVisit: !!opts.addVisit };
  renderCard();
}

function renderCard() {
  const m = findMark(current.id);
  if (!m) return closeCard();
  const isWish = store.data.wishlist.includes(m);
  const next = current.editing ? editView(m, isWish) : isWish ? wishView(m) : markView(m);
  next.classList.add('card');
  if (el) el.replaceWith(next);
  else document.body.appendChild(next);
  el = next;
  placeNear(el, current.pos.x, current.pos.y);
  if (current.editing) {
    const focus = current.addVisit ? el.querySelector('.visit-row:last-child .v-start') : el.querySelector('input, textarea');
    focus?.focus();
    current.addVisit = false;
  }
}

function header(m, sub) {
  const icon = m.type === 'place' ? html`<span class="card-pin">${pinSvgRaw(m.color || app.theme().pin)}</span>` : html`<span class="card-flag">${flag(m.country)}</span>`;
  return html`<header class="card-head">
    ${icon}
    <div class="card-title">
      <h3>${m.type === 'place' ? m.name : m.name || countryName(m.country)}</h3>
      <div class="card-sub">${sub}</div>
    </div>
    <button class="icon-btn close" title="Close (Esc)">×</button>
  </header>`;
}
const pinSvgRaw = (color) => {
  const t = document.createElement('template');
  t.innerHTML = pinSvg(color, 22);
  return t.content.firstElementChild;
};

function markView(m) {
  const pins = m.type !== 'place' ? placesIn(m.country).filter((p) => m.type === 'country' || p.region === m.region || regionOf(p) === m.region) : [];
  const regions = m.type === 'country' ? regionsIn(m.country) : [];
  const c = geo.byId.get(m.country);
  const sub =
    m.type === 'region'
      ? [m.kind || regionInfo(m.region)?.type, [flag(m.country), countryName(m.country)].join(' ')].filter(Boolean).join(' · ')
      : m.type === 'place'
      ? m.country ? [flag(m.country), countryName(m.country)].join(' ') : `${m.lat.toFixed(3)}°, ${m.lng.toFixed(3)}°`
      : [c?.continent, pins.length ? `${pins.length} ${pins.length === 1 ? 'place' : 'places'} pinned` : null].filter(Boolean).join(' · ');
  const visits = (m.visits || []).map(formatVisit).filter(Boolean);
  const empty = !visits.length && !m.notes;
  const card = html`<div class="card-view">
    ${header(m, sub)}
    ${current.fresh ? html`<div class="card-fresh">✓ Marked as visited</div>` : ''}
    ${visits.length ? html`<ul class="card-visits">${visits.map((v) => html`<li>${v}</li>`)}</ul>` : ''}
    ${m.notes ? html`<p class="card-notes">${m.notes}</p>` : ''}
    ${empty && !current.fresh ? html`<p class="card-empty">No dates or notes yet.</p>` : ''}
    ${pins.length || regions.length
      ? html`<div class="card-places">${regions.map((r) => html`<button class="chip region" data-place="${r.id}"><i></i>${r.name}</button>`)}${pins.map((p) => html`<button class="chip" data-place="${p.id}"><i style="background:${p.color || app.theme().pin}"></i>${p.name}</button>`)}</div>`
      : ''}
    ${m.type === 'region' && !store.data.visited.some((x) => x.type === 'country' && x.country === m.country)
      ? html`<button class="link-btn" data-act="whole">Mark all of ${countryName(m.country)} visited</button>`
      : ''}
    <footer class="card-actions">
      <button class="btn small" data-act="edit">Edit</button>
      <button class="btn small" data-act="visit">+ Add visit</button>
      <span class="spacer"></span>
      <button class="btn small ghost danger-text" data-act="delete">Delete</button>
    </footer>
  </div>`;
  card.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.classList.contains('close')) return closeCard();
    if (t.dataset.place) return app.focusMark(t.dataset.place);
    const act = t.dataset.act;
    if (act === 'edit') edit();
    if (act === 'visit') edit(true);
    if (act === 'delete') remove(m);
    if (act === 'whole') {
      markCountry(m.country);
      app.focusMark(store.data.visited.find((x) => x.type === 'country' && x.country === m.country).id);
    }
  });
  return card;
}

const regionOf = (p) => (p.lat != null ? regionAt(p.lng, p.lat, p.country)?.id : null);

function wishView(m) {
  const sub = [m.type === 'place' ? [flag(m.country), countryName(m.country)].join(' ') : 'Country', 'Wishlist'].join(' · ');
  const prio = { 1: 'High priority', 2: 'Medium priority', 3: 'Someday' }[m.priority];
  const card = html`<div class="card-view">
    ${header(m, sub)}
    ${prio || m.target ? html`<ul class="card-visits">${prio ? html`<li>${prio}</li>` : ''}${m.target ? html`<li>Target: ${formatVisit({ start: m.target })}</li>` : ''}</ul>` : ''}
    ${m.notes ? html`<p class="card-notes">${m.notes}</p>` : ''}
    <footer class="card-actions">
      <button class="btn small primary" data-act="visited">✓ Mark as visited</button>
      <button class="btn small" data-act="edit">Edit</button>
      <span class="spacer"></span>
      <button class="btn small ghost danger-text" data-act="delete">Delete</button>
    </footer>
  </div>`;
  card.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.classList.contains('close')) return closeCard();
    if (t.dataset.act === 'edit') edit();
    if (t.dataset.act === 'visited') markWishVisited(m.id);
    if (t.dataset.act === 'delete') remove(m);
  });
  return card;
}

export function markWishVisited(id) {
  const mark = wishToVisited(id);
  if (!mark) return;
  closeCard();
  app.focusMark(mark.id, { edit: true, addVisit: true, fresh: true });
}

function edit(addVisit = false) {
  current.editing = true;
  current.addVisit = addVisit;
  renderCard();
}

async function remove(m) {
  const isWish = store.data.wishlist.includes(m);
  const name = m.name || countryName(m.country);
  const inside = !isWish && m.type === 'country' ? placesIn(m.country).length + regionsIn(m.country).length : 0;
  const ok = await confirmDialog({
    title: isWish ? `Remove ${name} from your wishlist?` : m.type === 'country' ? `Unmark all of ${name}?` : `Delete ${name}?`,
    message: isWish
      ? ''
      : m.type === 'country'
        ? `The whole-country mark and its dates and notes will be deleted.${inside ? ` Your ${inside} ${inside === 1 ? 'pin or region' : 'pins and regions'} inside ${name} stay.` : ''}`
        : 'Its dates and notes will be deleted.',
    confirmLabel: isWish ? 'Remove' : m.type === 'country' ? 'Unmark' : 'Delete',
  });
  if (!ok) return;
  const before = snapshot();
  deleteMark(m.id);
  closeCard();
  toast(`Deleted ${name}`, { action: () => restore(before) });
}

// ---------- edit form ----------
function visitRow(v = {}) {
  return html`<div class="visit-row">
    <input class="v-start" placeholder="YYYY-MM-DD" value="${v.start || ''}" aria-label="Start date" />
    <button type="button" class="icon-btn cal" data-for="v-start" title="Pick a date">${calendarIcon()}</button>
    <span class="dash">–</span>
    <input class="v-end" placeholder="end (optional)" value="${v.end || ''}" aria-label="End date" />
    <button type="button" class="icon-btn cal" data-for="v-end" title="Pick a date">${calendarIcon()}</button>
    <button type="button" class="icon-btn remove-visit" title="Remove this visit">×</button>
  </div>`;
}
const calendarIcon = () =>
  html`<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5 1.5v3M11 1.5v3"/></svg>`;

function editView(m, isWish) {
  const isPlace = m.type === 'place';
  const visits = [...(m.visits || [])];
  if (current.addVisit || (!visits.length && !isWish)) visits.push({});
  const form = html`<form class="card-edit" autocomplete="off">
    ${header(m, isWish ? 'Edit wishlist item' : 'Edit')}
    ${isPlace ? html`<label class="field"><span>Name</span><input name="name" value="${m.name}" required /></label>` : ''}
    ${isWish
      ? html`<div class="field-row">
          <label class="field"><span>Priority</span>
            <select name="priority">
              <option value="">None</option>
              <option value="1" ${m.priority === 1 ? 'selected' : ''}>High</option>
              <option value="2" ${m.priority === 2 ? 'selected' : ''}>Medium</option>
              <option value="3" ${m.priority === 3 ? 'selected' : ''}>Someday</option>
            </select></label>
          <label class="field"><span>Target date</span><input name="target" placeholder="YYYY-MM" value="${m.target || ''}" /></label>
        </div>`
      : html`<div class="field"><span>Visits <em>YYYY, YYYY-MM or YYYY-MM-DD; all optional</em></span>
          <div class="visits">${visits.map(visitRow)}</div>
          <button type="button" class="btn small ghost add-visit">+ Add another visit</button>
        </div>`}
    ${isPlace && !isWish
      ? html`<div class="field"><span>Pin color</span>
          <div class="swatches">
            <button type="button" class="swatch default ${!m.color ? 'on' : ''}" data-color="" title="Theme default" style="background:${app.theme().pin}"></button>
            ${PIN_COLORS.map((c) => html`<button type="button" class="swatch ${m.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}"></button>`)}
            <label class="swatch custom ${m.color && !PIN_COLORS.includes(m.color) ? 'on' : ''}" title="Custom color"><input type="color" value="${m.color || app.theme().pin}" /></label>
          </div></div>`
      : ''}
    <label class="field"><span>Notes</span><textarea name="notes" rows="3" placeholder="Anything you want to remember">${m.notes || ''}</textarea></label>
    <p class="form-error" hidden></p>
    <footer class="card-actions">
      <button type="submit" class="btn small primary">Save</button>
      <button type="button" class="btn small ghost" data-act="cancel">Cancel</button>
      <span class="spacer"></span>
      <button type="button" class="btn small ghost danger-text" data-act="delete">Delete</button>
    </footer>
  </form>`;

  let color = m.color || '';
  form.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.classList.contains('close') || t.dataset.act === 'cancel') {
      current.editing = false;
      if (t.classList.contains('close')) return closeCard();
      return renderCard();
    }
    if (t.dataset.act === 'delete') return remove(m);
    if (t.classList.contains('add-visit')) {
      const row = visitRow();
      form.querySelector('.visits').appendChild(row);
      row.querySelector('.v-start').focus();
    }
    if (t.classList.contains('remove-visit')) t.closest('.visit-row').remove();
    if (t.classList.contains('cal')) pickDate(t.parentElement.querySelector('.' + t.dataset.for), t);
    if (t.classList.contains('swatch')) {
      color = t.dataset.color;
      form.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s === t));
    }
  });
  form.querySelector('.swatch.custom input')?.addEventListener('input', (e) => {
    color = e.target.value;
    form.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s.classList.contains('custom')));
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const fd = new FormData(form);
    const patch = { notes: fd.get('notes').trim() };
    if (isPlace) patch.name = fd.get('name').trim() || m.name;
    if (isPlace && !isWish) patch.color = color;
    if (isWish) {
      patch.priority = fd.get('priority') ? +fd.get('priority') : undefined;
      patch.target = fd.get('target').trim();
      if (patch.target && !DATE_RE.test(patch.target)) return showErr(err, 'Target date should look like 2027, 2027-03 or 2027-03-15.');
    } else {
      const out = [];
      for (const row of form.querySelectorAll('.visit-row')) {
        let start = row.querySelector('.v-start').value.trim();
        let end = row.querySelector('.v-end').value.trim();
        if (!start && !end) continue;
        for (const d of [start, end]) if (d && !DATE_RE.test(d)) return showErr(err, `"${d}" isn't a date. Use 2027, 2027-02 or 2027-02-10.`);
        if (!start) [start, end] = [end, ''];
        if (end && end < start) [start, end] = [end, start];
        out.push(end && end !== start ? { start, end } : { start });
      }
      out.sort((a, b) => a.start.localeCompare(b.start));
      patch.visits = out;
    }
    current.editing = false;
    current.fresh = false;
    updateMark(m.id, patch);
    renderCard();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit();
  });
  return form;
}

function showErr(el, msg) {
  el.textContent = msg;
  el.hidden = false;
}

/** Open the native date picker, but keep the text field (which also allows just a year or month). */
function pickDate(input, anchor) {
  const picker = document.createElement('input');
  picker.type = 'date';
  picker.className = 'hidden-date';
  if (/^\d{4}-\d{2}-\d{2}$/.test(input.value)) picker.value = input.value;
  anchor.after(picker);
  picker.addEventListener('change', () => {
    input.value = picker.value;
    picker.remove();
  });
  picker.addEventListener('blur', () => setTimeout(() => picker.remove(), 200));
  try {
    picker.showPicker();
  } catch {
    picker.focus();
  }
}
