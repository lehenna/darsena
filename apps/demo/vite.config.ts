import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The demo is the real panel and server, together in the browser. */
export default defineConfig({
  plugins: [react()],
  // Relative paths: it works from any folder of the site.
  base: './',
  publicDir: local('../web/public'),
  resolve: { alias: { 'node:sqlite': local('./src/shims/sqlite.ts'), 'node:crypto': local('./src/shims/crypto.ts') } },
  build: { target: 'es2023' },
  server: { port: 5174, strictPort: true },
});
