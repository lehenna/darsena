import type { ComponentDetail, Connection, Connections } from '@deploy/contracts';
import { Button, Chip, DataTable, Empty, Form, IconButton, Loading, Modal, More, Muted, Notice, Panel, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { BlobgateAdmin } from './BlobgateAdmin.tsx';
import { BucketField } from './BucketField.tsx';
import { Topic } from './help.tsx';
import { KIND_LABEL } from './status.tsx';
import { Requirements } from './Requirements.tsx';
import { useLoad } from './useLoad.ts';

function accountLabel(c: Connection) {
  if (c.own) return t('Own access');
  return c.kind === 'blobgate' ? t('No token') : t('Main account');
}

export function ConnectionsTab({ appId, components, environment, kind, canEdit }: {
  appId: string; components: ComponentDetail[]; environment: string; kind?: string; canEdit: boolean;
}) {
  const { data, error, act } = useLoad<Connections>(`/apps/${appId}/${environment}/connections`);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string>();
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const service = !!kind;
  // Blobgate is a service that can also keep its data in a PostgreSQL.
  const blobgate = kind === 'blobgate';
  const available = blobgate ? data.available.filter((s) => s.kind === 'postgres') : data.available;
  const target = available.find((s) => s.appId === picked) ?? available[0];
  const account = (c: Connection) => <Chip tone={c.own ? 'ok' : 'warn'}>{accountLabel(c)}</Chip>;
  const emptyTitle = (fromService: boolean) => {
    if (fromService) return t('Nothing uses it yet');
    return blobgate ? t('It uses its own SQLite database') : t('It is not connected to anything');
  };

  const connectionList = (title: string, list: Connection[], fromService = false) => (
    <Panel title={title}>
      {list.length === 0 ? (
        <Empty title={emptyTitle(fromService)}>
          {fromService && <span>{t("Connect it from each app's Connections tab.")}</span>}
        </Empty>
      ) : (
        <DataTable caption={t('Connections')} columns={[fromService ? t('App') : t('Service'), t('Variable'), t('Access'), '']}
          rows={list.map((c) => ({
            id: c.id,
            cells: [
              fromService ? `${c.app} · ${c.component}` : `${c.service} (${t(KIND_LABEL[c.kind]!)}) → ${c.component}`,
              <code>{c.variable}</code>, account(c),
              canEdit ? <IconButton icon="disconnect" intent="danger" label={t('Disconnect {name}', { name: c.variable })} onClick={() => void act(() => api('DELETE', `/connections/${c.id}`))} /> : null,
            ],
          }))} />
      )}
      {!fromService && canEdit && (
        available.length === 0
          ? <Muted>{blobgate ? t('To use PostgreSQL, create it in this environment first.') : t('There are no databases or services in this environment. Create them with Add.')}</Muted>
          : <div><Button intent="primary" onClick={() => setAdding(true)}>{t('Connect')}</Button></div>
      )}
    </Panel>
  );

  return (
    <>
      <Topic id="connections" />
      {error && !adding && <Notice tone="danger">{error}</Notice>}
      {blobgate && canEdit && <BlobgateAdmin appId={appId} environment={environment} />}
      {!service && <Requirements key={environment} appId={appId} environment={environment} canEdit={canEdit} onChanged={() => void act(async () => {})} />}
      {service && connectionList(t('Who uses it'), data.usedBy, true)}
      {(!service || blobgate) && connectionList(blobgate ? t('Where it keeps its data') : t('What this app uses'), data.uses)}
      {adding && target && (
        <Modal title={t('Connect to a database or service')} onClose={() => setAdding(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <SelectField name="service" label={t('To what')} defaultValue={target.appId} onChange={setPicked}
            options={available.map((s) => ({ value: s.appId, label: `${s.name} · ${s.label}` }))} />
          <Form key={target.appId} onSubmit={async (values) => {
            setBusy(true);
            const ok = await act(() => api('POST', '/connections', {
              componentId: values.componentId, environment, serviceAppId: target.appId,
              account: values.account || undefined, variable: values.variable || undefined, bucketId: values.bucketId || undefined,
            }));
            setBusy(false);
            if (ok) setAdding(false);
          }}>
            {components.length > 1 && (
              <SelectField name="componentId" label={t('Component')} defaultValue={components[0]!.id} options={components.map((c) => ({ value: c.id, label: c.name }))} />
            )}
            {components.length === 1 && <input type="hidden" name="componentId" value={components[0]!.id} />}
            <TextField name="variable" label={t('Variable your code will receive')} defaultValue={blobgate ? 'BLOBGATE_DATABASE_URL' : target.variable} />
            {blobgate && <Notice tone="warning">{t("Blobgate will start with an empty database: what it already has in SQLite is not copied over. Follow Blobgate's guide to changing databases.")}</Notice>}
            {target.kind === 'blobgate' && <BucketField appId={target.appId} environment={environment} />}
            {target.ownAccount && (
              <More summary={t('Advanced: with which account')}>
                <SelectField name="account" label={t('Access')} defaultValue="own" options={[
                  { value: 'own', label: t('Own user and database (recommended)') },
                  { value: 'admin', label: t('Main account: for data that already existed') },
                ]} />
              </More>
            )}
            <div><Button intent="primary" submit loading={busy}>{t('Connect')}</Button></div>
          </Form>
        </Modal>
      )}
    </>
  );
}
