// Solo packages/ui puede importar la librería visual.
import { globSync, readFileSync } from 'node:fs';

const offenders = globSync(['apps/*/src/**/*.{ts,tsx,css}', 'packages/*/src/**/*.{ts,tsx,css}'])
  .filter((file) => !file.replaceAll('\\', '/').startsWith('packages/ui/'))
  .filter((file) => /@sillarui\//.test(readFileSync(file, 'utf8')));

if (offenders.length) {
  console.error(`Importan la librería visual fuera de packages/ui:\n${offenders.join('\n')}`);
  process.exit(1);
}
