/* Arranca el panel de siempre sobre una Dársena completa que vive en esta página. */
import { sqliteStore } from '@deploy/adapter-db';
import { signIn } from '@deploy/core';
import initSqlJs from 'sql.js';
import wasm from 'sql.js/dist/sql-wasm.wasm?url';
import { createApp } from '../../server/src/app.ts';
import { demoDeps, OWNER, plainBox } from './adapters.ts';
import { installNetwork, ORIGIN } from './network.ts';
import { notice } from './notice.ts';
import './notice.css';
import { seed } from './seed.ts';
import { useSqlJs } from './shims/sqlite.ts';

useSqlJs(await initSqlJs({ locateFile: () => wasm }));
const deps = demoDeps(sqliteStore(':memory:', plainBox));
const server = createApp(deps, { publicUrl: ORIGIN });

let session = '';
await seed(server, deps, (claim) => (session = signIn(deps, OWNER, claim).session));
installNetwork(server, session);
await import('../../web/src/main.tsx');
notice('Demo: todo es simulado y se reinicia al recargar.');
