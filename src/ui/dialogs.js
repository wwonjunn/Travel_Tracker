import { html } from '../util.js';

// ---- toasts (with optional Undo) ----
let toastHost;
export function toast(message, { action, label = 'Undo', ms = 5000 } = {}) {
  toastHost ||= document.body.appendChild(html`<div class="toasts"></div>`);
  const el = html`<div class="toast"><span>${message}</span>${action ? html`<button>${label}</button>` : ''}</div>`;
  if (action) {
    el.querySelector('button').onclick = () => {
      action();
      close();
    };
  }
  toastHost.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const close = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  };
  setTimeout(close, ms);
  return close;
}

// ---- confirm dialog (never the browser's blocking confirm()) ----
export function confirmDialog({ title, message, confirmLabel = 'Delete', danger = true }) {
  return new Promise((resolve) => {
    const el = html`<div class="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <h3>${title}</h3>
        ${message ? html`<p>${message}</p>` : ''}
        <div class="modal-actions">
          <button class="btn ghost" data-v="0">Cancel</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${confirmLabel}</button>
        </div>
      </div>
    </div>`;
    const done = (v) => {
      el.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') (e.stopPropagation(), done(false));
      if (e.key === 'Enter') (e.stopPropagation(), done(true));
    };
    el.addEventListener('click', (e) => {
      if (e.target === el) done(false);
      const v = e.target.closest('button')?.dataset.v;
      if (v) done(v === '1');
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(el);
    el.querySelector('.btn:last-child').focus();
  });
}

// ---- small floating menu (right-click on the map) ----
let openMenu = null;
export function closeMenu() {
  openMenu?.remove();
  openMenu = null;
}
export function contextMenu({ x, y, title, items }) {
  closeMenu();
  const el = html`<div class="ctx-menu">
    <div class="ctx-title">${title}</div>
    ${items.map((it, i) => html`<button data-i="${i}">${it.icon ? html`<i>${it.icon}</i>` : ''}${it.label}</button>`)}
  </div>`;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    closeMenu();
    items[+b.dataset.i].run();
  });
  document.body.appendChild(el);
  placeNear(el, x, y);
  openMenu = el;
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  function outside(e) {
    if (!el.contains(e.target)) closeMenu();
    if (!el.isConnected || !el.contains(e.target)) document.removeEventListener('pointerdown', outside, true);
  }
  return {
    setTitle: (t) => {
      const n = el.querySelector('.ctx-title');
      if (n) n.textContent = t;
    },
  };
}

/** Position a floating element next to (x, y), kept inside the window. */
export function placeNear(el, x, y, gap = 12) {
  const r = el.getBoundingClientRect();
  const W = window.innerWidth;
  const H = window.innerHeight;
  let left = x + gap;
  let top = y - 20;
  if (left + r.width > W - 10) left = x - r.width - gap;
  if (left < 10) left = Math.max(10, (W - r.width) / 2);
  if (top + r.height > H - 10) top = H - r.height - 10;
  if (top < 64) top = 64;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}
