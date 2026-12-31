import { createServer } from 'node:https';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { collectImages, issueBootstrapToken, panelTick, publishCertificates, reconcilePlacement, sweepNodes, tick } from '@deploy/core';
import { createApp } from './app.ts';
import { compose } from './compose.ts';
import { loadConfig } from './config.ts';

const config = loadConfig(process.env);
const deps = compose(config);
const app = createApp(deps, config);

if (config.webRoot) {
  app.use('*', serveStatic({ root: config.webRoot }));
  app.get('*', serveStatic({ root: config.webRoot, path: 'index.html' }));
}

const token = issueBootstrapToken(deps);
if (token) console.log(`Token de arranque (pégalo en ${config.publicUrl}): ${token}`);

deps.store.failInterrupted(deps.now().toISOString());
publishCertificates(deps);
// Crons, backups y vencimiento de copias.
let ticking = false;
setInterval(() => {
  if (ticking) return;
  ticking = true;
  tick(deps)
    .then(() => panelTick(deps))
    .then(() => reconcilePlacement(deps))
    .catch((error: Error) => console.error(`Tareas: ${error.message}`))
    .finally(() => (ticking = false));
}, 30_000).unref();

// Imágenes sin uso desde hace una hora: se revisa cada cinco minutos.
const unusedSince = new Map<string, number>();
setInterval(() => {
  collectImages(deps, unusedSince)
    .then((removed) => removed.length && console.log(`Imágenes borradas: ${removed.join(', ')}`))
    .catch((error: Error) => console.error(`Limpieza de imágenes: ${error.message}`));
}, 5 * 60_000).unref();

setInterval(() => {
  sweepNodes(deps).catch((error: Error) => console.error(`Limpieza en otros servidores: ${error.message}`));
}, 60 * 60_000).unref();

serve(
  { fetch: app.fetch, hostname: config.bind, port: config.port, ...(config.tls && { createServer, serverOptions: config.tls }) },
  () => console.log(`Panel en ${config.publicUrl} (escuchando en ${config.bind}:${config.port})`),
);
