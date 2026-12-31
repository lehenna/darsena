import type { AppDetail, DeploymentStatus, EnvironmentDef, EnvironmentState, Release } from '@deploy/contracts';
import { Badge, Button, DataTable, Empty, Form, Loading, Log, Modal, More, Muted, Notice, Panel, Row, SelectField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction, type PendingAction } from './ConfirmAction.tsx';
import { useLoad } from './useLoad.ts';

const STATUS = {
  building: ['Construyendo', 'accent'],
  running: ['Desplegando', 'warning'],
  succeeded: ['Correcto', 'success'],
  failed: ['Falló', 'danger'],
  rolled_back: ['Revertido', 'danger'],
} as const satisfies Record<DeploymentStatus, readonly [string, string]>;

function ReleaseForm({ appId, onPick }: { appId: string; onPick: (tag: string) => void }) {
  const { data, error } = useLoad<Release[]>(`/apps/${appId}/releases`);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <Loading />;
  if (!data.length) return <Muted>El repositorio todavía no tiene releases.</Muted>;
  return (
    <Form onSubmit={({ releaseTag }) => onPick(releaseTag!)}>
      <SelectField name="releaseTag" label="Release" defaultValue={data[0]!.tag}
        options={data.map((r) => ({ value: r.tag, label: r.prerelease ? `${r.tag} (pre)` : r.tag }))} />
      <div><Button intent="primary" submit>Continuar</Button></div>
    </Form>
  );
}

function BuildLog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useLoad<{ log: string }>(`/deployments/${id}/log`, 3000);
  return <Modal title="Registro del build" onClose={onClose}>{data ? <Log text={data.log} /> : <Loading />}</Modal>;
}

export function DeployTab({ app, environment, phrase, canDeploy, canReadLog }: {
  app: AppDetail; environment: EnvironmentDef; phrase: string; canDeploy: boolean; canReadLog: boolean;
}) {
  const base = `/apps/${app.id}/${environment.slug}`;
  const { data, error, act } = useLoad<EnvironmentState>(`${base}/state`, 4000);
  const [pending, setPending] = useState<PendingAction>();
  const [picking, setPicking] = useState(false);
  const [logOf, setLogOf] = useState<string>();

  const releases = app.components.some((c) => c.source !== 'fixed');
  const protect = environment.requiresConfirm ? phrase : undefined;
  const name = (id: string) => app.components.find((c) => c.id === id)?.name ?? id;
  const ask = (title: string, label: string, work: (confirm?: string) => Promise<unknown>) =>
    setPending({ title, label, phrase: protect, run: (confirm) => void act(() => work(confirm)) });
  const deploy = (releaseTag?: string) =>
    ask(`Desplegar ${releaseTag ?? app.slug} en ${environment.name}`, 'Desplegar', (confirm) => api('POST', `${base}/deployments`, { releaseTag, confirm }));

  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const deployButton = canDeploy && <Button intent="primary" onClick={() => (releases ? setPicking(true) : deploy())}>Desplegar</Button>;
  const [latest] = data.deployments;

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {!latest ? <Empty title={`Nada desplegado en ${environment.name}`}>{deployButton}</Empty> : (
        <Panel>
          <div className="ui-bar">
            <div>
              <strong>{data.liveRelease ? `En marcha: ${data.liveRelease}` : 'Sin versión en marcha'}</strong>
              <Muted>Último: {latest.releaseTag} · {latest.createdBy} · {new Date(latest.createdAt).toLocaleString()}</Muted>
            </div>
            <Row>
              <Badge tone={STATUS[latest.status][1]}>{STATUS[latest.status][0]}</Badge>
              {deployButton}
            </Row>
          </div>
          {latest.message && <Notice tone="danger">{latest.message}</Notice>}
          {data.components.some((c) => c.pending) && <Notice tone="warning">Hay cambios sin aplicar. Vuelve a desplegar para aplicarlos.</Notice>}
          {canReadLog && app.components.some((c) => c.source === 'build') && <div><Button onClick={() => setLogOf(latest.id)}>Ver registro del build</Button></div>}
          <DataTable caption="Servicios" columns={['Componente', 'Réplicas', '']}
            rows={data.components.map((c) => ({
              id: c.componentId,
              cells: [
                name(c.componentId),
                c.desired ? `${c.running}/${c.desired}` : '—',
                canDeploy && c.desired > 0 ? (
                  <Button onClick={() => ask(`Reiniciar ${name(c.componentId)}`, 'Reiniciar',
                    (confirm) => api('POST', `${base}/restart`, { componentId: c.componentId, confirm }))}>Reiniciar</Button>
                ) : null,
              ],
            }))} />
          <More summary="Historial y rollback">
            <DataTable caption="Historial" columns={['Release', 'Estado', 'Quién y cuándo', '']}
              rows={data.deployments.map((d) => ({
                id: d.id,
                cells: [
                  d.rollbackOf ? `${d.releaseTag} (rollback)` : d.releaseTag,
                  <Badge tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge>,
                  `${d.createdBy} · ${new Date(d.createdAt).toLocaleString()}`,
                  canDeploy && d.status === 'succeeded' ? (
                    <Button onClick={() => ask(`Volver a ${d.releaseTag}`, 'Volver',
                      (confirm) => api('POST', `/deployments/${d.id}/rollback`, { confirm }))}>Volver a esta</Button>
                  ) : null,
                ],
              }))} />
          </More>
        </Panel>
      )}
      {picking && (
        <Modal title={`Desplegar en ${environment.name}`} onClose={() => setPicking(false)}>
          <ReleaseForm appId={app.id} onPick={(tag) => { setPicking(false); deploy(tag); }} />
        </Modal>
      )}
      {pending && <ConfirmAction action={pending} onClose={() => setPending(undefined)} />}
      {logOf && <BuildLog id={logOf} onClose={() => setLogOf(undefined)} />}
    </>
  );
}
