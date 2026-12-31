import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** La demo es el panel y el servidor de verdad, juntos en el navegador. */
export default defineConfig({
  plugins: [react()],
  // Rutas relativas: funciona en cualquier carpeta del sitio.
  base: './',
  publicDir: local('../web/public'),
  resolve: { alias: { 'node:sqlite': local('./src/shims/sqlite.ts'), 'node:crypto': local('./src/shims/crypto.ts') } },
  build: { target: 'es2023' },
  server: { port: 5174, strictPort: true },
});
