import type { ComponentDetail, EnvList, EnvVariable } from '@deploy/contracts';
import { Badge, Button, CheckField, DataTable, Empty, Form, IconButton, Loading, Modal, Muted, Notice, Row, SecretField, TextArea, TextField } from '@deploy/ui';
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
    // Vacío al editar una secreta significa "no tocar el valor".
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
      <Button intent="primary" onClick={() => setOpen('new')}>Añadir variable</Button>
      <Button onClick={() => setOpen('import')}>Importar .env</Button>
    </Row>
  );

  return (
    <>
      {error && !open && <Notice tone="danger">{error}</Notice>}
      {data.variables.length === 0 ? <Empty title="Sin variables en este entorno">{buttons}</Empty> : (
        <>
          {buttons}
          <DataTable caption="Variables" columns={['Clave', 'Valor', 'Tipo', '']}
            rows={data.variables.map((v) => ({
              id: v.key,
              cells: [
                v.key,
                v.secret ? '••••••••' : v.value,
                <Row>
                  <Badge tone={v.secret ? 'warning' : 'neutral'}>{v.secret ? 'Secreta' : 'Común'}</Badge>
                  {v.build && <Badge tone="accent">Build</Badge>}
                </Row>,
                canEdit ? (
                  <Row>
                    <Button onClick={() => setOpen(v)}>Editar</Button>
                    <IconButton icon="remove" intent="danger" label={`Borrar ${v.key}`} onClick={() => setRemoving(v.key)} />
                  </Row>
                ) : null,
              ],
            }))} />
          <Muted>Guardar no reinicia nada: los cambios se aplican en el próximo despliegue.</Muted>
        </>
      )}
      {(open === 'new' || editing) && (
        <Modal title={editing ? editing.key : 'Nueva variable'} onClose={() => setOpen(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            {!editing && <TextField name="key" label="Clave" required />}
            {editing?.secret
              ? <SecretField name="value" label="Nuevo valor" hint="Vacío: conserva el actual" />
              : <TextField name="value" label="Valor" defaultValue={editing?.value} />}
            <CheckField name="secret" label="Secreta: nadie podrá volver a leerla" defaultChecked={editing?.secret} />
            {builds && <CheckField name="build" label="Se usa al construir la imagen (no puede ser secreta)" defaultChecked={editing?.build} />}
            <div><Button intent="primary" submit>Guardar</Button></div>
          </Form>
        </Modal>
      )}
      {open === 'import' && (
        <Modal title="Importar .env" onClose={() => setOpen(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={paste}>
            <TextArea name="dotenv" label="Contenido" hint="CLAVE=valor, una por línea" />
            <CheckField name="secret" label="Guardar todas como secretas" defaultChecked />
            <div><Button intent="primary" submit>Importar</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)}
          action={{ title: `¿Borrar ${removing}?`, label: 'Borrar', description: 'Se quitará de este entorno.', run: () => void patch({ remove: [removing] }) }} />
      )}
    </>
  );
}
