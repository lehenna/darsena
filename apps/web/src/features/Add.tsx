import type { Project, RepoHints, Repo } from '@deploy/contracts';
import { Button, Cards, CardButton, Form, formatList, Loading, Modal, Muted, Notice, SelectField, t, TextField } from '@deploy/ui';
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
  const [how, setHow] = useState<string>();
  const selected = repo ?? repos.data?.[0]?.fullName;

  useEffect(() => {
    if (!selected) return;
    setHints(undefined);
    setHow(undefined);
    api<RepoHints>('GET', `/github/inspect?repo=${encodeURIComponent(selected)}`).then(setHints).catch(() => setHints({ dockerfile: false, databases: [] }));
  }, [selected]);

  if (repos.error) return <Notice tone="danger">{repos.error}</Notice>;
  if (!repos.data) return <Loading />;
  if (!repos.data.length) return <Muted>{t('The GitHub App is not installed on any repository.')}</Muted>;
  const fromFile = (how ?? (hints?.composeFile ? 'compose' : 'form')) === 'compose';

  async function create(path: string, body: object) {
    setFailure(undefined);
    try {
      onCreated((await api<{ id: string }>('POST', `/projects/${projectId}/${path}`, body)).id);
    } catch (e) {
      setFailure((e as Error).message);
    }
  }

  return (
    <>
      {failure && <Notice tone="danger">{failure}</Notice>}
      <SelectField name="repo" label={t('Repository')} options={repos.data.map((r) => ({ value: r.fullName, label: r.fullName }))} defaultValue={selected} onChange={setRepo} />
      {!hints ? <Muted>{t('Reading the repository…')}</Muted> : (
        <>
          <Notice tone={hints.dockerfile ? 'success' : 'warning'}>
            {dockerfileText(hints)}
            {hints.databases.length > 0 && ` ${t('It uses {kinds}: add them later or connect ones you already have.', { kinds: formatList(hints.databases.map((d) => t(KIND_LABEL[d]!))) })}`}
          </Notice>
          <SelectField key={selected} name="how" label={t('Where the app is described')} defaultValue={fromFile ? 'compose' : 'form'} onChange={setHow}
            options={[{ value: 'compose', label: t('In a compose file of the repository') }, { value: 'form', label: t('Here, by hand') }]} />
          <Form key={`${selected}:${hints.port}:${fromFile}`} onSubmit={(values) => void (fromFile
            ? create('compose-apps', { slug: values.slug, repo: selected, composeFile: values.composeFile })
            : create('apps', { slug: values.slug, repo: selected, components: [componentFrom(values)] }))}>
            <TextField name="slug" label={t('App name')} hint={t('Lowercase and hyphens')} defaultValue={selected!.split('/')[1]!.toLowerCase().slice(0, 20)} required />
            {fromFile
              ? <TextField name="composeFile" label={t('Compose file')} hint={t('Its services become the components')} defaultValue={hints.composeFile ?? 'darsena.compose.yml'} required />
              : <ComponentFields port={hints.port} image={`ghcr.io/${selected!.toLowerCase()}`} />}
            <div><Button intent="primary" submit>{t('Create app')}</Button></div>
          </Form>
        </>
      )}
    </>
  );
}

function dockerfileText({ dockerfile, port }: RepoHints) {
  if (!dockerfile) return t('I found no Dockerfile at the root.');
  return port ? t('It has a Dockerfile and listens on port {port}.', { port }) : t('It has a Dockerfile.');
}

/** A single place to add anything: where and what. */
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
        <Muted>{t('Create a project first: it groups the apps of one product.')}</Muted>
        <TextField name="name" label={t('Project name')} required />
        <TextField name="slug" label={t('Identifier')} hint={t('Lowercase and hyphens; it cannot be changed')} required />
        <div><Button intent="primary" submit>{t('Create project')}</Button></div>
      </Form>
    );
    if (what === 'repo') return <RepoForm projectId={chosen!} onCreated={(app) => onCreated(chosen!, app)} />;
    return (
      <>
        {!projectId && (
          <SelectField name="project" label={t('In which project')} defaultValue={chosen} onChange={setProject}
            options={projects.data.map((p) => ({ value: p.id, label: p.name }))} />
        )}
        <Cards>
          <CardButton title={t('From a repository')} detail={t('Your GitHub code: web, API, bot…')} onClick={() => setWhat('repo')} />
          <CardButton title={t('Database or service')} detail="PostgreSQL, Redis, MongoDB, Blobgate…" onClick={() => setWhat('service')} />
        </Cards>
      </>
    );
  };

  return (
    <Modal title={t('Add')} onClose={onClose}>
      {failure && <Notice tone="danger">{failure}</Notice>}
      {content()}
    </Modal>
  );
}
