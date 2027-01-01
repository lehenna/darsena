import type { Member, RegistryChoice, RegistryEntry, RegistryInfo } from '@deploy/contracts';
import { Button, CheckField, Chip, DataTable, Form, IconButton, Loading, Modal, Muted, Notice, Panel, Row, SecretField, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { useLoad } from './useLoad.ts';

const label = (token: RegistryInfo) => `${token.name} (${token.user})`;

/** The GHCR tokens of the panel. Their values are never shown again. */
export function Registries({ me }: { me: Member }) {
  const { data, error, act } = useLoad<RegistryEntry[]>('/settings/registries');
  const [editing, setEditing] = useState<RegistryEntry | 'new'>();
  const [removing, setRemoving] = useState<RegistryEntry>();
  const current = typeof editing === 'object' ? editing : undefined;
  const owner = me.role === 'super_admin';

  async function save(values: Record<string, string>) {
    const body = { name: values.name, user: values.user, token: values.token || undefined, isDefault: values.isDefault === 'on' };
    if (await act(() => (current ? api('PUT', `/settings/registries/${current.id}`, body) : api('POST', '/settings/registries', body)))) setEditing(undefined);
  }

  return (
    <Panel title={t('Image registry tokens (GHCR)')}>
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {!data && !error && <Loading />}
      {data && (data.length ? (
        <>
          <Muted>{t('Each project and app uses the default token unless you choose another one in it.')}</Muted>
          <DataTable caption={t('Image registry tokens (GHCR)')} columns={[t('Name'), t('GitHub user'), t('Used by'), '']}
            rows={data.map((token) => ({
              id: token.id,
              cells: [
                <Row>{token.name}<Chip tone="ok">{t('Configured')}</Chip>{token.isDefault && <Chip tone="info">{t('Default')}</Chip>}</Row>,
                token.user,
                token.usedBy.join(', ') || (token.isDefault ? t('Everything without its own') : t('none')),
                owner ? (
                  <Row>
                    <Button onClick={() => setEditing(token)}>{t('Edit')}</Button>
                    <IconButton icon="remove" intent="danger" label={t('Delete {name}', { name: token.name })} onClick={() => setRemoving(token)} />
                  </Row>
                ) : null,
              ],
            }))} />
        </>
      ) : <Notice tone="warning">{t('Not configured: private images cannot be pulled and nothing can be built.')}</Notice>)}
      {owner ? <div><Button intent="primary" onClick={() => setEditing('new')}>{t('Add token')}</Button></div> : <Muted>{t('Only a super admin can change it.')}</Muted>}
      {editing && (
        <Modal title={current ? current.name : t('Add token')} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            <TextField name="name" label={t('Name')} hint={t('To recognize it, e.g. the organization it reaches')} defaultValue={current?.name} required />
            <TextField name="user" label={t('GitHub user')} defaultValue={current?.user} required />
            <SecretField name="token" label={t('Classic token')} hint={current ? t('Empty: keeps the current token') : t('read:packages and write:packages permissions')} />
            <CheckField name="isDefault" label={t('Default: used when nothing else is chosen')} defaultChecked={current?.isDefault} />
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: t('Delete {name}?', { name: removing.name }), label: t('Delete'), description: t('What used it goes back to the default token.'),
          run: () => void act(() => api('DELETE', `/settings/registries/${removing.id}`)),
        }} />
      )}
    </Panel>
  );
}

/** Which token a project or an app takes its images with. */
export function RegistrySelect({ path }: { path: string }) {
  const { data, error, act } = useLoad<RegistryChoice>(path);
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  if (!data.options.length) return <Notice tone="warning">{t('There is no GHCR token: add one in Settings.')}</Notice>;
  const inherited = { value: '', label: t('Inherited: {name}', { name: data.inherited ? label(data.inherited) : t('none') }) };
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <Form onSubmit={(values) => void act(() => api('PUT', path, { registryId: values.registryId || undefined }))}>
        <Row>
          <SelectField name="registryId" label={t('Images are pulled and published with')} defaultValue={data.assigned ?? ''}
            options={[inherited, ...data.options.map((o) => ({ value: o.id, label: label(o) }))]} />
          <Button submit>{t('Save')}</Button>
        </Row>
      </Form>
    </>
  );
}
