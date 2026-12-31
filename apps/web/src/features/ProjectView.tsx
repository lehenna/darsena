import type { AppCard, EnvironmentDef, ProjectCard, ProjectDetail } from '@deploy/contracts';
import { Button, Cards, Empty, Loading, Notice, PageHeader, Tabs, Tag, Tile } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { PLACES } from './glossary.ts';
import { Add } from './Add.tsx';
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
      <PageHeader title={project.data?.name ?? 'Proyecto'} back={{ label: `${PLACES.projects.name} · ${PLACES.projects.term}`, onClick: onBack }}
        actions={project.data && canEdit && (
          <>
            {project.data.apps.length === 0 && <Button intent="danger" onClick={() => setDeleting(true)}>Borrar proyecto</Button>}
            <Button intent="primary" onClick={() => setAdding(true)}>Añadir</Button>
          </>
        )} />
      {project.error && <Notice tone="danger">{project.error}</Notice>}
      {environment && (
        <>
          <Tabs label="Entorno" value={environment} onChange={setChosen} tabs={environments.data!.map((e) => ({ value: e.slug, label: e.name }))} />
          <Apps key={environment} projectId={id} environment={environment} onOpen={onOpen} />
        </>
      )}
      {adding && <Add projectId={id} onClose={() => setAdding(false)} onCreated={(_, app) => onOpen(app)} />}
      {deleting && (
        <ConfirmAction onClose={() => setDeleting(false)} action={{
          title: '¿Borrar el proyecto?', label: 'Borrar', description: 'No tiene apps. Esta acción no se puede deshacer.',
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
  if (!apps.length) return <Empty title="Este proyecto está vacío"><span>Pulsa Añadir para crear una app o una base de datos.</span></Empty>;
  const uses = (card: AppCard) => card.uses.length > 0 && <>Usa {card.uses.map((u) => <Tag key={u.appId + u.name}>{u.name}</Tag>)}</>;
  return (
    <Cards>
      {apps.map((card) => (
        <Tile key={card.id} title={card.slug} kind={card.kind ? KIND_LABEL[card.kind]! : card.repo}
          lines={[card.domains.join(', ') || (card.kind ? 'Base o servicio' : 'Sin dirección pública')]}
          chips={<StatusChips card={card} />} footer={uses(card) || undefined} onClick={() => onOpen(card.id)} />
      ))}
    </Cards>
  );
}
