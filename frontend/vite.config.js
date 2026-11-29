import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { apiTarget, devGateway } from './devGateway.js';

// In development, /api calls are forwarded to the ASP.NET API.
// `npm run build`         -> the school application only (what every school server gets)
// `npm run build:console` -> also the vendor's AMC console (amc-console.html), only for the vendor's console server
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), devGateway()],
  server: {
    port: 5173,
    // through the gateway when it is built (devGateway.js); set API_URL to point at an API on another port, e.g. API_URL=http://localhost:5051
    proxy: { '/api': apiTarget },
  },
  build: {
    // the built app goes where ASP.NET serves it in production
    outDir: '../backend/SchoolErp.Api/wwwroot',
    emptyOutDir: true,
    rollupOptions: {
      input: mode === 'console'
        ? { main: resolve(__dirname, 'index.html'), console: resolve(__dirname, 'amc-console.html') }
        : { main: resolve(__dirname, 'index.html') },
    },
  },
}));
