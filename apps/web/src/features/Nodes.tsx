import type { ClusterNode, Member } from '@deploy/contracts';
import { Button, Chip, DataTable, Loading, Muted, Notice, PageHeader, Row } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { Topic } from './help.tsx';
import { useLoad } from './useLoad.ts';

export function Nodes({ me }: { me: Member }) {
  const { data, error, act } = useLoad<ClusterNode[]>('/nodes');
  const [target, setTarget] = useState<ClusterNode>();
  const [command, setCommand] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const owner = me.role === 'super_admin';
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;

  const state = (n: ClusterNode) => {
    if (!n.ready) return <Chip tone="bad">Sin respuesta</Chip>;
    if (n.availability === 'drain') return <Chip tone="warn">Vaciado</Chip>;
    return <Chip tone="ok">Activo</Chip>;
  };
  const action = (n: ClusterNode) => {
    if (!owner || n.local) return null;
    if (!n.ready) return <Button intent="danger" onClick={() => void act(() => api('DELETE', `/nodes/${n.id}`))}>Quitar</Button>;
    return n.availability === 'drain'
      ? <Button onClick={() => void act(() => api('PUT', `/nodes/${n.id}`, { availability: 'active' }))}>Activar</Button>
      : <Button onClick={() => setTarget(n)}>Vaciar</Button>;
  };

  return (
    <>
      <PageHeader title={PLACES.nodes.name} term={PLACES.nodes.term} subtitle="Las máquinas donde corren tus apps." />
      <Topic id="nodes" />
      {error && <Notice tone="danger">{error}</Notice>}
      <DataTable caption="Servidores" columns={['Nombre', 'IP', 'Recursos', 'Estado', '']}
        rows={data.map((n) => ({
          id: n.id,
          cells: [
            n.local ? `${n.hostname} (panel)` : n.hostname, n.address,
            `${n.cpus} CPU · ${Math.round(n.memoryBytes / 2 ** 30)} GB`, state(n), <Row>{action(n)}</Row>,
          ],
        }))} />
      {owner && (
        <Row>
          <Button onClick={() => void api<{ command: string }>('POST', '/nodes/join').then((r) => setCommand(r.command)).catch((e: Error) => setFailure(e.message))}>
            Añadir servidor
          </Button>
        </Row>
      )}
      {failure && <Notice tone="danger">{failure}</Notice>}
      {command && (
        <>
          <Muted>En el servidor nuevo, con Docker y Tailscale instalados, ejecuta:</Muted>
          <code style={{ overflowWrap: 'anywhere' }}>{command}</code>
          <Muted>El token permite unir servidores al clúster: no lo compartas.</Muted>
        </>
      )}
      {target && (
        <ConfirmAction onClose={() => setTarget(undefined)} action={{
          title: `¿Vaciar ${target.hostname}?`, label: 'Vaciar', phrase: target.hostname,
          description: 'Sus servicios sin datos pasan a otros servidores. Las bases de datos y todo lo que tenga volumen queda detenido hasta que lo actives.',
          run: () => void act(() => api('PUT', `/nodes/${target.id}`, { availability: 'drain' })),
        }} />
      )}
    </>
  );
}
