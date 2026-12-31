import type { ComponentDetail, Connection, Connections } from '@deploy/contracts';
import { Button, Chip, DataTable, Empty, Form, IconButton, Loading, Modal, More, Muted, Notice, Panel, SelectField, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { BlobgateAdmin } from './BlobgateAdmin.tsx';
import { BucketField } from './BucketField.tsx';
import { Topic } from './help.tsx';
import { KIND_LABEL } from './status.tsx';
import { useLoad } from './useLoad.ts';

function accountLabel(c: Connection) {
  if (c.own) return 'Acceso propio';
  return c.kind === 'blobgate' ? 'Sin token' : 'Cuenta principal';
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
  // Blobgate es un servicio que, además, puede guardar sus datos en un PostgreSQL.
  const blobgate = kind === 'blobgate';
  const available = blobgate ? data.available.filter((s) => s.kind === 'postgres') : data.available;
  const target = available.find((s) => s.appId === picked) ?? available[0];
  const account = (c: Connection) => <Chip tone={c.own ? 'ok' : 'warn'}>{accountLabel(c)}</Chip>;
  const emptyTitle = (fromService: boolean) => {
    if (fromService) return 'Todavía no lo usa nadie';
    return blobgate ? 'Usa su base SQLite' : 'No está conectada a nada';
  };

  const connectionList = (title: string, list: Connection[], fromService = false) => (
    <Panel title={title}>
      {list.length === 0 ? (
        <Empty title={emptyTitle(fromService)}>
          {fromService && <span>Conéctalo desde la pestaña Conexiones de cada app.</span>}
        </Empty>
      ) : (
        <DataTable caption="Conexiones" columns={[fromService ? 'App' : 'Servicio', 'Variable', 'Acceso', '']}
          rows={list.map((c) => ({
            id: c.id,
            cells: [
              fromService ? `${c.app} · ${c.component}` : `${c.service} (${KIND_LABEL[c.kind]}) → ${c.component}`,
              <code>{c.variable}</code>, account(c),
              canEdit ? <IconButton icon="disconnect" intent="danger" label={`Desconectar ${c.variable}`} onClick={() => void act(() => api('DELETE', `/connections/${c.id}`))} /> : null,
            ],
          }))} />
      )}
      {!fromService && canEdit && (
        available.length === 0
          ? <Muted>{blobgate ? 'Para usar PostgreSQL, créalo primero en este entorno.' : 'No hay bases ni servicios en este entorno. Créalos con Añadir.'}</Muted>
          : <div><Button intent="primary" onClick={() => setAdding(true)}>Conectar</Button></div>
      )}
    </Panel>
  );

  return (
    <>
      <Topic id="connections" />
      {error && !adding && <Notice tone="danger">{error}</Notice>}
      {blobgate && canEdit && <BlobgateAdmin appId={appId} environment={environment} />}
      {service && connectionList('Quién lo usa', data.usedBy, true)}
      {(!service || blobgate) && connectionList(blobgate ? 'Dónde guarda sus datos' : 'Qué usa esta app', data.uses)}
      {adding && target && (
        <Modal title="Conectar con una base o servicio" onClose={() => setAdding(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <SelectField name="service" label="A qué" defaultValue={target.appId} onChange={setPicked}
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
              <SelectField name="componentId" label="Componente" defaultValue={components[0]!.id} options={components.map((c) => ({ value: c.id, label: c.name }))} />
            )}
            {components.length === 1 && <input type="hidden" name="componentId" value={components[0]!.id} />}
            <TextField name="variable" label="Variable que recibirá tu código" defaultValue={blobgate ? 'BLOBGATE_DATABASE_URL' : target.variable} />
            {blobgate && <Notice tone="warning">Blobgate empezará con la base vacía: lo que ya tenga en SQLite no se copia solo. Sigue la guía de cambio de base de Blobgate.</Notice>}
            {target.kind === 'blobgate' && <BucketField appId={target.appId} environment={environment} />}
            {target.ownAccount && (
              <More summary="Avanzado: con qué cuenta">
                <SelectField name="account" label="Acceso" defaultValue="own" options={[
                  { value: 'own', label: 'Usuario y base propios (recomendado)' },
                  { value: 'admin', label: 'Cuenta principal: para datos que ya existían' },
                ]} />
              </More>
            )}
            <div><Button intent="primary" submit loading={busy}>Conectar</Button></div>
          </Form>
        </Modal>
      )}
    </>
  );
}
