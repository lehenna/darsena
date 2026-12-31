import { defineConfig } from 'astro/config';

export default defineConfig({
  // En GitHub Pages el sitio cuelga del nombre del repositorio; el workflow lo pasa.
  site: process.env.SITE_URL ?? 'https://lehenna.github.io',
  base: process.env.SITE_BASE ?? '/darsena',
  // El logo es el del panel: no hay una copia que mantener.
  publicDir: '../apps/web/public',
});
