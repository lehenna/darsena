import { restorePanel } from './backup.ts';
import { compose } from './compose.ts';
import { loadConfig } from './config.ts';

const [command, flag, directory] = process.argv.slice(2);
if (command === 'restore-backup') {
  const passphrase = process.env.PANEL_BACKUP_PASSPHRASE;
  if (!flag || !directory || !passphrase) {
    console.error('Uso: PANEL_BACKUP_PASSPHRASE=... node src/cli.ts restore-backup <copia.enc> <carpeta-vacía>');
    process.exit(1);
  }
  restorePanel(flag, directory, passphrase);
  console.log(`Recuperados dashboard.db y master.key en ${directory}.`);
  process.exit(0);
}
if (command !== 'reset-setup' || flag !== '--yes') {
  console.error('Uso: node src/cli.ts reset-setup --yes   (borra la GitHub App, los miembros y las sesiones)');
  process.exit(1);
}
compose(loadConfig(process.env)).store.reset();
console.log('Configuración borrada. Reinicia el servidor para obtener un token de arranque.');
