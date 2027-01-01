import type { ClusterNode, Member } from '@deploy/contracts';
import { Button, Chip, DataTable, Loading, Muted, Notice, PageHeader, Row, t } from '@deploy/ui';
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
    if (!n.ready) return <Chip tone="bad">{t('Not responding')}</Chip>;
    if (n.availability === 'drain') return <Chip tone="warn">{t('Drained')}</Chip>;
    return <Chip tone="ok">{t('Active')}</Chip>;
  };
  const action = (n: ClusterNode) => {
    if (!owner || n.local) return null;
    if (!n.ready) return <Button intent="danger" onClick={() => void act(() => api('DELETE', `/nodes/${n.id}`))}>{t('Remove')}</Button>;
    return n.availability === 'drain'
      ? <Button onClick={() => void act(() => api('PUT', `/nodes/${n.id}`, { availability: 'active' }))}>{t('Activate')}</Button>
      : <Button onClick={() => setTarget(n)}>{t('Drain')}</Button>;
  };

  return (
    <>
      <PageHeader title={t(PLACES.nodes.name)} term={t(PLACES.nodes.term)} subtitle={t('The machines where your apps run.')} />
      <Topic id="nodes" />
      {error && <Notice tone="danger">{error}</Notice>}
      <DataTable caption={t('Servers')} columns={[t('Name'), 'IP', t('Resources'), t('Status'), '']}
        rows={data.map((n) => ({
          id: n.id,
          cells: [
            n.local ? `${n.hostname} (${t('panel')})` : n.hostname, n.address,
            `${n.cpus} CPU · ${Math.round(n.memoryBytes / 2 ** 30)} GB`, state(n), <Row>{action(n)}</Row>,
          ],
        }))} />
      {owner && (
        <Row>
          <Button onClick={() => void api<{ command: string }>('POST', '/nodes/join').then((r) => setCommand(r.command)).catch((e: Error) => setFailure(e.message))}>
            {t('Add server')}
          </Button>
        </Row>
      )}
      {failure && <Notice tone="danger">{failure}</Notice>}
      {command && (
        <>
          <Muted>{t('On the new server, with Docker and Tailscale installed, run:')}</Muted>
          <code style={{ overflowWrap: 'anywhere' }}>{command}</code>
          <Muted>{t('The token lets servers join the cluster: do not share it.')}</Muted>
        </>
      )}
      {target && (
        <ConfirmAction onClose={() => setTarget(undefined)} action={{
          title: t('Drain {name}?', { name: target.hostname }), label: t('Drain'), phrase: target.hostname,
          description: t('Its services without data move to other servers. Databases and anything with a volume stay stopped until you activate it.'),
          run: () => void act(() => api('PUT', `/nodes/${target.id}`, { availability: 'drain' })),
        }} />
      )}
    </>
  );
}
