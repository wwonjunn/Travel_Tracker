// The main 2D wall map: Winkel Tripel projection, zoom/pan, push pins that keep their size.
import { select, pointer } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity } from 'd3-zoom';
import 'd3-transition';
import { geoPath, geoGraticule10, geoArea } from 'd3-geo';
import { geoWinkel3 } from 'd3-geo-projection';
import { geo, regionAt } from './geo.js';
import { store, visitedCountries, wishCountries, wholeCountries } from './store.js';
import { pinMarkup, pinGradient, SHADOW_DEFS, gradId, wishMarkup } from './pin.js';
import { noiseDataUrl } from './texture.js';

const SMALL_AREA = 8; // px² at zoom 1: countries smaller than this get a clickable dot

export function createMap2D(container, handlers) {
  const root = select(container).append('div').attr('class', 'map2d');
  const svg = root.append('svg').attr('class', 'map-svg');
  const defs = svg.append('defs');
  defs.html(SHADOW_DEFS);
  const gMap = svg.append('g').attr('class', 'g-map');
  const sphereFill = gMap.append('path').attr('class', 'sphere');
  const graticule = gMap.append('path').attr('class', 'graticule');
  const gCountries = gMap.append('g').attr('class', 'countries');
  const gRegions = gMap.append('g').attr('class', 'regions');
  const regionHover = gMap.append('path').attr('class', 'region-hover');
  const gWish = gMap.append('g').attr('class', 'wish-fill');
  const regionBorders = gMap.append('path').attr('class', 'region-borders');
  const coast = gMap.append('path').attr('class', 'coast');
  const borders = gMap.append('path').attr('class', 'borders');
  const gClips = defs.append('g').attr('class', 'clips');
  const sphereEdge = gMap.append('path').attr('class', 'sphere-edge');
  const gDots = svg.append('g').attr('class', 'dots');
  const gLabels = svg.append('g').attr('class', 'city-labels');
  const gWishPins = svg.append('g').attr('class', 'wish-pins');
  const gPins = svg.append('g').attr('class', 'pins');
  const texture = root.append('div').attr('class', 'map-texture');
  const vignette = root.append('div').attr('class', 'map-vignette');
  const tooltip = root.append('div').attr('class', 'tooltip');

  const projection = geoWinkel3();
  const path = geoPath(projection);
  let width = 0;
  let height = 0;
  let transform = zoomIdentity;
  let theme = null;
  let smallCountries = []; // { id, area, xy }
  let hoverId = null;
  const mainBounds = new Map();

  // ---- zoom & pan ----
  const zoom = d3zoom()
    .scaleExtent([1, 60])
    .clickDistance(5)
    .on('zoom', (e) => {
      transform = e.transform;
      gMap.attr('transform', transform);
      positionOverlays();
    });
  svg.call(zoom).on('dblclick.zoom', null);

  // ---- countries ----
  const countryPaths = gCountries
    .selectAll('path')
    .data(geo.features)
    .join('path')
    .attr('class', (f) => (f.properties.id ? 'country' : 'country inert'))
    .attr('data-id', (f) => f.properties.id)
    .on('pointerenter', (e, f) => hover(f.properties.id, e))
    .on('pointermove', (e) => (moveTooltip(e), queueRegionHover(e)))
    .on('pointerleave', () => hover(null))
    .on('click', (e, f) => {
      if (!f.properties.id) return;
      e.stopPropagation();
      handlers.onCountryClick(f.properties.id, clientPos(e), lngLatAt(e));
    });

  // ---- regions (states, provinces...) ----
  const byRegion = () => store.data.settings.markBy === 'region';
  let hoverRegion = null;
  let regionFrame = 0;
  function queueRegionHover(e) {
    if (!byRegion()) return;
    const ll = lngLatAt(e);
    cancelAnimationFrame(regionFrame);
    regionFrame = requestAnimationFrame(() => setHoverRegion(ll && hoverId ? regionAt(ll.lng, ll.lat, hoverId) : null));
  }
  function setHoverRegion(info) {
    if (info?.id === hoverRegion?.id) return;
    hoverRegion = info;
    const whole = wholeCountries().has(info?.country);
    regionHover.attr('d', info && !whole ? path(geo.regionsById.get(info.id)) : null);
    if (hoverId) {
      const c = geo.byId.get(hoverId);
      const marked = store.data.visited.some((m) => m.type === 'region' && m.region === info?.id);
      tooltip
        .html(info && !whole ? `<b>${info.name}</b><small>${c.name}</small>${marked ? '<span>visited</span>' : ''}` : `<b>${c.name}</b>${visitedCountries().has(hoverId) ? '<span>visited</span>' : ''}`)
        .classed('show', true);
    }
  }

  function hover(id, e) {
    hoverId = id;
    paintCountries(false);
    if (!id || hoverRegion?.country !== id) {
      hoverRegion = null;
      regionHover.attr('d', null);
    }
    if (!id) return tooltip.classed('show', false);
    const c = geo.byId.get(id);
    const visited = visitedCountries().has(id);
    tooltip.html(`<b>${c.name}</b>${visited ? '<span>visited</span>' : ''}`).classed('show', true);
    if (e) moveTooltip(e);
  }
  function moveTooltip(e) {
    const [x, y] = pointer(e, root.node());
    tooltip.style('transform', `translate(${x + 14}px, ${y + 12}px)`);
  }
  const clientPos = (e) => ({ x: e.clientX, y: e.clientY });

  // ---- right-click / long-press to add a pin ----
  function lngLatAt(e) {
    const [x, y] = pointer(e, svg.node());
    const p = projection.invert(transform.invert([x, y]));
    if (!p || !isFinite(p[0]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) return null;
    const back = projection(p);
    const [bx, by] = transform.apply(back);
    if (Math.hypot(bx - x, by - y) > 2) return null; // outside the map outline
    return { lng: p[0], lat: p[1] };
  }
  svg.on('contextmenu', (e) => {
    e.preventDefault();
    const ll = lngLatAt(e);
    if (ll) handlers.onContextMenu({ ...ll, ...clientPos(e) });
  });
  let pressTimer = null;
  svg.on('pointerdown.longpress', (e) => {
    if (e.pointerType !== 'touch') return;
    const start = clientPos(e);
    pressTimer = setTimeout(() => {
      const ll = lngLatAt(e);
      if (ll) handlers.onContextMenu({ ...ll, ...start });
    }, 600);
    const cancel = (ev) => {
      if (ev.type === 'pointermove' && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 8) return;
      clearTimeout(pressTimer);
      svg.on('pointermove.longpress pointerup.longpress pointercancel.longpress', null);
    };
    svg.on('pointermove.longpress pointerup.longpress pointercancel.longpress', cancel);
  });

  // ---- layout ----
  function resize() {
    const r = root.node().getBoundingClientRect();
    if (!r.width || !r.height) return;
    width = r.width;
    height = r.height;
    svg.attr('width', width).attr('height', height).attr('viewBox', `0 0 ${width} ${height}`);
    const pad = Math.max(12, Math.min(width, height) * 0.03);
    projection.fitExtent([[pad, pad], [width - pad, height - pad]], { type: 'Sphere' });
    zoom.extent([[0, 0], [width, height]]).translateExtent([[0, 0], [width, height]]);
    sphereFill.attr('d', path({ type: 'Sphere' }));
    sphereEdge.attr('d', path({ type: 'Sphere' }));
    graticule.attr('d', path(geoGraticule10()));
    countryPaths.attr('d', path);
    coast.attr('d', path(geo.coast));
    borders.attr('d', path(geo.borders));
    regionBorders.attr('d', path(geo.regionBorders));
    gRegions.selectAll('path').attr('d', (m) => path(geo.regionsById.get(m.region)));
    gClips.selectAll('clipPath').remove();
    computeSmall();
    mainBounds.clear();
    svg.call(zoom.transform, transform);
    render();
  }
  new ResizeObserver(() => resize()).observe(root.node());

  function computeSmall() {
    smallCountries = [];
    for (const c of geo.byId.values()) {
      const area = c.features.reduce((s, f) => s + path.area(f), 0);
      if (area < SMALL_AREA) smallCountries.push({ id: c.id, area, xy: projection(c.label) });
    }
  }

  // ---- painting ----
  function paintCountries(animateId) {
    if (!theme) return;
    const visited = visitedCountries();
    const whole = wholeCountries();
    const hov = (id) => id === hoverId && !(byRegion() && hoverRegion && !whole.has(id));
    countryPaths.each(function (f) {
      const id = f.properties.id;
      const fill = whole.has(id)
        ? hov(id) ? theme.visitedHover : theme.visited
        : visited.has(id)
          ? hov(id) ? theme.partialHover : theme.partial
          : id && hov(id) ? theme.hover : theme.land;
      const sel = select(this);
      if (animateId && id === animateId) sel.transition().duration(750).style('fill', fill);
      else sel.interrupt().style('fill', fill);
    });
    const showWish = store.data.settings.showWishlistOnMap;
    const wish = showWish ? wishCountries() : new Set();
    gWish
      .selectAll('path')
      .data(geo.features.filter((f) => wish.has(f.properties.id) && !visited.has(f.properties.id)), (f) => f.properties.id + f.properties.name)
      .join('path')
      .attr('d', path)
      .attr('fill', 'url(#wish-hatch)')
      .attr('stroke', theme.wish)
      .attr('stroke-width', 0.9)
      .attr('stroke-dasharray', '3 2')
      .attr('vector-effect', 'non-scaling-stroke');
  }

  function render(change = {}) {
    if (!theme || !width) return;
    const animateCountry = change.reason === 'add' || change.reason === 'delete' ? change.country : null;
    paintCountries(animateCountry);
    renderRegions(change);
    const visited = visitedCountries();
    const wished = store.data.settings.showWishlistOnMap ? wishCountries() : new Set();

    // tiny countries: dots with a generous hit area
    gDots
      .selectAll('g.dot')
      .data(smallCountries, (d) => d.id)
      .join((enter) => {
        const g = enter.append('g').attr('class', 'dot');
        g.append('circle').attr('class', 'dot-hit').attr('r', 10).attr('fill', 'transparent');
        g.append('circle').attr('class', 'dot-mark');
        g.on('pointerenter', (e, d) => hover(d.id, e))
          .on('pointermove', (e) => moveTooltip(e))
          .on('pointerleave', () => hover(null))
          .on('click', (e, d) => {
            e.stopPropagation();
            handlers.onCountryClick(d.id, clientPos(e));
          });
        return g;
      })
      .select('.dot-mark')
      .attr('r', (d) => (visited.has(d.id) ? 3.6 : 2.4))
      .attr('fill', (d) => (visited.has(d.id) ? theme.visited : theme.land))
      .attr('fill-opacity', (d) => (visited.has(d.id) ? 1 : 0.85))
      .attr('stroke', (d) => (visited.has(d.id) ? theme.surface : wished.has(d.id) ? theme.wish : theme.border))
      .attr('stroke-width', (d) => (visited.has(d.id) ? 1 : wished.has(d.id) ? 1.6 : 0.8))
      .attr('stroke-dasharray', (d) => (!visited.has(d.id) && wished.has(d.id) ? '2 1.5' : null));

    // gradients for each pin color in use
    const colors = new Set(store.data.visited.filter((m) => m.type === 'place').map((m) => m.color || theme.pin));
    defs.selectAll('radialGradient.pg').data([...colors], (c) => c).join((e) => e.append('radialGradient').attr('class', 'pg')).each(function (c) {
      const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      tmp.innerHTML = pinGradient(c);
      const g = tmp.firstElementChild;
      this.setAttribute('id', gradId(c));
      for (const a of ['cx', 'cy', 'r', 'fx', 'fy']) this.setAttribute(a, g.getAttribute(a));
      this.innerHTML = g.innerHTML;
    });
    defs.selectAll('#wish-hatch').data([theme.wish]).join((e) => e.append('pattern').attr('id', 'wish-hatch'))
      .attr('patternUnits', 'userSpaceOnUse').attr('width', 3).attr('height', 3).attr('patternTransform', 'rotate(45)')
      .html((c) => `<line x1="0" y1="0" x2="0" y2="3" stroke="${c}" stroke-width="0.9" stroke-opacity="0.55"/>`);

    // pins (south drawn last, so they overlap naturally)
    const places = store.data.visited.filter((m) => m.type === 'place').sort((a, b) => b.lat - a.lat);
    gPins
      .selectAll('g.pin')
      .data(places, (m) => m.id)
      .join(
        (enter) =>
          enter
            .append('g')
            .attr('class', 'pin')
            .on('click', (e, m) => {
              e.stopPropagation();
              handlers.onMarkClick(m.id, clientPos(e));
            })
            .on('pointerenter', (e, m) => {
              tooltip.html(`<b>${m.name}</b>`).classed('show', true);
              moveTooltip(e);
            })
            .on('pointermove', (e) => moveTooltip(e))
            .on('pointerleave', () => tooltip.classed('show', false)),
        (update) => update,
        (exit) => exit.transition().duration(250).style('opacity', 0).remove(),
      )
      .order()
      .each(function (m) {
        const color = m.color || theme.pin;
        const key = color;
        if (this.dataset.color !== key) {
          this.innerHTML = `<rect x="-9" y="-21" width="16" height="22" fill="transparent"/><g class="pin-inner">${pinMarkup(color)}</g>`;
          this.dataset.color = key;
        }
        if (change.reason === 'add' && change.id === m.id) {
          const inner = this.querySelector('.pin-inner');
          inner.classList.remove('drop');
          void inner.getBoundingClientRect();
          inner.classList.add('drop');
        }
      });

    // wishlist markers (optional)
    const wishPlaces = store.data.settings.showWishlistOnMap ? store.data.wishlist.filter((m) => m.type === 'place') : [];
    gWishPins
      .selectAll('g.wish-pin')
      .data(wishPlaces, (m) => m.id)
      .join((enter) =>
        enter
          .append('g')
          .attr('class', 'wish-pin')
          .on('click', (e, m) => {
            e.stopPropagation();
            handlers.onMarkClick(m.id, clientPos(e));
          })
          .on('pointerenter', (e, m) => {
            tooltip.html(`<b>${m.name}</b><span>wishlist</span>`).classed('show', true);
            moveTooltip(e);
          })
          .on('pointermove', (e) => moveTooltip(e))
          .on('pointerleave', () => tooltip.classed('show', false)),
      )
      .html(`<circle r="9" fill="transparent"/>${wishMarkup(theme.wish)}`);

    renderLabels();
    positionOverlays();
  }

  function renderRegions(change) {
    const whole = wholeCountries();
    const marks = store.data.visited.filter((m) => m.type === 'region' && geo.regionsById.has(m.region) && !whole.has(m.country));
    // clip each region to its country's outline so simplified coastlines never spill into the sea
    const clipIds = [...new Set(marks.map((m) => m.country))].filter((c) => geo.byId.has(c));
    gClips
      .selectAll('clipPath')
      .data(clipIds, (c) => c)
      .join((e) => e.append('clipPath').attr('id', (c) => 'clip-' + c).call((cp) => cp.append('path').attr('d', (c) => path(geo.byId.get(c).geometry))));
    gRegions
      .selectAll('path')
      .data(marks, (m) => m.region)
      .join(
        (enter) =>
          enter
            .append('path')
            .attr('class', 'region')
            .attr('d', (m) => path(geo.regionsById.get(m.region)))
            .style('fill', theme.partial)
            .on('click', (e, m) => {
              e.stopPropagation();
              handlers.onMarkClick(m.id, clientPos(e));
            })
            .on('pointerenter', (e, m) => {
              hoverId = null;
              paintCountries(false);
              tooltip.html(`<b>${m.name}</b><small>${geo.byId.get(m.country)?.name || ''}</small><span>visited</span>`).classed('show', true);
              moveTooltip(e);
            })
            .on('pointermove', (e) => moveTooltip(e))
            .on('pointerleave', () => tooltip.classed('show', false)),
        (update) => update,
        (exit) => exit.transition().duration(400).style('opacity', 0).remove(),
      )
      .attr('clip-path', (m) => (geo.byId.has(m.country) ? `url(#clip-${m.country})` : null))
      .attr('stroke', theme.border)
      .attr('stroke-width', 0.4)
      .attr('vector-effect', 'non-scaling-stroke')
      .each(function (m) {
        const sel = select(this);
        if (change.region === m.region && change.reason === 'add') sel.style('fill', theme.partial).transition().duration(750).style('fill', theme.visited);
        else sel.interrupt().style('fill', theme.visited);
      });
    updateRegionBorders();
  }
  function updateRegionBorders() {
    const show = byRegion() && transform.k >= 1.8;
    regionBorders.style('display', show ? null : 'none').attr('stroke-opacity', Math.min(1, (transform.k - 1.6) / 2.5));
  }

  function renderLabels() {
    if (!theme) return;
    const on = store.data.settings.showCityLabels;
    const k = transform.k;
    const maxRank = on ? Math.min(10, 1.5 + Math.log2(k) * 2) : -1;
    const cities = on ? geo.cities.filter((c) => c.rank <= maxRank || (c.capital && k > 2.5)).slice(0, 220) : [];
    gLabels
      .selectAll('g.city')
      .data(cities, (c) => c.name + c.lat)
      .join((enter) => {
        const g = enter.append('g').attr('class', 'city');
        g.append('circle').attr('r', 1.6);
        g.append('text').attr('x', 4).attr('y', 3).text((c) => c.name);
        return g;
      })
      .attr('fill', theme.text);
  }

  function positionOverlays() {
    if (!theme) return;
    const t = transform;
    const at = (lng, lat) => {
      const p = projection([lng, lat]);
      return `translate(${t.applyX(p[0]).toFixed(1)},${t.applyY(p[1]).toFixed(1)})`;
    };
    gPins.selectAll('g.pin').attr('transform', (m) => at(m.lng, m.lat) + ' scale(1.35)');
    gWishPins.selectAll('g.wish-pin').attr('transform', (m) => at(m.lng, m.lat));
    gDots
      .selectAll('g.dot')
      .attr('transform', (d) => `translate(${t.applyX(d.xy[0])},${t.applyY(d.xy[1])})`)
      .style('display', (d) => (d.area * t.k * t.k > 260 ? 'none' : null));
    if (store.data?.settings.showCityLabels) renderLabels();
    updateRegionBorders();
    gLabels.selectAll('g.city').attr('transform', (c) => at(c.lng, c.lat));
  }

  // ---- theme ----
  function setTheme(t) {
    theme = t;
    sphereFill.attr('fill', t.ocean);
    sphereEdge.attr('fill', 'none').attr('stroke', t.oceanEdge).attr('stroke-width', 1.2).attr('vector-effect', 'non-scaling-stroke');
    graticule.attr('fill', 'none').attr('stroke', t.graticule).attr('stroke-width', 0.6).attr('vector-effect', 'non-scaling-stroke');
    coast.attr('fill', 'none').attr('stroke', t.coast).attr('stroke-width', 0.7).attr('vector-effect', 'non-scaling-stroke');
    borders.attr('fill', 'none').attr('stroke', t.border).attr('stroke-width', 0.55).attr('vector-effect', 'non-scaling-stroke');
    countryPaths.attr('stroke', 'none');
    regionBorders.attr('fill', 'none').attr('stroke', t.border).attr('stroke-width', 0.4).attr('stroke-dasharray', '1.5 1.5').attr('vector-effect', 'non-scaling-stroke').style('pointer-events', 'none');
    regionHover.attr('fill', t.visited).attr('fill-opacity', 0.35).attr('stroke', t.visited).attr('stroke-width', 1).attr('vector-effect', 'non-scaling-stroke').style('pointer-events', 'none');
    texture.style('opacity', t.texture).style('background-image', t.texture ? `url(${noiseDataUrl()})` : null);
    vignette.style('opacity', t.vignette);
    gLabels.attr('style', `font: 10px ${t.font}; paint-order: stroke; stroke: ${t.land}; stroke-width: 3px; stroke-linejoin: round;`);
    render();
  }

  // ---- camera ----
  function boundsFor(code) {
    if (mainBounds.has(code)) return mainBounds.get(code);
    const c = geo.byId.get(code);
    let best = null;
    let bestArea = -1;
    for (const f of c.features) {
      const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
      for (const coords of polys) {
        const poly = { type: 'Polygon', coordinates: coords };
        const a = geoArea(poly);
        if (a > bestArea) [best, bestArea] = [poly, a];
      }
    }
    const b = path.bounds(best);
    mainBounds.set(code, b);
    return b;
  }
  function flyTo(cx, cy, k) {
    k = Math.max(1, Math.min(60, k));
    const t = zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-cx, -cy);
    svg.transition().duration(900).call(zoom.transform, t);
  }
  function flyToCountry(code) {
    const c = geo.byId.get(code);
    if (!c || !width) return;
    const [[x0, y0], [x1, y1]] = boundsFor(code);
    const k = Math.min(14, 0.55 / Math.max((x1 - x0) / width, (y1 - y0) / height, 0.002));
    const center = projection(c.label);
    flyTo(center[0], center[1], Math.max(1.6, k));
  }
  function flyToRegion(id) {
    const f = geo.regionsById.get(id);
    if (!f || !width) return;
    const [[x0, y0], [x1, y1]] = path.bounds(f);
    const k = Math.min(30, 0.5 / Math.max((x1 - x0) / width, (y1 - y0) / height, 0.001));
    flyTo((x0 + x1) / 2, (y0 + y1) / 2, Math.max(2, k));
  }
  function flyToPoint(lng, lat, k = 4) {
    const p = projection([lng, lat]);
    flyTo(p[0], p[1], Math.max(transform.k, k));
  }
  function resetView() {
    svg.transition().duration(700).call(zoom.transform, zoomIdentity);
  }
  const zoomBy = (f) => svg.transition().duration(300).call(zoom.scaleBy, f);

  // ---- export ----
  async function exportPng(scale = 3) {
    const clone = svg.node().cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.querySelectorAll('.dot-hit').forEach((n) => n.remove());
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    Object.entries({ width, height, fill: theme.mat }).forEach(([k, v]) => bg.setAttribute(k, v));
    clone.insertBefore(bg, clone.firstChild.nextSibling);
    const text = new XMLSerializer().serializeToString(clone);
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (theme.texture) {
      const noise = new Image();
      noise.src = noiseDataUrl();
      await noise.decode();
      ctx.globalAlpha = theme.texture;
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = ctx.createPattern(noise, 'repeat');
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  // screen position of a coordinate (handy for automated checks)
  root.node().project = (lng, lat) => {
    const r = svg.node().getBoundingClientRect();
    const [x, y] = transform.apply(projection([lng, lat]));
    return { x: r.left + x, y: r.top + y };
  };

  resize();
  return {
    el: root.node(),
    render,
    setTheme,
    flyToCountry,
    flyToRegion,
    flyToPoint,
    resetView,
    zoomBy,
    exportPng,
    resize,
    hideTooltip: () => tooltip.classed('show', false),
  };
}
