import type { AppDetail, ClusterNode, ComponentDetail, Domain } from '@deploy/contracts';
import { Button, CheckField, Form, Loading, Modal, Muted, Notice, Panel, Row, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { componentFrom, ComponentFields } from './ComponentFields.tsx';
import { ConfirmAction } from './ConfirmAction.tsx';
import { useLoad } from './useLoad.ts';

/** Splits "api.example.com" into subdomain and registered domain. */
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
  const source = {
    release: t('image from each release'),
    build: t('built by the panel'),
    fixed: t('tag {tag}', { tag: component.fixedTag ?? '' }),
  }[component.source];

  const servers = (nodes.data ?? []).map((n) => ({ value: n.hostname, label: n.hostname }));
  const chosen = picked ?? config.node ?? '';

  async function publish({ base, sub, aliases, volumeName, replicas, tailnetOnly, node, failover }: Record<string, string>) {
    const domain = base ? [sub, base].filter(Boolean).join('.') : undefined;
    setSaved(await act(() => api('PUT', `/components/${component.id}/${environment}/config`, {
      domain, replicas, tailnetOnly: tailnetOnly === 'on', node: node || undefined,
      // Without the checkbox in view, the saved value is kept.
      failover: chosen ? failover === 'on' : true,
      aliases: domain ? (aliases ?? '').split(/[\s,]+/).filter(Boolean) : [],
      volumeName: volumeName?.trim() || undefined,
    })));
  }

  return (
    <>
      <Panel title={t('Publishing')}>
        {!canEdit ? <Muted>{[config.domain, ...config.aliases].filter(Boolean).join(', ') || t('Not published')} · {t('{count} replica(s)', { count: config.replicas })}</Muted> : (
          <Form onSubmit={publish}>
            {allowed.length === 0 && <Muted>{t('No domains are enabled for this environment. Add them in Domains.')}</Muted>}
            <Row>
              <TextField name="sub" label={t('Subdomain')} hint={t('Empty: the domain as is')} defaultValue={current.sub} />
              <SelectField name="base" label={t('Domain')} defaultValue={current.base}
                options={[{ value: '', label: t('Not published') }, ...allowed.map((d) => ({ value: d.name, label: d.name }))]} />
              <TextField name="replicas" label={t('Replicas')} defaultValue={String(config.replicas)} required />
            </Row>
            <TextField name="aliases" label={t('Other names')} hint={t('Comma-separated, e.g. www.example.com')} defaultValue={config.aliases.join(', ')} />
            {component.volumePath && (
              <TextField name="volumeName" label={t('Existing volume')} defaultValue={config.volumeName}
                hint={t('Empty: the panel creates one. Type the name to reuse data; stop the service using it first.')} />
            )}
            <SelectField name="node" label={t('Server')} defaultValue={config.node ?? ''} onChange={setPicked}
              options={[{ value: '', label: component.volumePath ? t('Where the data is') : t('Any') }, ...servers]} />
            {!component.volumePath && chosen && (
              <CheckField name="failover" label={t('If that server goes down, start on another')} defaultChecked={config.failover} />
            )}
            {component.volumePath && <Muted>{t('It holds data: it stays on a single server and does not move by itself.')}</Muted>}
            <CheckField name="tailnetOnly" label={t('Reachable only from Tailscale')} defaultChecked={config.tailnetOnly} />
            {saved && <Notice tone="success">{t('Saved. It applies on the next deployment.')}</Notice>}
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
        )}
      </Panel>
      <Panel title={t('Image')}>
        <Muted>{component.image} · {source}{component.internalPort ? ` · ${t('port {port}', { port: component.internalPort })}` : ''}</Muted>
        {component.volumePath && <Muted>{t('Persistent data in {path}', { path: component.volumePath })}</Muted>}
        {app.composeFile && <Muted>{t('The components come from {file}. Every deployment reads it again: change them in the repository.', { file: app.composeFile })}</Muted>}
        {canEdit && (
          <Row>
            {!app.composeFile && <Button onClick={() => setModal('edit')}>{t('Edit image')}</Button>}
            {!app.composeFile && <Button onClick={() => setModal('add')}>{t('Add another image')}</Button>}
            <Button intent="danger" onClick={() => setModal('delete')}>{t('Delete app')}</Button>
          </Row>
        )}
        {failure && <Notice tone="danger">{failure}</Notice>}
      </Panel>
      {(modal === 'edit' || modal === 'add') && (
        <Modal title={modal === 'edit' ? t('Edit {name}', { name: component.name }) : t('Add image')} onClose={() => setModal(undefined)}>
          <Form onSubmit={async (values) => {
            const ok = await act(() => (modal === 'edit'
              ? api('PUT', `/components/${component.id}`, componentFrom(values, component.name, component))
              : api('POST', `/apps/${app.id}/components`, componentFrom(values))));
            if (ok) setModal(undefined);
          }}>
            <ComponentFields value={modal === 'edit' ? component : undefined} fixedName={modal === 'edit'} />
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
        </Modal>
      )}
      {modal === 'delete' && (
        <ConfirmAction onClose={() => setModal(undefined)} action={{
          title: t('Delete {name}?', { name: app.slug }), label: t('Delete'), phrase,
          description: t('It stops its services and deletes configuration, variables and jobs. Data volumes are kept.'),
          run: (confirm) => void api('DELETE', `/apps/${app.id}?confirm=${encodeURIComponent(confirm ?? '')}`)
            .then(onDeleted).catch((e: Error) => setFailure(e.message)),
        }} />
      )}
    </>
  );
}
