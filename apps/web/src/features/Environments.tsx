import type { EnvironmentDef } from '@deploy/contracts';
import { Badge, Button, CheckField, DataTable, Form, IconButton, Loading, Modal, Notice, PageHeader, Row, SelectField, TextField } from '@deploy/ui';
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
      <PageHeader title={PLACES.environments.name} term={PLACES.environments.term} subtitle="Cada app tiene variables, dominios y despliegues propios en cada entorno."
        actions={<Button intent="primary" onClick={() => setEditing('new')}>Nuevo entorno</Button>} />
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <DataTable caption="Entornos" columns={['Nombre', 'Identificador', 'Protección', '']}
          rows={data.map((e) => ({
            id: e.id,
            cells: [
              e.name, e.slug,
              <Row>
                {e.requiresConfirm && <Badge tone="warning">Pide confirmación</Badge>}
                {e.deployRole === 'admin' && <Badge tone="accent">Solo admin despliega</Badge>}
                {e.requireChecks && <Badge tone="success">Exige CI</Badge>}
                {!e.requiresConfirm && !e.requireChecks && e.deployRole === 'deployer' && <Badge>Sin restricciones</Badge>}
              </Row>,
              <Row>
                <Button onClick={() => setEditing(e)}>Editar</Button>
                {data.length > 1 && <IconButton icon="remove" intent="danger" label={`Borrar ${e.name}`} onClick={() => setRemoving(e)} />}
              </Row>,
            ],
          }))} />
      )}
      {editing && (
        <Modal title={current ? current.name : 'Nuevo entorno'} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            <TextField name="name" label="Nombre" defaultValue={current?.name} required />
            {!current && <TextField name="slug" label="Identificador" hint="Minúsculas y guiones; no se puede cambiar" required />}
            <SelectField name="deployRole" label="Quién puede desplegar" defaultValue={current?.deployRole ?? 'deployer'}
              options={[{ value: 'deployer', label: 'Deployers y administradores' }, { value: 'admin', label: 'Solo administradores' }]} />
            <CheckField name="requiresConfirm" label="Pedir confirmación escrita (recomendado en producción)" defaultChecked={current?.requiresConfirm} />
            <CheckField name="requireChecks" label="Desplegar solo commits con el CI en verde" defaultChecked={current?.requireChecks} />
            <div><Button intent="primary" submit>Guardar</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: `¿Borrar ${removing.name}?`, label: 'Borrar entorno', phrase: removing.slug,
          description: 'Detiene sus servicios y borra su configuración, variables, historial y tareas. Los volúmenes de datos se conservan.',
          run: (confirm) => void act(() => api('DELETE', `/environments/${removing.id}?confirm=${encodeURIComponent(confirm ?? '')}`)),
        }} />
      )}
    </>
  );
}
