import { defineConfig } from 'vite';
import { travelDataApi } from './server/data-api.js';

// Where your travel data lives. Point TRAVELMAP_DATA at another path (e.g. a synced
// folder) to keep it somewhere else:  TRAVELMAP_DATA=~/Documents/travel.json npm run dev
const file = (process.env.TRAVELMAP_DATA || 'data.json').replace(/^~(?=\/)/, process.env.HOME);

export default defineConfig({
  plugins: [travelDataApi({ file })],
  server: {
    port: 5173,
    open: true,
    host: '127.0.0.1', // local only: nothing on your network can reach it
    watch: { ignored: ['**/backups/**', '**/*.backup.json', '**/*.tmp'] },
  },
  // Pre-bundle every library up front. Otherwise Vite can discover one mid-session (the globe is
  // loaded lazily), re-bundle, and leave an already-open page unable to load its scripts.
  optimizeDeps: {
    include: ['d3-geo', 'd3-geo-projection', 'd3-selection', 'd3-transition', 'd3-zoom', 'topojson-client', 'globe.gl', 'three'],
  },
  build: { chunkSizeWarningLimit: 2000 },
});
