import type { AppDetail, DeploymentStatus, DeploymentSummary, EnvironmentDef, EnvironmentState, Release } from '@deploy/contracts';
import { Badge, Button, DataTable, Empty, Form, formatDateTime, Loading, Modal, More, msg, Muted, Notice, Panel, SelectField, t } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction, type PendingAction } from './ConfirmAction.tsx';
import { DeployLog } from './DeployLog.tsx';
import { useLoad } from './useLoad.ts';

const STATUS = {
  building: [msg('Building'), 'accent'],
  running: [msg('Deploying'), 'warning'],
  succeeded: [msg('Succeeded'), 'success'],
  failed: [msg('Failed'), 'danger'],
  rolled_back: [msg('Rolled back'), 'danger'],
} as const;

/** Apps with fixed images have no release: their tag is empty. */
function currentVersion(release: string | undefined) {
  if (release === undefined) return t('No version running');
  return release ? t('Current version: {release}', { release }) : t('Running');
}

function latestDeployment({ status, releaseTag }: DeploymentSummary) {
  if (status === 'building' || status === 'running') {
    return releaseTag ? t('Deploying {release}', { release: releaseTag }) : t('Deploying');
  }
  return releaseTag ? t('Last deploy: {release}', { release: releaseTag }) : t('Last deploy');
}

function ReleaseForm({ appId, onPick }: { appId: string; onPick: (tag: string) => void }) {
  const { data, error } = useLoad<Release[]>(`/apps/${appId}/releases`);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <Loading />;
  if (!data.length) return <Muted>{t('The repository has no releases yet.')}</Muted>;
  return (
    <Form onSubmit={({ releaseTag }) => onPick(releaseTag!)}>
      <SelectField name="releaseTag" label="Release" defaultValue={data[0]!.tag}
        options={data.map((r) => ({ value: r.tag, label: r.prerelease ? `${r.tag} (pre)` : r.tag }))} />
      <div><Button intent="primary" submit>{t('Continue')}</Button></div>
    </Form>
  );
}

export function DeployTab({ app, environment, phrase, canDeploy, canReadLog }: {
  app: AppDetail; environment: EnvironmentDef; phrase: string; canDeploy: boolean; canReadLog: boolean;
}) {
  const base = `/apps/${app.id}/${environment.slug}`;
  const { data, error, act } = useLoad<EnvironmentState>(`${base}/state`, 4000);
  const [pending, setPending] = useState<PendingAction>();
  const [picking, setPicking] = useState(false);
  const [logOf, setLogOf] = useState<string>();

  const releases = !!app.composeFile || app.components.some((c) => c.source !== 'fixed');
  const protect = environment.requiresConfirm ? phrase : undefined;
  const name = (id: string) => app.components.find((c) => c.id === id)?.name ?? id;
  const ask = (title: string, label: string, work: (confirm?: string) => Promise<unknown>) =>
    setPending({ title, label, phrase: protect, run: (confirm) => void act(() => work(confirm)) });
  const deploy = (releaseTag?: string) =>
    ask(t('Deploy {name} to {environment}', { name: releaseTag ?? app.slug, environment: environment.name }), t('Deploy'), (confirm) => api('POST', `${base}/deployments`, { releaseTag, confirm }));

  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;
  const deployButton = canDeploy && <Button intent="primary" onClick={() => (releases ? setPicking(true) : deploy())}>{t('Deploy')}</Button>;
  const [latest] = data.deployments;

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {!latest ? <Empty title={t('Nothing deployed to {environment}', { environment: environment.name })}>{deployButton}</Empty> : (
        <Panel>
          <div className="ui-bar">
            <div>
              <div className="ui-titled">
                <strong>{currentVersion(data.liveRelease)}</strong>
              </div>
              <div className="ui-titled">
                <Muted>{latestDeployment(latest)} · {latest.createdBy} · {formatDateTime(latest.createdAt)}</Muted>
                <Badge tone={STATUS[latest.status][1]}>{t(STATUS[latest.status][0])}</Badge>
              </div>
            </div>
            {deployButton}
          </div>
          {latest.message && <Notice tone="danger">{t(latest.message)}</Notice>}
          {data.components.some((c) => c.pending) && <Notice tone="warning">{t('There are unapplied changes. Deploy again to apply them.')}</Notice>}
          {canReadLog && (latest.status === 'building' || latest.status === 'running'
            ? <DeployLog key={latest.id} id={latest.id} />
            : <div><Button onClick={() => setLogOf(latest.id)}>{t('See the steps')}</Button></div>)}
          <DataTable caption={t('Services')} columns={[t('Component'), t('Replicas'), '']}
            rows={data.components.map((c) => ({
              id: c.componentId,
              cells: [
                name(c.componentId),
                c.desired ? `${c.running}/${c.desired}` : '—',
                canDeploy && c.desired > 0 ? (
                  <Button onClick={() => ask(t('Restart {name}', { name: name(c.componentId) }), t('Restart'),
                    (confirm) => api('POST', `${base}/restart`, { componentId: c.componentId, confirm }))}>{t('Restart')}</Button>
                ) : null,
              ],
            }))} />
          <More summary={t('History and rollback')}>
            <DataTable caption={t('History')} columns={[t('Release'), t('Status'), t('Who and when'), '', '']}
              rows={data.deployments.map((d) => ({
                id: d.id,
                cells: [
                  d.rollbackOf ? `${d.releaseTag} (rollback)` : d.releaseTag,
                  <Badge tone={STATUS[d.status][1]}>{t(STATUS[d.status][0])}</Badge>,
                  `${d.createdBy} · ${formatDateTime(d.createdAt)}`,
                  canReadLog ? <Button onClick={() => setLogOf(d.id)}>{t('Steps')}</Button> : null,
                  canDeploy && d.status === 'succeeded' ? (
                    <Button onClick={() => ask(t('Roll back to {release}', { release: d.releaseTag }), t('Roll back'),
                      (confirm) => api('POST', `/deployments/${d.id}/rollback`, { confirm }))}>{t('Roll back to this one')}</Button>
                  ) : null,
                ],
              }))} />
          </More>
        </Panel>
      )}
      {picking && (
        <Modal title={t('Deploy to {environment}', { environment: environment.name })} onClose={() => setPicking(false)}>
          <ReleaseForm appId={app.id} onPick={(tag) => { setPicking(false); deploy(tag); }} />
        </Modal>
      )}
      {pending && <ConfirmAction action={pending} onClose={() => setPending(undefined)} />}
      {logOf && <Modal title={t('Deployment steps')} onClose={() => setLogOf(undefined)}><DeployLog id={logOf} /></Modal>}
    </>
  );
}
