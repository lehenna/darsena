import type { AppDetail, ComponentDetail } from '@deploy/contracts';
import { Muted, Panel, t } from '@deploy/ui';
import { VarsTab } from './VarsTab.tsx';

/** What one component receives and, when there are several, what all of them share. */
export function VarsSection({ app, component, environment, canEdit }: { app: AppDetail; component: ComponentDetail; environment: string; canEdit: boolean }) {
  const several = app.components.length > 1;
  const defaults = Object.entries(component.defaults ?? {});
  return (
    <>
      <Panel title={several ? t('Only {name}', { name: component.name }) : undefined}>
        <VarsTab key={`${component.id}:${environment}`} path={`/components/${component.id}/${environment}/env`}
          builds={component.source === 'build'} empty={t('No variables in this environment')} canEdit={canEdit} />
        {defaults.length > 0 && <Muted>{t('Written in the repository: {list}. A variable here with the same name wins.', { list: defaults.map(([k, v]) => `${k}=${v}`).join(', ') })}</Muted>}
      </Panel>
      {several && (
        <Panel title={t('Shared by every component')}>
          <VarsTab key={`${app.id}:${environment}`} path={`/apps/${app.id}/${environment}/env`}
            builds={app.components.some((c) => c.source === 'build')} empty={t('Nothing is shared in this environment')} canEdit={canEdit} />
        </Panel>
      )}
    </>
  );
}
