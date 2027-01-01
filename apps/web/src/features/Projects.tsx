import type { Project } from '@deploy/contracts';
import { Button, CardButton, Cards, Empty, Listed, Modal, Notice, PageHeader, t } from '@deploy/ui';
import { useState } from 'react';
import { PLACES } from './glossary.ts';
import { ProjectForm } from './ProjectForm.tsx';
import { useLoad } from './useLoad.ts';

export function Projects({ canEdit, onOpen }: { canEdit: boolean; onOpen: (id: string) => void }) {
  const { data, error, reload } = useLoad<Project[]>('/projects');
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
          <ProjectForm onCreated={async () => { await reload(); setCreating(false); }} />
        </Modal>
      )}
    </>
  );
}
