# Been There: a personal travel map

A push-pin wall map of the places you've been, running entirely on your own Mac.
Click a country to colour it in, drop pins on cities, and keep dates and notes for each.
There's a 3D globe view, four themes, and a separate wishlist.

- **Local only:** no accounts, cloud, API keys or paid services. The app only listens on `127.0.0.1`.
- **Your data is one readable file** (`data.json`). It's saved automatically, backed up before every write, and you can edit it by hand while the app is open.

## Setup

You need [Node.js](https://nodejs.org) 20 or newer (`brew install node` works).

```bash
git clone https://github.com/wwonjunn/travel_tracker.git
cd travel_tracker
npm install        # first time only
npm run dev        # prepares the app (a few seconds) and opens http://127.0.0.1:5173
```

### Open it like a normal app (no Terminal), Mac

Run this once in the project folder:

```bash
npm run install-app
```

It keeps Been There running quietly in the background (it starts by itself when you log in) and adds a **Been There** app to `~/Applications`. From then on, open it from Launchpad, Spotlight or the Dock, or bookmark <http://127.0.0.1:5173>. After a `git pull`, the next time you open the page it picks up the new version by itself.
To remove it: `npm run uninstall-app` (your data stays).

Why not just double-click `index.html`? A web page opened straight from a file isn't allowed to write files, so it couldn't save your changes to `data.json`. The small background server is what does the saving.

### Running it by hand

Press `Ctrl+C` in the terminal to stop it. Start it again any time with `npm run dev` (or `npm start`, the same thing).
After a `git pull`, run `npm install` once in case libraries changed.

## Using it

| To… | Do this |
| --- | --- |
| Mark where you've been | Click the map. By default a click fills just the **state, province or prefecture** under the cursor (Istanbul, Tokyo, California…), and the rest of the country gets a light tint so you can see it's partly visited. An *Undo* button shows for a few seconds. Tiny countries (Singapore, Malta, Monaco…) have a small dot you can click. |
| Mark a whole country | Right-click it and choose **Mark all of …**, use the link on a region's card, or search for the country and choose **Been there**. To make every click fill whole countries, switch **⋯ → Clicking the map marks → Whole countries**. |
| Pin a city | Search for it in the top bar (press `/`) and choose **📍 Pin**, or right-click any spot on the map (long-press on a touchscreen). Pinning a place also marks its region (or the whole country in *Whole countries* mode). |
| Add dates and notes | Click a country or pin, then **Edit** or **+ Add visit**. Dates can be `2027`, `2027-02` or `2027-02-10`. A visit can be a single date or a range, and a place can have any number of visits. |
| Colour-code pins | In a pin's edit form, pick a pin colour (by trip, by year, whatever you like). |
| Find a place again | The **Visited** list on the left has a filter and sorting. Click an entry to fly to it. |
| Plan | The **Wishlist** tab holds places you want to go, with priority, target date and notes. Drag to reorder. **✓ Mark as visited** moves an item over and asks for your dates. *Show on map* displays wishlist places in a subtle dashed style. |
| Switch views | **Map / Globe** in the top bar. Both show the same data. |
| Change the look | The four round swatches in the top bar: Vintage, Slate, Navy & Wood, Minimal. |
| Print it or use it as a wallpaper | **⋯ → Export map as PNG** saves the current 2D view at 3× resolution. |

Stats (countries out of 197, regions, % of the world, count by continent, pins) are at the bottom of the sidebar. Click them to see the continent breakdown.

Search uses OpenStreetMap's free [Photon](https://photon.komoot.io) service (with Nominatim as a fallback). Results are cached in your data file. With no internet, search still finds every country and about 1,250 major cities from the built-in list, and the map itself always works offline.

## The data file

Everything lives in `data.json` in the project folder. It's created the first time you run the app.

```jsonc
{
  "settings": { "theme": "vintage", "view": "2d", "markBy": "region", "showWishlistOnMap": false, "showCityLabels": false },
  "visited": [
    { "id": "…", "type": "region", "region": "TR-34", "country": "TR", "name": "Istanbul",
      "visits": [{ "start": "2026-05" }] },
    { "id": "…", "type": "country", "country": "IS",
      "visits": [{ "start": "2027-02-10", "end": "2027-02-15" }],
      "notes": "Ring road trip" },
    { "id": "…", "type": "place", "name": "Reykjavík", "country": "IS",
      "lat": 64.1466, "lng": -21.9426,
      "color": "#2f5b9a",                       // optional pin colour
      "visits": [{ "start": "2027-02-10" }],    // optional, any number
      "notes": "Northern lights night 2" }      // optional
  ],
  "wishlist": [
    { "id": "…", "type": "country", "name": "Singapore", "country": "SG",
      "priority": 1, "target": "2027-03", "notes": "" }
  ],
  "geocodeCache": { }                           // saved search results, safe to delete
}
```

- `country` is the two-letter ISO code (`JP`, `FR`, `US`; Kosovo is `XK`).
- `type` is `"country"`, `"region"` or `"place"`. Places need `name`, `lat` and `lng`. Regions need `region`, the ISO 3166-2 code (`US-CA`, `JP-13`, `TR-34`); `country` and `name` are filled in for you.
- A country is filled completely if it has a `"type": "country"` entry. If it only has regions or pins, it's tinted as partly visited. Either way it counts towards your countries.
- Wishlist `priority` is `1` (high), `2` (medium) or `3` (someday). `target` uses the same date format as visits.

**Editing by hand:** open `data.json` in any text editor, change it and save. The open page updates by itself within a second.
You can leave out `id`s and use shortcuts like `"visits": ["2025-04"]` or a lower-case country code: the app fills in and tidies those up for you.
If you save a typo that breaks the JSON, the app shows a banner with the line number and **pauses editing**, so it never overwrites your file. Fix the typo and it carries on.

## Backups

- **Before every save**, the previous version is copied to `data.backup.json`.
- **Once a day**, a dated copy goes into `backups/` (for example `backups/data-2027-02-15.json`). The last 30 are kept.
- Saves are atomic (written to a temp file, then swapped in), so a crash can't leave a half-written file.

To restore, stop the app and copy a backup over `data.json`.

For off-machine backups, either:
- keep the data file in a synced folder: `TRAVELMAP_DATA=~/Library/Mobile\ Documents/com~apple~CloudDocs/travel.json npm run dev` (iCloud Drive; the backups go next to it), or
- commit it to git: remove the `data.json`, `data.backup.json` and `backups/` lines from `.gitignore`. They're ignored by default to keep your travel history out of the repository.

## How it's built

- `npm run dev` builds the app with [Vite](https://vitejs.dev) and serves the finished files from a tiny Node server (`server/start.js`), so every open loads the same way with nothing bundled on the fly. `server/data-api.js` reads and writes the data file, makes the backups, watches the file for hand edits (pushing them to the page), and forwards place searches.
- Working on the app's code? `npm run dev:vite` runs Vite's dev server with instant reloads instead.
- [d3-geo](https://github.com/d3/d3-geo) and [d3-geo-projection](https://github.com/d3/d3-geo-projection) draw the 2D map in the Winkel Tripel projection. [globe.gl](https://globe.gl) and three.js draw the globe, which loads only when you first open it.
- Country shapes, first-level regions and cities come from [Natural Earth](https://www.naturalearthdata.com) (public domain), pre-processed into `public/geo/`. `npm run build-geo` regenerates them.
- Plain JavaScript, no UI framework.

```
server/start.js      builds (only when the code changed) and serves the app
scripts/install-mac.sh  background service + "Been There" app (npm run install-app)
server/data-api.js   data file API, backups, file watching, geocoding proxy
src/main.js          wiring: views, top bar, actions
src/store.js         data model, validation and auto-save
src/map2d.js         Winkel Tripel map, zoom, pins, small-country dots, PNG export
src/globe3d.js       3D globe
src/themes.js        the four themes
src/pin.js           the push-pin graphic
src/ui/              card (popup + editor), sidebar (lists + stats), search, dialogs
public/geo/          countries.json, regions.json (TopoJSON), cities.json
```

Inspired by [obsidian-visited-countries](https://github.com/IvanPeshykov/obsidian-visited-countries) (simple visited-list data model, 197-country total), rebuilt as a standalone app.
