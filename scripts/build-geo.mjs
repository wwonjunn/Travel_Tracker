// Regenerates public/geo/countries.json and public/geo/cities.json from Natural Earth.
// You only need this if you want to refresh the map data; the output is committed.
//
//   node scripts/build-geo.mjs
//
// Requires network access and `npx mapshaper` (downloaded on demand).
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const tmp = join(tmpdir(), 'travelmap-geo');
mkdirSync(tmp, { recursive: true });
mkdirSync('public/geo', { recursive: true });

async function get(name) {
  const res = await fetch(`${NE}/${name}`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json();
}

// Disputed / breakaway areas folded into the country most maps show them as part of.
const ID_OVERRIDES = { Somaliland: 'SO', 'N. Cyprus': 'CY', 'Siachen Glacier': '' };
const NAME_OVERRIDES = {
  US: 'United States', SO: 'Somalia', CY: 'Cyprus', VA: 'Vatican City', CZ: 'Czechia',
  CD: 'DR Congo', CG: 'Republic of the Congo', BA: 'Bosnia and Herzegovina',
  SZ: 'Eswatini', FM: 'Micronesia', KR: 'South Korea', KP: 'North Korea',
  CI: "Côte d'Ivoire", TL: 'Timor-Leste', MK: 'North Macedonia', PS: 'Palestine',
  GS: 'South Georgia', TF: 'French Southern Lands', HM: 'Heard & McDonald Is.',
};
const CONTINENT_OVERRIDES = { GS: 'Antarctica', TF: 'Antarctica', HM: 'Antarctica', IO: 'Asia', MV: 'Asia', SH: 'Africa', SC: 'Africa', MU: 'Africa' };

// The 197 "countries" used for the world-percentage stat (UN members + Vatican, Palestine, Kosovo, Taiwan).
const NOT_SOVEREIGN = new Set(['GG', 'JE', 'IM']);
const EXTRA_SOVEREIGN = new Set(['NO', 'VC', 'PS', 'XK', 'TW']);

const countries = await get('ne_50m_admin_0_countries.geojson');
for (const f of countries.features) {
  const p = f.properties;
  let id = p.NAME in ID_OVERRIDES ? ID_OVERRIDES[p.NAME] : p.ISO_A2_EH;
  if (id === '-99') id = '';
  const sovereign = id && !NOT_SOVEREIGN.has(id) && (p.FCLASS_ISO === 'Admin-0 country' || EXTRA_SOVEREIGN.has(id));
  f.properties = {
    id,
    name: NAME_OVERRIDES[id] || p.NAME_EN || p.NAME,
    continent: CONTINENT_OVERRIDES[id] || p.CONTINENT,
    sovereign: sovereign ? 1 : 0,
    lx: +p.LABEL_X.toFixed(3),
    ly: +p.LABEL_Y.toFixed(3),
  };
}
const src = join(tmp, 'countries.geojson');
writeFileSync(src, JSON.stringify(countries));
execSync(`npx --yes mapshaper ${src} -o format=topojson quantization=1e5 public/geo/countries.json`, { stdio: 'inherit' });

const places = await get('ne_50m_populated_places_simple.geojson');
const cities = places.features
  .map(({ properties: p }) => ({
    name: p.name,
    country: p.iso_a2,
    lat: +p.latitude.toFixed(4),
    lng: +p.longitude.toFixed(4),
    pop: p.pop_max,
    rank: p.scalerank,
    capital: p.adm0cap ? 1 : 0,
  }))
  .sort((a, b) => b.pop - a.pop);
writeFileSync('public/geo/cities.json', JSON.stringify(cities));

// First-level regions (states, provinces, prefectures...) for "mark by region".
const regions = await get('ne_10m_admin_1_states_provinces.geojson');
for (const f of regions.features) {
  const q = f.properties;
  const iso = q.iso_3166_2 && !q.iso_3166_2.endsWith('~') ? q.iso_3166_2 : q.adm1_code;
  f.properties = { id: iso, name: q.name_en || q.name, country: q.iso_a2, type: q.type_en };
}
const rsrc = join(tmp, 'regions.geojson');
writeFileSync(rsrc, JSON.stringify(regions));
execSync(
  `npx --yes mapshaper ${rsrc} -dissolve id copy-fields=name,country,type -simplify 6% keep-shapes -o format=topojson quantization=1e5 public/geo/regions.json`,
  { stdio: 'inherit' },
);

const topo = JSON.parse(readFileSync('public/geo/countries.json', 'utf8'));
const geoms = Object.values(topo.objects)[0].geometries;
console.log(`countries: ${geoms.length} features, ${geoms.filter((g) => g.properties.sovereign).length} sovereign; cities: ${cities.length}`);
