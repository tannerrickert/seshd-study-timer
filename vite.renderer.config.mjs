import { defineConfig } from 'vite';
import path from 'node:path';

// https://vitejs.dev/config
export default defineConfig({
  // Packaging writes the built app into out/; don't reload the dev window when that happens.
  server: { watch: { ignored: ['**/out/**'] } },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        break: path.resolve(import.meta.dirname, 'break.html'),
      },
    },
  },
});
