// Country shapes (Natural Earth 1:50m) and the built-in city list. All local, no network.
import { feature, mesh } from 'topojson-client';
import { geoContains, geoBounds, geoCentroid } from 'd3-geo';

export const geo = {
  features: [], // one GeoJSON feature per Natural Earth shape (a few countries have 2 shapes)
  byId: new Map(), // ISO alpha-2 -> { id, name, continent, sovereign, features[], label:[lng,lat] }
  borders: null, // shared internal borders as one MultiLineString
  coast: null, // outer coastlines
  cities: [],
  totalCountries: 0,
};

export async function loadGeo() {
  const [topo, cities] = await Promise.all([
    fetch('/geo/countries.json').then((r) => r.json()),
    fetch('/geo/cities.json').then((r) => r.json()),
  ]);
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
