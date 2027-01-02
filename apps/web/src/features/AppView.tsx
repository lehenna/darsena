import type { AppDetail, EnvironmentDef, Member, ProjectCard } from '@deploy/contracts';
import { Chips, Loading, Notice, PageHeader, SelectField, t, Tabs } from '@deploy/ui';
import { useState } from 'react';
import { CiPanel } from './CiPanel.tsx';
import { ConfigTab } from './ConfigTab.tsx';
import { DeployTab } from './DeployTab.tsx';
import { RegistrySelect } from './Registries.tsx';
import { JobsTab } from './JobsTab.tsx';
import { LogsTab } from './LogsTab.tsx';
import { ConnectionsTab } from './ConnectionsTab.tsx';
import { Topic } from './help.tsx';
import { KIND_LABEL, StatusChips } from './status.tsx';
import { useLoad } from './useLoad.ts';
import { ImportData } from './ImportData.tsx';
import { VarsSection } from './VarsSection.tsx';

type Section = 'deploy' | 'links' | 'vars' | 'config' | 'jobs' | 'logs';

export function AppView({ id, me, onBack }: { id: string; me: Member; onBack: (projectId?: string) => void }) {
  const { data, error, act } = useLoad<AppDetail>(`/apps/${id}`);
  const environments = useLoad<EnvironmentDef[]>('/environments');
  const [chosen, setChosen] = useState<string>();
  const [section, setSection] = useState<Section>('deploy');
  const [componentId, setComponentId] = useState<string>();

  if (!data || !environments.data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;

  const admin = me.role === 'admin' || me.role === 'super_admin';
  const operate = me.role !== 'viewer';
  const environment = environments.data.find((e) => e.slug === chosen) ?? environments.data[0]!;
  const component = data.components.find((c) => c.id === componentId) ?? data.components[0]!;
  const phrase = `${data.project.slug}/${data.slug}`;
  const sections: { value: Section; label: string }[] = [
    { value: 'deploy', label: t('Deployment') },
    { value: 'links', label: t('Connections') },
    ...(operate ? [{ value: 'vars' as const, label: t('Variables') }] : []),
    { value: 'config', label: t('Configuration') },
    ...(operate ? [{ value: 'jobs' as const, label: t('Jobs and backups') }, { value: 'logs' as const, label: t('Logs') }] : []),
  ];
  const scope = `${component.id}:${environment.slug}`;
  const service = data.repo.startsWith('service:');

  return (
    <>
      <PageHeader title={data.slug} subtitle={service ? t(KIND_LABEL[data.repo.slice(8)]!) : data.repo} back={{ label: data.project.name, onClick: () => onBack(data.project.id) }} />
      <Tabs label={t('Environment')} value={environment.slug} onChange={setChosen} tabs={environments.data.map((e) => ({ value: e.slug, label: e.name }))} />
      <AppStatus key={`status:${environment.slug}`} appId={data.id} environment={environment.slug} />
      <Tabs label={t('Section')} value={section} onChange={setSection} tabs={sections} />
      {error && <Notice tone="danger">{error}</Notice>}
      {section !== 'deploy' && section !== 'links' && data.components.length > 1 && (
        <SelectField name="component" label={t('Component')} defaultValue={component.id} onChange={setComponentId}
          options={data.components.map((c) => ({ value: c.id, label: c.name }))} />
      )}
      {section === 'deploy' && admin && <RegistrySelect path={`/apps/${data.id}/registry`} />}
      {section === 'deploy' && (
        <DeployTab key={environment.slug} app={data} environment={environment} phrase={phrase}
          canDeploy={admin || (operate && environment.deployRole === 'deployer')} canReadLog={operate} />
      )}
      {section === 'links' && <ConnectionsTab key={environment.slug} appId={data.id} components={data.components} environment={environment.slug} kind={service ? data.repo.slice('service:'.length) : undefined} canEdit={admin} />}
      {section === 'deploy' && <Topic id="deploy" />}
      {section === 'vars' && operate && <Topic id="vars" />}
      {section === 'jobs' && operate && <Topic id="jobs" />}
      {section === 'vars' && operate && <VarsSection app={data} component={component} environment={environment.slug} canEdit={admin} />}
      {section === 'config' && (
        <ConfigTab key={scope} app={data} component={component} environment={environment.slug} canEdit={admin} phrase={phrase} act={act}
          onDeleted={() => onBack(data.project.id)} />
      )}
      {section === 'config' && !service && <CiPanel app={data} canEdit={admin} act={act} />}
      {section === 'jobs' && operate && (
        <JobsTab key={scope} component={component} environment={environment} canEdit={admin} phrase={phrase}
          canRun={admin || environment.deployRole === 'deployer'} />
      )}
      {section === 'jobs' && admin && service && <ImportData key={`import:${scope}`} appId={data.id} kind={data.repo.slice('service:'.length)} environment={environment.slug} phrase={phrase} />}
      {section === 'logs' && operate && <LogsTab key={scope} appId={data.id} component={component} environment={environment.slug} />}
    </>
  );
}

function AppStatus({ appId, environment }: { appId: string; environment: string }) {
  const { data } = useLoad<ProjectCard[]>(`/overview/${environment}`, 5000);
  const card = data?.flatMap((p) => p.apps).find((a) => a.id === appId);
  return <Chips>{card && <StatusChips card={card} />}</Chips>;
}
