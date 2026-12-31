import type { AppCard, AppState } from '@deploy/contracts';
import { Chip, type ChipTone } from '@deploy/ui';

export const KIND_LABEL: Record<string, string> = { postgres: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB', mongodb: 'MongoDB', redis: 'Redis', blobgate: 'Blobgate' };

const STATE: Record<AppState, [ChipTone, string]> = {
  ok: ['ok', 'En marcha'], degraded: ['warn', 'Faltan réplicas'], down: ['bad', 'Caído'], progress: ['busy', 'Desplegando'],
  failed: ['bad', 'Falló el despliegue'], stopped: ['off', 'Detenido'], none: ['off', 'Sin desplegar'],
};
const BACKUP: Record<NonNullable<AppCard['backup']>, [ChipTone, string]> = {
  ok: ['ok', 'Backup al día'], failed: ['bad', 'Backup falló'], waiting: ['info', 'Backup programado'], missing: ['warn', 'Sin backup'],
};

export function StatusChips({ card }: { card: AppCard }) {
  const [tone, label] = STATE[card.status];
  return (
    <>
      <Chip tone={tone}>{label}{card.desired > 0 && card.status !== 'progress' ? ` ${card.running}/${card.desired}` : ''}</Chip>
      {card.pending && <Chip tone="warn">Cambios sin aplicar</Chip>}
      {card.backup && card.status !== 'none' && <Chip tone={BACKUP[card.backup][0]}>{BACKUP[card.backup][1]}</Chip>}
    </>
  );
}
