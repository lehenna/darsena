import type { AppCard, EnvironmentDef, ProjectCard, ProjectDetail } from '@deploy/contracts';
import { Button, Cards, Empty, Loading, Notice, PageHeader, t, Tabs, Tag, Tile } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { PLACES } from './glossary.ts';
import { Add } from './Add.tsx';
import { RegistrySelect } from './Registries.tsx';
import { ConfirmAction } from './ConfirmAction.tsx';
import { KIND_LABEL, StatusChips } from './status.tsx';
import { useLoad } from './useLoad.ts';

export function ProjectView({ id, canEdit, onBack, onOpen }: { id: string; canEdit: boolean; onBack: () => void; onOpen: (appId: string) => void }) {
  const environments = useLoad<EnvironmentDef[]>('/environments');
  const [chosen, setChosen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const environment = chosen ?? environments.data?.[0]?.slug;
  const project = useLoad<ProjectDetail>(`/projects/${id}`);

  return (
    <>
      <PageHeader title={project.data?.name ?? t('Project')} back={{ label: `${t(PLACES.projects.name)} · ${t(PLACES.projects.term)}`, onClick: onBack }}
        actions={project.data && canEdit && (
          <>
            {project.data.apps.length === 0 && <Button intent="danger" onClick={() => setDeleting(true)}>{t('Delete project')}</Button>}
            <Button intent="primary" onClick={() => setAdding(true)}>{t('Add')}</Button>
          </>
        )} />
      {project.error && <Notice tone="danger">{project.error}</Notice>}
      {environment && (
        <>
          <Tabs label={t('Environment')} value={environment} onChange={setChosen} tabs={environments.data!.map((e) => ({ value: e.slug, label: e.name }))} />
          <Apps key={environment} projectId={id} environment={environment} onOpen={onOpen} />
        </>
      )}
      {canEdit && <RegistrySelect path={`/projects/${id}/registry`} />}
      {adding && <Add projectId={id} onClose={() => setAdding(false)} onCreated={(_, app) => onOpen(app)} />}
      {deleting && (
        <ConfirmAction onClose={() => setDeleting(false)} action={{
          title: t('Delete the project?'), label: t('Delete'), description: t('It has no apps. This action cannot be undone.'),
          run: () => void api('DELETE', `/projects/${id}`).then(onBack),
        }} />
      )}
    </>
  );
}

function Apps({ projectId, environment, onOpen }: { projectId: string; environment: string; onOpen: (appId: string) => void }) {
  const { data, error } = useLoad<ProjectCard[]>(`/overview/${environment}`, 5000);
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const apps = data.find((p) => p.id === projectId)?.apps ?? [];
  if (!apps.length) return <Empty title={t('This project is empty')}><span>{t('Press Add to create an app or a database.')}</span></Empty>;
  const uses = (card: AppCard) => card.uses.length > 0 && <>{t('Uses')} {card.uses.map((u) => <Tag key={u.appId + u.name}>{u.name}</Tag>)}</>;
  return (
    <Cards>
      {apps.map((card) => (
        <Tile key={card.id} title={card.slug} kind={card.kind ? t(KIND_LABEL[card.kind]!) : card.repo}
          lines={[card.domains.join(', ') || (card.kind ? t('Database or service') : t('No public address'))]}
          chips={<StatusChips card={card} />} footer={uses(card) || undefined} onClick={() => onOpen(card.id)} />
      ))}
    </Cards>
  );
}
