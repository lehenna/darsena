import type { Member, Resource, ResourceKind, Resources as Found } from '@deploy/contracts';
import { Button, Chip, DataTable, Empty, Form, IconButton, Listed, Modal, Notice, PageHeader, Tabs, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction, type PendingAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { Topic } from './help.tsx';
import { useLoad } from './useLoad.ts';

const KINDS: Record<ResourceKind, { label: string; one: string; create?: string }> = {
  volumes: { label: 'Volúmenes', one: 'el volumen', create: 'Crear volumen' },
  networks: { label: 'Redes', one: 'la red', create: 'Crear red' },
  images: { label: 'Imágenes', one: 'la imagen' },
};

function state(resource: Resource) {
  if (resource.users.length) return <Chip tone="ok">En uso</Chip>;
  if (resource.keptBy) return <Chip tone="info">Reservado</Chip>;
  return <Chip tone="off">Sin usar</Chip>;
}

export function Resources({ me }: { me: Member }) {
  const { data, error, act } = useLoad<Found>('/resources', 10_000);
  const [kind, setKind] = useState<ResourceKind>('volumes');
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<PendingAction>();
  // Borrar un volumen son datos perdidos: solo super_admin.
  const canRemove = kind !== 'volumes' || me.role === 'super_admin';
  const { one, create } = KINDS[kind];

  const askRemoval = (resource: Resource) => setRemoving({
    title: `¿Borrar ${one} ${resource.name}?`,
    label: 'Borrar',
    description: kind === 'volumes' ? 'Sus datos se pierden para siempre. Si dudas, haz antes una copia.' : 'No se puede deshacer.',
    phrase: kind === 'volumes' ? resource.name : undefined,
    run: (confirm) => void act(() => api('DELETE', `/resources/${kind}/${encodeURIComponent(resource.id)}${confirm ? `?confirm=${encodeURIComponent(confirm)}` : ''}`)),
  });

  return (
    <>
      <PageHeader title={PLACES.resources.name} term={PLACES.resources.term} subtitle="Lo que Docker tiene en este servidor."
        actions={create && <Button intent="primary" onClick={() => setCreating(true)}>{create}</Button>} />
      <Topic id="resources" />
      {error && !creating && <Notice tone="danger">{error}</Notice>}
      <Tabs label="Tipo de recurso" value={kind} onChange={setKind}
        tabs={(Object.keys(KINDS) as ResourceKind[]).map((value) => ({ value, label: KINDS[value].label }))} />
      <Listed items={data?.[kind]} failed={Boolean(error)} empty={<Empty title="No hay nada" />}>{(items) => (
        <DataTable caption={KINDS[kind].label} columns={['Nombre', 'Estado', 'Quién', '']}
          rows={items.map((resource) => ({
            id: resource.id,
            cells: [
              <code className="ui-wrap">{resource.name}</code>,
              state(resource),
              resource.users.join(', ') || resource.keptBy || '—',
              canRemove && !resource.users.length && !resource.keptBy ? <IconButton icon="remove" intent="danger" label={`Borrar ${resource.name}`} onClick={() => askRemoval(resource)} /> : null,
            ],
          }))} />
      )}</Listed>
      {creating && (
        <Modal title={create!} onClose={() => setCreating(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={async (values) => { if (await act(() => api('POST', `/resources/${kind}`, values))) setCreating(false); }}>
            <TextField name="name" label="Nombre" hint="Letras, números, puntos y guiones." required />
            <div><Button intent="primary" submit>Crear</Button></div>
          </Form>
        </Modal>
      )}
      {removing && <ConfirmAction action={removing} onClose={() => setRemoving(undefined)} />}
    </>
  );
}
