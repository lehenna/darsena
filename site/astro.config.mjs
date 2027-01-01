import { defineConfig } from 'astro/config';

export default defineConfig({
  // On GitHub Pages the site hangs from the repository name; the workflow passes it in.
  site: process.env.SITE_URL ?? 'https://lehenna.github.io',
  base: process.env.SITE_BASE ?? '/darsena',
  // The logo is the panel's: there is no copy to maintain.
  publicDir: '../apps/web/public',
});
