import { defineConfig } from 'astro/config';

export default defineConfig({
  // The workflow passes both in from the GitHub Pages settings, where the domain is set.
  site: process.env.SITE_URL ?? 'https://darsena.lehenna.com',
  base: process.env.SITE_BASE ?? '/',
  // The logo is the panel's: there is no copy to maintain.
  publicDir: '../apps/web/public',
});
