import type { EnvironmentDef } from '@deploy/contracts';
import { Badge, Button, CheckField, DataTable, Form, IconButton, Loading, Modal, Notice, PageHeader, Row, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Environments() {
  const { data, error, act } = useLoad<EnvironmentDef[]>('/environments');
  const [editing, setEditing] = useState<EnvironmentDef | 'new'>();
  const [removing, setRemoving] = useState<EnvironmentDef>();
  const current = typeof editing === 'object' ? editing : undefined;

  async function save(values: Record<string, string>) {
    const body = { slug: current?.slug ?? values.slug, name: values.name, requiresConfirm: values.requiresConfirm === 'on', deployRole: values.deployRole, requireChecks: values.requireChecks === 'on' };
    if (await act(() => (current ? api('PUT', `/environments/${current.id}`, body) : api('POST', '/environments', body)))) setEditing(undefined);
  }

  return (
    <>
      <PageHeader title={t(PLACES.environments.name)} term={t(PLACES.environments.term)} subtitle={t('Each app has its own variables, domains and deployments in each environment.')}
        actions={<Button intent="primary" onClick={() => setEditing('new')}>{t('New environment')}</Button>} />
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <DataTable caption={t('Environments')} columns={[t('Name'), t('Identifier'), t('Protection'), '']}
          rows={data.map((e) => ({
            id: e.id,
            cells: [
              e.name, e.slug,
              <Row>
                {e.requiresConfirm && <Badge tone="warning">{t('Asks for confirmation')}</Badge>}
                {e.deployRole === 'admin' && <Badge tone="accent">{t('Only admins deploy')}</Badge>}
                {e.requireChecks && <Badge tone="success">{t('Requires CI')}</Badge>}
                {!e.requiresConfirm && !e.requireChecks && e.deployRole === 'deployer' && <Badge>{t('No restrictions')}</Badge>}
              </Row>,
              <Row>
                <Button onClick={() => setEditing(e)}>{t('Edit')}</Button>
                {data.length > 1 && <IconButton icon="remove" intent="danger" label={t('Delete {name}', { name: e.name })} onClick={() => setRemoving(e)} />}
              </Row>,
            ],
          }))} />
      )}
      {editing && (
        <Modal title={current ? current.name : t('New environment')} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            <TextField name="name" label={t('Name')} defaultValue={current?.name} required />
            {!current && <TextField name="slug" label={t('Identifier')} hint={t('Lowercase and hyphens; it cannot be changed')} required />}
            <SelectField name="deployRole" label={t('Who can deploy')} defaultValue={current?.deployRole ?? 'deployer'}
              options={[{ value: 'deployer', label: t('Deployers and administrators') }, { value: 'admin', label: t('Administrators only') }]} />
            <CheckField name="requiresConfirm" label={t('Ask for typed confirmation (recommended in production)')} defaultChecked={current?.requiresConfirm} />
            <CheckField name="requireChecks" label={t('Deploy only commits with passing CI')} defaultChecked={current?.requireChecks} />
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: t('Delete {name}?', { name: removing.name }), label: t('Delete environment'), phrase: removing.slug,
          description: t('It stops its services and deletes its configuration, variables, history and jobs. Data volumes are kept.'),
          run: (confirm) => void act(() => api('DELETE', `/environments/${removing.id}?confirm=${encodeURIComponent(confirm ?? '')}`)),
        }} />
      )}
    </>
  );
}
