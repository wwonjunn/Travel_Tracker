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
  build: { chunkSizeWarningLimit: 2000 },
});
