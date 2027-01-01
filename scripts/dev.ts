// Starts the fake GitHub, the API and the web to try things locally, without real credentials.
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

process.chdir(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
mkdirSync('.data', { recursive: true });
if (!existsSync('.data/master.key')) writeFileSync('.data/master.key', randomBytes(32), { mode: 0o600 });
if (!existsSync('.data/fake-app.pem')) {
  writeFileSync('.data/fake-app.pem', generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }));
}

const env = {
  ...process.env,
  PUBLIC_URL: 'http://localhost:5173',
  BIND_ADDR: '127.0.0.1',
  PORT: '38472', // the launcher may bring its own PORT
  MASTER_KEY_FILE: '.data/master.key',
  DATABASE_PATH: '.data/dev.db',
  DOCKER_CLI: 'scripts/fake-docker-cli.ts',
  GITHUB_WEB_URL: 'http://127.0.0.1:38999',
  GITHUB_API_URL: 'http://127.0.0.1:38999',
  DOCKER_PORT: '38998',
  REGISTRY_URL: 'http://127.0.0.1:38998',
};
const children = [
  spawn(process.execPath, ['scripts/fake-github.ts'], { env, stdio: 'inherit' }),
  spawn(process.execPath, ['scripts/fake-infra.ts'], { env, stdio: 'inherit' }),
  spawn(process.execPath, ['--watch', 'apps/server/src/main.ts'], { env, stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { cwd: 'apps/web', env, stdio: 'inherit' }),
];
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => children.forEach((child) => child.kill()));
