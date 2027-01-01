import type { Project } from '@deploy/contracts';
import { Button, CardButton, Cards, Empty, Form, Listed, Modal, Notice, PageHeader, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Projects({ canEdit, onOpen }: { canEdit: boolean; onOpen: (id: string) => void }) {
  const { data, error, act } = useLoad<Project[]>('/projects');
  const [creating, setCreating] = useState(false);
  const create = canEdit && <Button intent="primary" onClick={() => setCreating(true)}>{t('New project')}</Button>;
  return (
    <>
      <PageHeader title={t(PLACES.projects.name)} term={t(PLACES.projects.term)} actions={data?.length ? create : undefined} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Listed items={data} empty={<Empty title={canEdit ? t('There are no projects yet') : t('You do not have access to any project')}>
          {canEdit ? create : <span>{t('Ask an administrator to assign you an app.')}</span>}
        </Empty>}>{(items) => (
        <Cards>{items.map((p) => <CardButton key={p.id} title={p.name} detail={p.slug} onClick={() => onOpen(p.id)} />)}</Cards>
      )}</Listed>
      {creating && (
        <Modal title={t('New project')} onClose={() => setCreating(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={async (values) => { if (await act(() => api('POST', '/projects', values))) setCreating(false); }}>
            <TextField name="name" label={t('Name')} required />
            <TextField name="slug" label={t('Identifier')} hint={t('Lowercase and hyphens; it cannot be changed')} required />
            <div><Button intent="primary" submit>{t('Create')}</Button></div>
          </Form>
        </Modal>
      )}
    </>
  );
}
