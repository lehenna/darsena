import type { ComponentDetail, Connection, Connections } from '@deploy/contracts';
import { Button, Chip, DataTable, Empty, Form, Loading, Modal, More, Muted, Notice, Panel, SelectField, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { Topic } from './help.tsx';
import { KIND_LABEL } from './status.tsx';
import { useLoad } from './useLoad.ts';

export function ConnectionsTab({ appId, components, environment, service, canEdit }: {
  appId: string; components: ComponentDetail[]; environment: string; service: boolean; canEdit: boolean;
}) {
  const { data, error, act } = useLoad<Connections>(`/apps/${appId}/${environment}/connections`);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string>();
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const target = data.available.find((s) => s.appId === picked) ?? data.available[0];
  const list = service ? data.usedBy : data.uses;
  const account = (c: Connection) => <Chip tone={c.own ? 'ok' : 'warn'}>{c.own ? 'Usuario propio' : 'Cuenta principal'}</Chip>;

  return (
    <>
      <Topic id="connections" />
      {error && !adding && <Notice tone="danger">{error}</Notice>}
      <Panel title={service ? 'Quién lo usa' : 'Qué usa esta app'}>
        {list.length === 0 ? (
          <Empty title={service ? 'Todavía no lo usa nadie' : 'No está conectada a nada'}>
            {service && <span>Conéctalo desde la pestaña Conexiones de cada app.</span>}
          </Empty>
        ) : (
          <DataTable caption="Conexiones" columns={[service ? 'App' : 'Servicio', 'Variable', 'Acceso', '']}
            rows={list.map((c) => ({
              id: c.id,
              cells: [
                service ? `${c.app} · ${c.component}` : `${c.service} (${KIND_LABEL[c.kind]}) → ${c.component}`,
                <code>{c.variable}</code>, account(c),
                canEdit ? <Button onClick={() => void act(() => api('DELETE', `/connections/${c.id}`))}>Desconectar</Button> : null,
              ],
            }))} />
        )}
        {!service && canEdit && (
          data.available.length === 0
            ? <Muted>No hay bases ni servicios en este entorno. Créalos con Añadir.</Muted>
            : <div><Button intent="primary" onClick={() => setAdding(true)}>Conectar</Button></div>
        )}
      </Panel>
      {adding && target && (
        <Modal title="Conectar con una base o servicio" onClose={() => setAdding(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <SelectField name="service" label="A qué" defaultValue={target.appId} onChange={setPicked}
            options={data.available.map((s) => ({ value: s.appId, label: `${s.name} · ${s.label}` }))} />
          <Form key={target.appId} onSubmit={async (values) => {
            setBusy(true);
            const ok = await act(() => api('POST', '/connections', {
              componentId: values.componentId, environment, serviceAppId: target.appId,
              account: values.account || undefined, variable: values.variable || undefined,
            }));
            setBusy(false);
            if (ok) setAdding(false);
          }}>
            {components.length > 1 && (
              <SelectField name="componentId" label="Componente" defaultValue={components[0]!.id} options={components.map((c) => ({ value: c.id, label: c.name }))} />
            )}
            {components.length === 1 && <input type="hidden" name="componentId" value={components[0]!.id} />}
            <TextField name="variable" label="Variable que recibirá tu código" defaultValue={target.variable} />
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
