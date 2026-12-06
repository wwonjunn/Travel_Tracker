// Country shapes (Natural Earth 1:50m) and the built-in city list. All local, no network.
import { feature, mesh } from 'topojson-client';
import { geoContains, geoBounds, geoCentroid, geoDistance } from 'd3-geo';

export const geo = {
  features: [], // one GeoJSON feature per Natural Earth shape (a few countries have 2 shapes)
  byId: new Map(), // ISO alpha-2 -> { id, name, continent, sovereign, features[], label:[lng,lat] }
  borders: null, // shared internal borders as one MultiLineString
  coast: null, // outer coastlines
  cities: [],
  regions: [], // admin-1 features: { id: 'JP-13', name, country, type }
  regionsById: new Map(),
  regionsByCountry: new Map(),
  regionBorders: null,
  totalCountries: 0,
};

export async function loadGeo() {
  const [topo, cities, rtopo] = await Promise.all([
    fetch('/geo/countries.json').then((r) => r.json()),
    fetch('/geo/cities.json').then((r) => r.json()),
    fetch('/geo/regions.json').then((r) => r.json()),
  ]);
  const robj = Object.values(rtopo.objects)[0];
  geo.regions = feature(rtopo, robj).features.filter((f) => f.geometry);
  geo.regionBorders = mesh(rtopo, robj, (a, b) => a !== b && a.properties.country === b.properties.country);
  for (const f of geo.regions) {
    const p = f.properties;
    geo.regionsById.set(p.id, f);
    if (!geo.regionsByCountry.has(p.country)) geo.regionsByCountry.set(p.country, []);
    geo.regionsByCountry.get(p.country).push(f);
  }
  const obj = topo.objects.countries;
  geo.features = feature(topo, obj).features;
  geo.borders = mesh(topo, obj, (a, b) => a !== b);
  geo.coast = mesh(topo, obj, (a, b) => a === b);
  for (const f of geo.features) {
    const p = f.properties;
    if (!p.id) continue;
    let c = geo.byId.get(p.id);
    if (!c) {
      c = { id: p.id, name: p.name, continent: p.continent, sovereign: !!p.sovereign, features: [], label: [p.lx, p.ly] };
      geo.byId.set(p.id, c);
    }
    if (p.sovereign) c.sovereign = true;
    c.features.push(f);
  }
  for (const c of geo.byId.values()) {
    c.geometry = c.features.length === 1 ? c.features[0] : { type: 'FeatureCollection', features: c.features };
    c.bounds = geoBounds(c.geometry);
    c.centroid = geoCentroid(c.geometry);
  }
  geo.totalCountries = [...geo.byId.values()].filter((c) => c.sovereign).length;
  geo.cities = cities;
}

export const countryName = (id) => geo.byId.get(id)?.name || id || 'Unknown';

/** Which country contains this point? Works offline. */
export function countryAt(lng, lat) {
  for (const f of geo.features) {
    if (f.properties.id && geoContains(f, [lng, lat])) return f.properties.id;
  }
  return null;
}

/** Which first-level region (state, province...) contains this point? Optionally limited to one country. */
export function regionAt(lng, lat, country) {
  const list = country ? geo.regionsByCountry.get(country) || [] : geo.regions;
  for (const f of list) if (geoContains(f, [lng, lat])) return f.properties;
  if (!country || !list.length) return null;
  // Country and region outlines come from different detail levels, so a click right on a
  // coast can miss every region: take the closest one in that country (within ~150 km).
  let best = null;
  let bestD = Infinity;
  for (const f of list) {
    f.centroid ||= geoCentroid(f);
    const d = geoDistance([lng, lat], f.centroid);
    if (d < bestD) [best, bestD] = [f, d];
  }
  return bestD < 0.15 || list.length === 1 ? best.properties : nearestByEdge(list, lng, lat);
}
function nearestByEdge(list, lng, lat) {
  // fallback for big regions whose centre is far away: any region whose bounding box holds the point
  for (const f of list) {
    f.bounds ||= geoBounds(f);
    const [[x0, y0], [x1, y1]] = f.bounds;
    if (lng >= x0 - 0.3 && lng <= x1 + 0.3 && lat >= y0 - 0.3 && lat <= y1 + 0.3) return f.properties;
  }
  return null;
}
export const regionInfo = (id) => geo.regionsById.get(id)?.properties || null;

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Offline search over countries and ~1,250 major cities. */
export function searchOffline(q, limit = 6) {
  const n = norm(q.trim());
  if (n.length < 2) return [];
  const out = [];
  for (const c of geo.byId.values()) {
    const name = norm(c.name);
    if (name.startsWith(n) || (n.length > 3 && name.includes(n)))
      out.push({ kind: 'country', name: c.name, country: c.id, label: c.continent, lat: c.label[1], lng: c.label[0], score: name.startsWith(n) ? 0 : 1 });
  }
  for (const city of geo.cities) {
    const name = norm(city.name);
    if (name.startsWith(n))
      out.push({ kind: 'place', name: city.name, country: city.country, label: countryName(city.country), lat: city.lat, lng: city.lng, score: 2 });
  }
  return out.sort((a, b) => a.score - b.score).slice(0, limit);
}

export function nearestCity(lng, lat, maxKm = 40) {
  let best = null;
  let bestD = Infinity;
  for (const c of geo.cities) {
    const d = haversine(lat, lng, c.lat, c.lng);
    if (d < bestD) [best, bestD] = [c, d];
  }
  return bestD <= maxKm ? best : null;
}

function haversine(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
