import type { Member } from '@deploy/contracts';
import { PageHeader, t } from '@deploy/ui';
import { GitHubAppPanel } from './GitHubAppPanel.tsx';
import { PanelBackup } from './PanelBackup.tsx';
import { PLACES } from './glossary.ts';
import { Registries } from './Registries.tsx';

export function Settings({ me }: { me: Member }) {
  return (
    <>
      <PageHeader title={t(PLACES.settings.name)} term={t(PLACES.settings.term)} />
      <Registries me={me} />
      {me.role === 'super_admin' && <GitHubAppPanel />}
      {me.role === 'super_admin' && <PanelBackup />}
    </>
  );
}
