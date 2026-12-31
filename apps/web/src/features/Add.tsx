import type { Project, RepoHints, Repo } from '@deploy/contracts';
import { Button, Cards, CardButton, Form, Loading, Modal, Muted, Notice, SelectField, TextField } from '@deploy/ui';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { componentFrom, ComponentFields } from './ComponentFields.tsx';
import { NewService } from './Services.tsx';
import { KIND_LABEL } from './status.tsx';
import { useLoad } from './useLoad.ts';

function RepoForm({ projectId, onCreated }: { projectId: string; onCreated: (appId: string) => void }) {
  const repos = useLoad<Repo[]>('/github/repos');
  const [repo, setRepo] = useState<string>();
  const [hints, setHints] = useState<RepoHints>();
  const [failure, setFailure] = useState<string>();
  const selected = repo ?? repos.data?.[0]?.fullName;

  useEffect(() => {
    if (!selected) return;
    setHints(undefined);
    api<RepoHints>('GET', `/github/inspect?repo=${encodeURIComponent(selected)}`).then(setHints).catch(() => setHints({ dockerfile: false, databases: [] }));
  }, [selected]);

  if (repos.error) return <Notice tone="danger">{repos.error}</Notice>;
  if (!repos.data) return <Loading />;
  if (!repos.data.length) return <Muted>La GitHub App no está instalada en ningún repositorio.</Muted>;
  return (
    <>
      {failure && <Notice tone="danger">{failure}</Notice>}
      <SelectField name="repo" label="Repositorio" options={repos.data.map((r) => ({ value: r.fullName, label: r.fullName }))} defaultValue={selected} onChange={setRepo} />
      {!hints ? <Muted>Leyendo el repositorio…</Muted> : (
        <>
          <Notice tone={hints.dockerfile ? 'success' : 'warning'}>
            {hints.dockerfile ? `Tiene Dockerfile${hints.port ? ` y escucha en el puerto ${hints.port}` : ''}.` : 'No encontré un Dockerfile en la raíz.'}
            {hints.databases.length > 0 && ` Usa ${hints.databases.map((d) => KIND_LABEL[d]).join(' y ')}: después añádelas o conecta unas que ya tengas.`}
          </Notice>
          <Form key={`${selected}:${hints.port}`} onSubmit={async (values) => {
            setFailure(undefined);
            try {
              const app = await api<{ id: string }>('POST', `/projects/${projectId}/apps`, { slug: values.slug, repo: selected, components: [componentFrom(values)] });
              onCreated(app.id);
            } catch (e) {
              setFailure((e as Error).message);
            }
          }}>
            <TextField name="slug" label="Nombre de la app" hint="Minúsculas y guiones" defaultValue={selected!.split('/')[1]!.toLowerCase().slice(0, 20)} required />
            <ComponentFields port={hints.port} image={`ghcr.io/${selected!.toLowerCase()}`} />
            <div><Button intent="primary" submit>Crear app</Button></div>
          </Form>
        </>
      )}
    </>
  );
}

/** Un solo sitio para añadir cualquier cosa: dónde y qué. */
export function Add({ projectId, onClose, onCreated }: { projectId?: string; onClose: () => void; onCreated: (projectId: string, appId: string) => void }) {
  const projects = useLoad<Project[]>('/projects');
  const [project, setProject] = useState(projectId);
  const [what, setWhat] = useState<'repo' | 'service'>();
  const [failure, setFailure] = useState<string>();
  const chosen = project ?? projects.data?.[0]?.id;

  if (what === 'service') return <NewService projectId={chosen!} onClose={onClose} onCreated={(app) => onCreated(chosen!, app)} />;
  const content = () => {
    if (!projects.data) return <Loading />;
    if (projects.data.length === 0) return (
      <Form onSubmit={async (values) => {
        try {
          const created = await api<Project>('POST', '/projects', values);
          setProject(created.id);
          await projects.reload();
        } catch (e) {
          setFailure((e as Error).message);
        }
      }}>
        <Muted>Primero crea un proyecto: agrupa las apps de un mismo producto.</Muted>
        <TextField name="name" label="Nombre del proyecto" required />
        <TextField name="slug" label="Identificador" hint="Minúsculas y guiones; no se puede cambiar" required />
        <div><Button intent="primary" submit>Crear proyecto</Button></div>
      </Form>
    );
    if (what === 'repo') return <RepoForm projectId={chosen!} onCreated={(app) => onCreated(chosen!, app)} />;
    return (
      <>
        {!projectId && (
          <SelectField name="project" label="En qué proyecto" defaultValue={chosen} onChange={setProject}
            options={projects.data.map((p) => ({ value: p.id, label: p.name }))} />
        )}
        <Cards>
          <CardButton title="Desde un repositorio" detail="Tu código de GitHub: web, API, bot…" onClick={() => setWhat('repo')} />
          <CardButton title="Base de datos o servicio" detail="PostgreSQL, Redis, MongoDB, Blobgate…" onClick={() => setWhat('service')} />
        </Cards>
      </>
    );
  };

  return (
    <Modal title="Añadir" onClose={onClose}>
      {failure && <Notice tone="danger">{failure}</Notice>}
      {content()}
    </Modal>
  );
}
