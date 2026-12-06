// The push-pin graphic, shared by the 2D map (SVG) and the globe (HTML elements).
// The pin's needle tip sits at (0, 0); everything else is drawn above it.

export function mix(hex, target, amount) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  const tn = target.startsWith('#') ? parseInt(target.slice(1), 16) : target === 'white' ? 0xffffff : 0;
  const tc = [tn >> 16, (tn >> 8) & 255, tn & 255];
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((c, i) => Math.round(c + (tc[i] - c) * amount));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

export const gradId = (color) => 'pg-' + color.replace(/[^a-z0-9]/gi, '');

export function pinGradient(color, id = gradId(color)) {
  return `<radialGradient id="${id}" cx="38%" cy="32%" r="70%" fx="32%" fy="26%">
    <stop offset="0" stop-color="${mix(color, 'white', 0.55)}"/>
    <stop offset="0.35" stop-color="${color}"/>
    <stop offset="1" stop-color="${mix(color, 'black', 0.45)}"/>
  </radialGradient>`;
}

export const shadowDefs = (id = 'pin-shadow') => `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#000" stop-opacity="0.38"/>
    <stop offset="1" stop-color="#000" stop-opacity="0"/>
  </radialGradient>`;
export const SHADOW_DEFS = shadowDefs();

/** Inner SVG markup of a pin (no wrapper). */
export function pinMarkup(color, ids = { grad: gradId(color), shadow: 'pin-shadow' }) {
  return `
    <ellipse class="pin-shadow" cx="5" cy="-1.5" rx="7.5" ry="3.6" fill="url(#${ids.shadow})"/>
    <ellipse cx="0" cy="0" rx="1.6" ry="0.7" fill="#000" opacity="0.35"/>
    <g class="pin-body">
      <line x1="0" y1="0" x2="-1.4" y2="-10" stroke="#8d8d8d" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="0.3" y1="-1" x2="-1" y2="-9.5" stroke="#d9d9d9" stroke-width="0.45" stroke-linecap="round"/>
      <circle cx="-1.6" cy="-13.2" r="6.2" fill="url(#${ids.grad})" stroke="${mix(color, 'black', 0.55)}" stroke-width="0.6" stroke-opacity="0.6"/>
      <ellipse cx="-3.6" cy="-15.4" rx="1.9" ry="1.4" fill="#fff" opacity="0.55"/>
    </g>`;
}

/** Wishlist marker: a quiet hollow ring, clearly different from a pin. */
export function wishMarkup(color) {
  return `
    <circle r="6.5" fill="${color}" fill-opacity="0.12" stroke="${color}" stroke-width="1.4" stroke-dasharray="2.2 1.8"/>
    <circle r="1.6" fill="${color}"/>`;
}

/** Standalone SVG element markup (for HTML contexts like the globe and the sidebar). */
// Each standalone SVG gets its own gradient ids: Chrome won't paint a gradient that lives
// inside a hidden SVG, so sharing ids with the (possibly hidden) 2D map would break pins.
let seq = 0;
export function pinSvg(color, size = 30) {
  const n = ++seq;
  const ids = { grad: `pgh${n}`, shadow: `psh${n}` };
  return `<svg width="${size}" height="${size * 1.1}" viewBox="-11 -22 22 24" style="overflow:visible">
    <defs>${pinGradient(color, ids.grad)}${shadowDefs(ids.shadow)}</defs>${pinMarkup(color, ids)}</svg>`;
}
