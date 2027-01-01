import { createServer } from 'node:https';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { collectImages, issueBootstrapToken, panelTick, publishCertificates, reconcilePlacement, renewCertificates, sweepNodes, tick } from '@deploy/core';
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
if (token) console.log(`Setup token (paste it at ${config.publicUrl}): ${token}`);

deps.store.failInterrupted(deps.now().toISOString());
publishCertificates(deps);
// Scheduled jobs, backups and expiry of copies.
let ticking = false;
setInterval(() => {
  // Apart from the jobs: an issuance waits for DNS and has its own guard.
  renewCertificates(deps).catch((error: Error) => console.error(`Certificates: ${error.message}`));
  if (ticking) return;
  ticking = true;
  tick(deps)
    .then(() => panelTick(deps))
    .then(() => reconcilePlacement(deps))
    .catch((error: Error) => console.error(`Jobs: ${error.message}`))
    .finally(() => (ticking = false));
}, 30_000).unref();

// Images unused for an hour: checked every five minutes.
const unusedSince = new Map<string, number>();
setInterval(() => {
  collectImages(deps, unusedSince)
    .then((removed) => removed.length && console.log(`Images deleted: ${removed.join(', ')}`))
    .catch((error: Error) => console.error(`Image cleanup: ${error.message}`));
}, 5 * 60_000).unref();

setInterval(() => {
  sweepNodes(deps).catch((error: Error) => console.error(`Cleanup on other servers: ${error.message}`));
}, 60 * 60_000).unref();

serve(
  { fetch: app.fetch, hostname: config.bind, port: config.port, ...(config.tls && { createServer, serverOptions: config.tls }) },
  () => console.log(`Panel at ${config.publicUrl} (listening on ${config.bind}:${config.port})`),
);
