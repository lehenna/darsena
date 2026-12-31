import type { Project } from '@deploy/contracts';
import { Button, CardButton, Cards, Empty, Form, Loading, Modal, Notice, PageHeader, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Projects({ canEdit, onOpen }: { canEdit: boolean; onOpen: (id: string) => void }) {
  const { data, error, act } = useLoad<Project[]>('/projects');
  const [creating, setCreating] = useState(false);
  const create = canEdit && <Button intent="primary" onClick={() => setCreating(true)}>Nuevo proyecto</Button>;
  return (
    <>
      <PageHeader title={PLACES.projects.name} term={PLACES.projects.term} actions={data?.length ? create : undefined} />
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : data.length === 0 ? (
        <Empty title={canEdit ? 'Todavía no hay proyectos' : 'No tienes acceso a ningún proyecto'}>
          {canEdit ? create : <span>Pide a un administrador que te asigne una app.</span>}
        </Empty>
      ) : (
        <Cards>{data.map((p) => <CardButton key={p.id} title={p.name} detail={p.slug} onClick={() => onOpen(p.id)} />)}</Cards>
      )}
      {creating && (
        <Modal title="Nuevo proyecto" onClose={() => setCreating(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={async (values) => { if (await act(() => api('POST', '/projects', values))) setCreating(false); }}>
            <TextField name="name" label="Nombre" required />
            <TextField name="slug" label="Identificador" hint="Minúsculas y guiones; no se puede cambiar" required />
            <div><Button intent="primary" submit>Crear</Button></div>
          </Form>
        </Modal>
      )}
    </>
  );
}
