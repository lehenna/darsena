// La demo en local: el mismo servidor de desarrollo de Vite, sobre apps/demo.
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../apps/demo/', import.meta.url));
const { createServer } = await import(new URL('../apps/demo/node_modules/vite/dist/node/index.js', import.meta.url).href);
const server = await createServer({ root, configFile: `${root}vite.config.ts` });
await server.listen();
server.printUrls();
