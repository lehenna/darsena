import type { AppDetail, ClusterNode, ComponentDetail, Domain } from '@deploy/contracts';
import { Button, CheckField, Form, Loading, Modal, Muted, Notice, Panel, Row, SelectField, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { componentFrom, ComponentFields } from './ComponentFields.tsx';
import { ConfirmAction } from './ConfirmAction.tsx';
import { useLoad } from './useLoad.ts';

/** Separa "api.ejemplo.com" en subdominio y dominio registrado. */
function split(host: string, domains: Domain[]) {
  const base = domains.map((d) => d.name).filter((n) => host === n || host.endsWith(`.${n}`)).sort((a, b) => b.length - a.length)[0] ?? '';
  return { base, sub: base ? host.slice(0, -base.length).replace(/\.$/, '') : '' };
}

export function ConfigTab({ app, component, environment, canEdit, phrase, act, onDeleted }: {
  app: AppDetail; component: ComponentDetail; environment: string; canEdit: boolean; phrase: string;
  act: (work: () => Promise<unknown>) => Promise<boolean>; onDeleted: () => void;
}) {
  const domains = useLoad<Domain[]>('/domains');
  const nodes = useLoad<ClusterNode[]>('/nodes');
  const [picked, setPicked] = useState<string>();
  const [modal, setModal] = useState<'edit' | 'add' | 'delete'>();
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);
  if (!domains.data || (canEdit && !nodes.data)) return <Loading />;

  const config = component.environments[environment]!;
  const allowed = domains.data.filter((d) => d.environments.includes(environment));
  const current = split(config.domain ?? '', allowed);
  const source = { release: 'imagen de cada release', build: 'construida por el panel', fixed: `etiqueta ${component.fixedTag}` }[component.source];

  const servers = (nodes.data ?? []).map((n) => ({ value: n.hostname, label: n.hostname }));
  const chosen = picked ?? config.node ?? '';

  async function publish({ base, sub, aliases, volumeName, replicas, tailnetOnly, node, failover }: Record<string, string>) {
    const domain = base ? [sub, base].filter(Boolean).join('.') : undefined;
    setSaved(await act(() => api('PUT', `/components/${component.id}/${environment}/config`, {
      domain, replicas, tailnetOnly: tailnetOnly === 'on', node: node || undefined,
      // Sin la casilla a la vista se conserva lo guardado.
      failover: chosen ? failover === 'on' : true,
      aliases: domain ? (aliases ?? '').split(/[\s,]+/).filter(Boolean) : [],
      volumeName: volumeName?.trim() || undefined,
    })));
  }

  return (
    <>
      <Panel title="Publicación">
        {!canEdit ? <Muted>{[config.domain, ...config.aliases].filter(Boolean).join(', ') || 'Sin publicar'} · {config.replicas} réplica(s)</Muted> : (
          <Form onSubmit={publish}>
            {allowed.length === 0 && <Muted>No hay dominios habilitados para este entorno. Añádelos en Dominios.</Muted>}
            <Row>
              <TextField name="sub" label="Subdominio" hint="Vacío: el dominio tal cual" defaultValue={current.sub} />
              <SelectField name="base" label="Dominio" defaultValue={current.base}
                options={[{ value: '', label: 'Sin publicar' }, ...allowed.map((d) => ({ value: d.name, label: d.name }))]} />
              <TextField name="replicas" label="Réplicas" defaultValue={String(config.replicas)} required />
            </Row>
            <TextField name="aliases" label="Otros nombres" hint="Separados por comas, p. ej. www.ejemplo.com" defaultValue={config.aliases.join(', ')} />
            {component.volumePath && (
              <TextField name="volumeName" label="Volumen existente" defaultValue={config.volumeName}
                hint="Vacío: el panel crea uno. Escribe el nombre para reutilizar datos; antes detén el servicio que los usa." />
            )}
            <SelectField name="node" label="Servidor" defaultValue={config.node ?? ''} onChange={setPicked}
              options={[{ value: '', label: component.volumePath ? 'Donde estén los datos' : 'Cualquiera' }, ...servers]} />
            {!component.volumePath && chosen && (
              <CheckField name="failover" label="Si ese servidor cae, arrancar en otro" defaultChecked={config.failover} />
            )}
            {component.volumePath && <Muted>Tiene datos: se queda en un solo servidor y no cambia solo.</Muted>}
            <CheckField name="tailnetOnly" label="Accesible solo desde Tailscale" defaultChecked={config.tailnetOnly} />
            {saved && <Notice tone="success">Guardado. Se aplica en el próximo despliegue.</Notice>}
            <div><Button intent="primary" submit>Guardar</Button></div>
          </Form>
        )}
      </Panel>
      <Panel title="Imagen">
        <Muted>{component.image} · {source}{component.internalPort ? ` · puerto ${component.internalPort}` : ''}</Muted>
        {component.volumePath && <Muted>Datos persistentes en {component.volumePath}</Muted>}
        {canEdit && (
          <Row>
            <Button onClick={() => setModal('edit')}>Editar imagen</Button>
            <Button onClick={() => setModal('add')}>Añadir otra imagen</Button>
            <Button intent="danger" onClick={() => setModal('delete')}>Borrar app</Button>
          </Row>
        )}
        {failure && <Notice tone="danger">{failure}</Notice>}
      </Panel>
      {(modal === 'edit' || modal === 'add') && (
        <Modal title={modal === 'edit' ? `Editar ${component.name}` : 'Añadir imagen'} onClose={() => setModal(undefined)}>
          <Form onSubmit={async (values) => {
            const ok = await act(() => (modal === 'edit'
              ? api('PUT', `/components/${component.id}`, componentFrom(values, component.name))
              : api('POST', `/apps/${app.id}/components`, componentFrom(values))));
            if (ok) setModal(undefined);
          }}>
            <ComponentFields value={modal === 'edit' ? component : undefined} fixedName={modal === 'edit'} />
            <div><Button intent="primary" submit>Guardar</Button></div>
          </Form>
        </Modal>
      )}
      {modal === 'delete' && (
        <ConfirmAction onClose={() => setModal(undefined)} action={{
          title: `¿Borrar ${app.slug}?`, label: 'Borrar', phrase,
          description: 'Detiene sus servicios y borra configuración, variables y tareas. Los volúmenes de datos se conservan.',
          run: (confirm) => void api('DELETE', `/apps/${app.id}?confirm=${encodeURIComponent(confirm ?? '')}`)
            .then(onDeleted).catch((e: Error) => setFailure(e.message)),
        }} />
      )}
    </>
  );
}
