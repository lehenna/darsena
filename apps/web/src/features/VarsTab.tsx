import type { ComponentDetail, EnvList, EnvVariable } from '@deploy/contracts';
import { Badge, Button, CheckField, DataTable, Empty, Form, IconButton, Loading, Modal, Muted, Notice, Row, SecretField, t, TextArea, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { parseDotenv } from './dotenv.ts';
import { useLoad } from './useLoad.ts';

type Change = { key: string; value?: string; secret: boolean; build: boolean };

export function VarsTab({ component, environment, canEdit }: { component: ComponentDetail; environment: string; canEdit: boolean }) {
  const path = `/components/${component.id}/${environment}/env`;
  const { data, error, act } = useLoad<EnvList>(path);
  const [open, setOpen] = useState<EnvVariable | 'new' | 'import'>();
  const [removing, setRemoving] = useState<string>();
  const builds = component.source === 'build';

  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const patch = (change: { set?: Change[]; remove?: string[] }) => act(() => api('PATCH', path, { revision: data.revision, ...change }));
  const editing = typeof open === 'object' ? open : undefined;

  async function save(values: Record<string, string>) {
    // Empty when editing a secret means "leave the value alone".
    const keep = editing?.secret && !values.value;
    const change = { key: editing?.key ?? values.key!, value: keep ? undefined : values.value, secret: values.secret === 'on', build: values.build === 'on' };
    if (await patch({ set: [change] })) setOpen(undefined);
  }
  async function paste(values: Record<string, string>) {
    const set = parseDotenv(values.dotenv ?? '').map((v) => ({ ...v, secret: values.secret === 'on', build: false }));
    if (set.length && (await patch({ set }))) setOpen(undefined);
  }
  const buttons = canEdit && (
    <Row>
      <Button intent="primary" onClick={() => setOpen('new')}>{t('Add variable')}</Button>
      <Button onClick={() => setOpen('import')}>{t('Import .env')}</Button>
    </Row>
  );

  return (
    <>
      {error && !open && <Notice tone="danger">{error}</Notice>}
      {data.variables.length === 0 ? <Empty title={t('No variables in this environment')}>{buttons}</Empty> : (
        <>
          {buttons}
          <DataTable caption={t('Variables')} columns={[t('Key'), t('Value'), t('Type'), '']}
            rows={data.variables.map((v) => ({
              id: v.key,
              cells: [
                v.key,
                v.secret ? '••••••••' : v.value,
                <Row>
                  <Badge tone={v.secret ? 'warning' : 'neutral'}>{v.secret ? t('Secret') : t('Shared')}</Badge>
                  {v.build && <Badge tone="accent">Build</Badge>}
                </Row>,
                canEdit ? (
                  <Row>
                    <Button onClick={() => setOpen(v)}>{t('Edit')}</Button>
                    <IconButton icon="remove" intent="danger" label={t('Delete {name}', { name: v.key })} onClick={() => setRemoving(v.key)} />
                  </Row>
                ) : null,
              ],
            }))} />
          <Muted>{t('Saving restarts nothing: the changes apply on the next deployment.')}</Muted>
        </>
      )}
      {(open === 'new' || editing) && (
        <Modal title={editing ? editing.key : t('New variable')} onClose={() => setOpen(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            {!editing && <TextField name="key" label={t('Key')} required />}
            {editing?.secret
              ? <SecretField name="value" label={t('New value')} hint={t('Empty: keeps the current one')} />
              : <TextField name="value" label={t('Value')} defaultValue={editing?.value} />}
            <CheckField name="secret" label={t('Secret: nobody will be able to read it again')} defaultChecked={editing?.secret} />
            {builds && <CheckField name="build" label={t('Used when building the image (it cannot be secret)')} defaultChecked={editing?.build} />}
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
        </Modal>
      )}
      {open === 'import' && (
        <Modal title={t('Import .env')} onClose={() => setOpen(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={paste}>
            <TextArea name="dotenv" label={t('Content')} hint={t('KEY=value, one per line')} />
            <CheckField name="secret" label={t('Save all of them as secret')} defaultChecked />
            <div><Button intent="primary" submit>{t('Import')}</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)}
          action={{ title: t('Delete {name}?', { name: removing }), label: t('Delete'), description: t('It will be removed from this environment.'), run: () => void patch({ remove: [removing] }) }} />
      )}
    </>
  );
}
