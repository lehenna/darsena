/* Starts the usual panel on top of a complete Dársena that lives in this page. */
import { sqliteStore } from '@deploy/adapter-db';
import { signIn } from '@deploy/core';
import { t } from '@deploy/ui';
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
notice(() => t('Demo: everything is simulated and resets when you reload.'));
