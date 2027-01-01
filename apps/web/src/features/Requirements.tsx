import type { RequirementStatus } from '@deploy/contracts';
import { Button, Chip, Form, Muted, Notice, Panel, Row, SelectField, t } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { useLoad } from './useLoad.ts';

/** The databases the compose file declares, and which service of the project stands for each. */
export function Requirements({ appId, environment, canEdit, onChanged }: { appId: string; environment: string; canEdit: boolean; onChanged: () => void }) {
  const base = `/apps/${appId}/${environment}/requirements`;
  const { data, error, act } = useLoad<RequirementStatus[]>(base, 5000);
  const [busy, setBusy] = useState<string>();
  if (!data?.length) return error ? <Notice tone="danger">{error}</Notice> : null;

  async function run(service: string, work: () => Promise<unknown>) {
    setBusy(service);
    if (await act(work)) onChanged();
    setBusy(undefined);
  }

  return (
    <Panel title={t('What the compose file needs')}>
      {error && <Notice tone="danger">{error}</Notice>}
      {data.map((r) => (
        <div key={r.service}>
          <div className="ui-bar">
            <strong>{r.service} · {r.label}</strong>
            <Chip tone={r.status === 'ready' ? 'ok' : 'warn'}>{r.status === 'ready' ? t('Connected') : t('Not connected')}</Chip>
          </div>
          <Muted>{t('Used by {list}', { list: r.components.join(', ') })}</Muted>
          {r.otherVersion && <Notice tone="warning">{t('The existing service runs version {version}, not the one the repository asks for.', { version: r.otherVersion })}</Notice>}
          {canEdit && r.status === 'missing' && (
            <Row>
              <Button loading={busy === r.service} onClick={() => void run(r.service, () =>
                api('POST', `/projects/${r.projectId}/services`, { kind: r.kind, slug: r.service, version: r.version, environment }))}>
                {t('Create {name}', { name: `${r.label} ${r.version}` })}
              </Button>
            </Row>
          )}
          {canEdit && r.status === 'available' && (
            <Form onSubmit={({ account }) => void run(r.service, () => api('POST', `${base}/${r.service}`, { account }))}>
              <SelectField name="account" label={t('Access')} defaultValue="own" options={[
                { value: 'own', label: t('Own user and database (recommended)') },
                { value: 'admin', label: t('Main account: for data that already existed') },
              ]} />
              <div><Button intent="primary" submit loading={busy === r.service}>{t('Connect')}</Button></div>
            </Form>
          )}
        </div>
      ))}
    </Panel>
  );
}
