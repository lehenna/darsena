import type { Project } from '@deploy/contracts';
import { Button, Form, Notice, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';

export function ProjectForm({ onCreated }: { onCreated: (project: Project) => void | Promise<unknown> }) {
  const [failure, setFailure] = useState<string>();

  async function create(values: Record<string, string>) {
    setFailure(undefined);
    try {
      await onCreated(await api<Project>('POST', '/projects', values));
    } catch (e) {
      setFailure((e as Error).message);
    }
  }

  return (
    <>
      {failure && <Notice tone="danger">{failure}</Notice>}
      <Form onSubmit={create}>
        <TextField name="name" label={t('Project name')} required />
        <TextField name="slug" label={t('Identifier')} hint={t('Lowercase and hyphens; it cannot be changed')} required />
        <div><Button intent="primary" submit>{t('Create project')}</Button></div>
      </Form>
    </>
  );
}
