export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Tagged template that builds a DOM element from HTML. Interpolations are escaped unless wrapped in raw(). */
export function html(strings, ...values) {
  const out = strings.reduce((acc, s, i) => acc + s + (i < values.length ? toHtml(values[i]) : ''), '');
  const t = document.createElement('template');
  t.innerHTML = out.trim();
  return t.content.childElementCount === 1 ? t.content.firstElementChild : t.content;
}
export const raw = (s) => ({ __raw: String(s) });
function toHtml(v) {
  if (v == null || v === false) return '';
  if (Array.isArray(v)) return v.map(toHtml).join('');
  if (v.__raw !== undefined) return v.__raw;
  if (typeof Node !== 'undefined' && v instanceof Node) {
    if (v.nodeType === 11) return [...v.childNodes].map((n) => n.outerHTML ?? esc(n.textContent)).join('');
    return v.outerHTML ?? esc(v.textContent);
  }
  return esc(v);
}

export const flag = (code) =>
  code && /^[A-Z]{2}$/.test(code) && code !== 'XK'
    ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : '🏳️';

export const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

// ---- Dates: "2027", "2027-02" or "2027-02-10" are all valid ----
export const DATE_RE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, d: day };
};
function fmt(p, { year = true } = {}) {
  return [p.d, p.m ? MONTHS[p.m - 1] : null, year ? p.y : null].filter((x) => x != null).join(' ');
}
export function formatVisit(v) {
  if (!v || (!v.start && !v.end)) return '';
  if (!v.end || v.end === v.start) return fmt(parts(v.start || v.end));
  if (!v.start) return 'until ' + fmt(parts(v.end));
  const a = parts(v.start);
  const b = parts(v.end);
  if (a.y === b.y && a.m && a.m === b.m && a.d && b.d) return `${a.d}–${b.d} ${MONTHS[a.m - 1]} ${a.y}`;
  if (a.y === b.y) return `${fmt(a, { year: false })} – ${fmt(b)}`;
  return `${fmt(a)} – ${fmt(b)}`;
}
/** Sort key: the latest visit date, or '' when undated. */
export const latestDate = (mark) =>
  (mark.visits || []).reduce((max, v) => {
    const d = v.end || v.start || '';
    return d > max ? d : max;
  }, '');
export const earliestDate = (mark) =>
  (mark.visits || []).reduce((min, v) => {
    const d = v.start || v.end || '';
    return d && (!min || d < min) ? d : min;
  }, '');

export const PIN_COLORS = ['#b8322a', '#d9822b', '#d8b331', '#4f8a4b', '#2f7f86', '#2f5b9a', '#6d4c9f', '#b0457b', '#3b3b3b'];
