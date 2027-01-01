// Only packages/ui may import the UI library.
import { globSync, readFileSync } from 'node:fs';

const offenders = globSync(['apps/*/src/**/*.{ts,tsx,css}', 'packages/*/src/**/*.{ts,tsx,css}'])
  .filter((file) => !file.replaceAll('\\', '/').startsWith('packages/ui/'))
  .filter((file) => /@sillarui\//.test(readFileSync(file, 'utf8')));

if (offenders.length) {
  console.error(`These import the UI library outside packages/ui:\n${offenders.join('\n')}`);
  process.exit(1);
}
