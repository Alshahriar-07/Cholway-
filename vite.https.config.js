import { defineConfig, mergeConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import base from './vite.config.js';

/**
 * Local HTTPS for testing on a real phone.
 * Start it with `npm run dev:https`, then open https://<lan-ip>:5173 on the
 * device and accept the self-signed certificate warning once.
 * Geolocation needs a secure origin, except on localhost.
 */
export default defineConfig(
  mergeConfig(
    base,
    defineConfig({
      plugins: [basicSsl()],
      server: { https: true }
    })
  )
);
