import type { Member, Resource, ResourceKind, Resources as Found } from '@deploy/contracts';
import { Button, Chip, DataTable, Empty, Form, IconButton, Listed, Modal, msg, Notice, PageHeader, t, Tabs, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction, type PendingAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { Topic } from './help.tsx';
import { useLoad } from './useLoad.ts';

const KINDS: Record<ResourceKind, { label: string; remove: string; create?: string }> = {
  volumes: { label: msg('Volumes'), remove: msg('Delete the volume {name}?'), create: msg('Create volume') },
  networks: { label: msg('Networks'), remove: msg('Delete the network {name}?'), create: msg('Create network') },
  images: { label: msg('Images'), remove: msg('Delete the image {name}?') },
};

const inUse = (resource: Resource) => resource.users.length > 0 || Boolean(resource.inUse);

function state(resource: Resource) {
  if (inUse(resource)) return <Chip tone="ok">{t('In use')}</Chip>;
  if (resource.keptBy) return <Chip tone="info">{t('Reserved')}</Chip>;
  return <Chip tone="off">{t('Unused')}</Chip>;
}

function who(resource: Resource) {
  if (resource.users.length) return resource.users.join(', ');
  return resource.keptBy ? t(resource.keptBy) : '—';
}

export function Resources({ me }: { me: Member }) {
  const { data, error, act } = useLoad<Found>('/resources', 10_000);
  const [kind, setKind] = useState<ResourceKind>('volumes');
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<PendingAction>();
  // Deleting a volume loses data: super_admin only.
  const canRemove = kind !== 'volumes' || me.role === 'super_admin';
  const { remove, create } = KINDS[kind];

  const askRemoval = (resource: Resource) => setRemoving({
    title: t(remove, { name: resource.name }),
    label: t('Delete'),
    description: kind === 'volumes' ? t('Its data is lost forever. If in doubt, make a copy first.') : t('This cannot be undone.'),
    phrase: kind === 'volumes' ? resource.name : undefined,
    run: (confirm) => void act(() => api('DELETE', `/resources/${kind}/${encodeURIComponent(resource.id)}${confirm ? `?confirm=${encodeURIComponent(confirm)}` : ''}`)),
  });

  return (
    <>
      <PageHeader title={t(PLACES.resources.name)} term={t(PLACES.resources.term)} subtitle={t('What Docker has on this server.')}
        actions={create && <Button intent="primary" onClick={() => setCreating(true)}>{t(create)}</Button>} />
      <Topic id="resources" />
      {error && !creating && <Notice tone="danger">{error}</Notice>}
      <Tabs label={t('Resource type')} value={kind} onChange={setKind}
        tabs={(Object.keys(KINDS) as ResourceKind[]).map((value) => ({ value, label: t(KINDS[value].label) }))} />
      <Listed items={data?.[kind]} failed={Boolean(error)} empty={<Empty title={t('There is nothing')} />}>{(items) => (
        <DataTable caption={t(KINDS[kind].label)} columns={[t('Name'), t('Status'), t('Who'), '']}
          rows={items.map((resource) => ({
            id: resource.id,
            cells: [
              <code className="ui-wrap">{resource.name}</code>,
              state(resource),
              who(resource),
              canRemove && !inUse(resource) && !resource.keptBy ? <IconButton icon="remove" intent="danger" label={t('Delete {name}', { name: resource.name })} onClick={() => askRemoval(resource)} /> : null,
            ],
          }))} />
      )}</Listed>
      {creating && (
        <Modal title={t(create!)} onClose={() => setCreating(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={async (values) => { if (await act(() => api('POST', `/resources/${kind}`, values))) setCreating(false); }}>
            <TextField name="name" label={t('Name')} hint={t('Letters, numbers, dots and hyphens.')} required />
            <div><Button intent="primary" submit>{t('Create')}</Button></div>
          </Form>
        </Modal>
      )}
      {removing && <ConfirmAction action={removing} onClose={() => setRemoving(undefined)} />}
    </>
  );
}
