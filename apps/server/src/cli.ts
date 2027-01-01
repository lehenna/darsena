import { restorePanel } from './backup.ts';
import { compose } from './compose.ts';
import { loadConfig } from './config.ts';

const [command, flag, directory] = process.argv.slice(2);
if (command === 'restore-backup') {
  const passphrase = process.env.PANEL_BACKUP_PASSPHRASE;
  if (!flag || !directory || !passphrase) {
    console.error('Usage: PANEL_BACKUP_PASSPHRASE=... node src/cli.ts restore-backup <backup.enc> <empty-folder>');
    process.exit(1);
  }
  restorePanel(flag, directory, passphrase);
  console.log(`Restored dashboard.db and master.key in ${directory}.`);
  process.exit(0);
}
if (command !== 'reset-setup' || flag !== '--yes') {
  console.error('Usage: node src/cli.ts reset-setup --yes   (deletes the GitHub App, the members and the sessions)');
  process.exit(1);
}
compose(loadConfig(process.env)).store.reset();
console.log('Setup deleted. Restart the server to get a setup token.');
