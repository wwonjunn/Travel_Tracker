// The 3D globe view. Same data, colors and pins as the 2D map. Loaded only when first opened.
import { geo } from './geo.js';
import { geoBounds, geoCentroid } from 'd3-geo';
import { store, visitedCountries, wishCountries, wholeCountries, regionMark } from './store.js';
import { pinSvg, wishMarkup } from './pin.js';

export async function createGlobe(container, handlers) {
  const [{ default: Globe }, THREE] = await Promise.all([import('globe.gl'), import('three')]);
  const el = document.createElement('div');
  el.className = 'globe3d';
  container.appendChild(el);

  let theme = null;
  let hoverId = null;
  let lastRegionKey = '';
  const smallIds = new Set();
  const material = new THREE.MeshPhongMaterial({ shininess: 4 });

  const globe = new Globe(el, { animateIn: true })
    .globeMaterial(material)
    .showGraticules(true)
    .atmosphereAltitude(0.13)
    .polygonsData(geo.features)
    .polygonAltitude((f) => (f.properties.region ? 0.013 : wholeCountries().has(f.properties.id) ? 0.011 : visitedCountries().has(f.properties.id) ? 0.006 : 0.004))
    .polygonsTransitionDuration(450)
    .polygonLabel((f) => (f.properties.id || f.properties.region ? `<div class="globe-label">${f.properties.name}</div>` : ''))
    .onPolygonHover((f) => {
      hoverId = f?.properties.id || f?.properties.region || null;
      el.style.cursor = hoverId ? 'pointer' : '';
      paint();
    })
    .onPolygonClick((f, e, c) => {
      const pos = { x: e.clientX, y: e.clientY };
      if (f.properties.region) return handlers.onMarkClick(regionMark(f.properties.region)?.id, pos);
      if (f.properties.id) handlers.onCountryClick(f.properties.id, pos, { lng: c.lng, lat: c.lat });
    })
    .onPolygonRightClick((f, e, c) => handlers.onContextMenu({ lat: c.lat, lng: c.lng, x: e.clientX, y: e.clientY }))
    .onGlobeRightClick((c, e) => handlers.onContextMenu({ lat: c.lat, lng: c.lng, x: e.clientX, y: e.clientY }))
    .htmlLat('lat')
    .htmlLng('lng')
    .htmlAltitude((d) => (d.kind === 'dot' ? 0.012 : 0.014))
    .htmlTransitionDuration(0)
    .htmlElementVisibilityModifier((el, visible) => {
      el.style.opacity = visible ? '' : '0';
      el.style.pointerEvents = visible ? 'auto' : 'none';
    })
    .htmlElement((d) => makeElement(d));
  globe.pointOfView({ lat: 25, lng: 10, altitude: 2.3 });
  globe.controls().autoRotate = false;
  globe.controls().zoomSpeed = 0.8;

  // tiny countries get a dot here as well, so they stay clickable
  for (const c of geo.byId.values()) {
    const area = c.features.reduce((s, f) => s + (f.geometry ? polygonSpan(f) : 0), 0);
    if (area < 0.6) smallIds.add(c.id);
  }

  function polygonSpan(f) {
    const [[x0, y0], [x1, y1]] = geo.byId.get(f.properties.id)?.bounds || [[0, 0], [0, 0]];
    return Math.abs(x1 - x0) * Math.abs(y1 - y0);
  }

  function makeElement(d) {
    const wrap = document.createElement('div');
    wrap.className = `globe-mark ${d.kind}`;
    if (d.kind === 'pin') {
      wrap.innerHTML = pinSvg(d.color, 30);
      wrap.title = d.name;
      if (d.drop) wrap.classList.add('drop');
    } else if (d.kind === 'wish') {
      wrap.innerHTML = `<svg width="20" height="20" viewBox="-10 -10 20 20">${wishMarkup(theme.wish)}</svg>`;
      wrap.title = d.name + ' (wishlist)';
    } else {
      const visited = visitedCountries().has(d.id);
      wrap.innerHTML = `<span style="background:${visited ? theme.visited : theme.land};border-color:${visited ? theme.surface : theme.border}"></span>`;
      wrap.title = d.name;
    }
    wrap.addEventListener('click', (e) => {
      e.stopPropagation();
      if (d.kind === 'dot') handlers.onCountryClick(d.id, { x: e.clientX, y: e.clientY });
      else handlers.onMarkClick(d.id, { x: e.clientX, y: e.clientY });
    });
    return wrap;
  }

  function paint() {
    const visited = visitedCountries();
    const whole = wholeCountries();
    const wish = store.data.settings.showWishlistOnMap ? wishCountries() : new Set();
    globe
      .polygonCapColor((f) => {
        if (f.properties.region) return f.properties.region === hoverId ? theme.visitedHover : theme.visited;
        const id = f.properties.id;
        if (whole.has(id)) return id === hoverId ? theme.visitedHover : theme.visited;
        if (visited.has(id)) return id === hoverId ? theme.partialHover : theme.partial;
        if (id && id === hoverId) return theme.hover;
        if (wish.has(id)) return theme.hover;
        return theme.land;
      })
      .polygonStrokeColor((f) => (wish.has(f.properties.id) && !visited.has(f.properties.id) ? theme.wish : theme.border));
  }

  function render(change = {}) {
    if (!theme) return;
    const whole = wholeCountries();
    const regionPolys = store.data.visited
      .filter((m) => m.type === 'region' && !whole.has(m.country) && geo.regionsById.has(m.region))
      .map((m) => ({ type: 'Feature', geometry: geo.regionsById.get(m.region).geometry, properties: { region: m.region, name: m.name, country: m.country } }));
    const key = regionPolys.map((p) => p.properties.region).join();
    if (key !== lastRegionKey) {
      lastRegionKey = key;
      globe.polygonsData([...geo.features, ...regionPolys]);
    }
    paint();
    globe.polygonAltitude(globe.polygonAltitude());
    const items = [];
    for (const m of store.data.visited) {
      if (m.type === 'place') items.push({ kind: 'pin', id: m.id, name: m.name, lat: m.lat, lng: m.lng, color: m.color || theme.pin, drop: change.reason === 'add' && change.id === m.id });
    }
    for (const id of smallIds) {
      const c = geo.byId.get(id);
      items.push({ kind: 'dot', id, name: c.name, lat: c.label[1], lng: c.label[0] });
    }
    if (store.data.settings.showWishlistOnMap) {
      for (const m of store.data.wishlist) if (m.type === 'place') items.push({ kind: 'wish', id: m.id, name: m.name, lat: m.lat, lng: m.lng });
    }
    globe.htmlElementsData(items);
  }

  function setTheme(t) {
    theme = t;
    material.color = new THREE.Color(t.ocean);
    globe.backgroundColor(t.globeBg).atmosphereColor(t.atmosphere).polygonSideColor(() => t.border + '55');
    render();
  }

  function flyToCountry(code) {
    const c = geo.byId.get(code);
    if (!c) return;
    const [[x0, y0], [x1, y1]] = c.bounds;
    const span = Math.min(120, Math.max(Math.abs(y1 - y0), Math.abs(x1 - x0) * 0.6));
    globe.pointOfView({ lat: c.label[1], lng: c.label[0], altitude: Math.max(0.35, Math.min(2.2, span / 30)) }, 1100);
  }
  function flyToRegion(id) {
    const f = geo.regionsById.get(id);
    if (!f) return;
    const [[x0, y0], [x1, y1]] = geoBounds(f);
    const [lng, lat] = geoCentroid(f);
    const span = Math.max(Math.abs(y1 - y0), Math.abs(x1 - x0) * 0.6);
    globe.pointOfView({ lat, lng, altitude: Math.max(0.3, Math.min(1.8, span / 12)) }, 1100);
  }
  const flyToPoint = (lng, lat) => globe.pointOfView({ lat, lng, altitude: 0.45 }, 1100);

  const resize = () => {
    const r = container.getBoundingClientRect();
    globe.width(r.width).height(r.height);
  };
  new ResizeObserver(resize).observe(container);
  resize();

  return {
    el,
    render,
    setTheme,
    flyToCountry,
    flyToRegion,
    flyToPoint,
    resize,
    resetView: () => globe.pointOfView({ altitude: 2.3 }, 800),
    zoomBy: (f) => {
      const pov = globe.pointOfView();
      globe.pointOfView({ altitude: Math.max(0.15, Math.min(5, pov.altitude / f)) }, 300);
    },
    pause: () => globe.pauseAnimation(),
    resume: () => globe.resumeAnimation(),
  };
}
