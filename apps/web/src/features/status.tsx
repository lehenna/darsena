import type { AppCard, AppState } from '@deploy/contracts';
import { Chip, msg, t, type ChipTone } from '@deploy/ui';

export const KIND_LABEL: Record<string, string> = { postgres: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB', mongodb: 'MongoDB', redis: 'Redis', blobgate: 'Blobgate' };

const STATE: Record<AppState, [ChipTone, string]> = {
  ok: ['ok', msg('Running')], degraded: ['warn', msg('Replicas missing')], down: ['bad', msg('Down')], progress: ['busy', msg('Deploying')],
  failed: ['bad', msg('Deployment failed')], stopped: ['off', msg('Stopped')], none: ['off', msg('Not deployed')],
};
const BACKUP: Record<NonNullable<AppCard['backup']>, [ChipTone, string]> = {
  ok: ['ok', msg('Backup up to date')], failed: ['bad', msg('Backup failed')], waiting: ['info', msg('Backup scheduled')], missing: ['warn', msg('No backup')],
};

export function StatusChips({ card }: { card: AppCard }) {
  const [tone, label] = STATE[card.status];
  return (
    <>
      <Chip tone={tone}>{t(label)}{card.desired > 0 && card.status !== 'progress' ? ` ${card.running}/${card.desired}` : ''}</Chip>
      {card.pending && <Chip tone="warn">{t('Unapplied changes')}</Chip>}
      {card.backup && card.status !== 'none' && <Chip tone={BACKUP[card.backup][0]}>{t(BACKUP[card.backup][1])}</Chip>}
    </>
  );
}
