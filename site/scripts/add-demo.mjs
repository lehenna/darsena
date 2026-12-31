// Compila la demo del panel y la publica dentro de la web, en /demo/.
import { execSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (to) => fileURLToPath(new URL(to, import.meta.url));

execSync('pnpm --filter @deploy/demo build', { cwd: path('../../'), stdio: 'inherit' });
rmSync(path('../dist/demo'), { recursive: true, force: true });
cpSync(path('../../apps/demo/dist'), path('../dist/demo'), { recursive: true });
