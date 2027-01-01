import type { Member, RegistrySettings } from '@deploy/contracts';
import { Button, Form, Loading, Muted, Notice, PageHeader, Panel, SecretField, t, TextField } from '@deploy/ui';
import { api } from '../api.ts';
import { GitHubAppPanel } from './GitHubAppPanel.tsx';
import { PanelBackup } from './PanelBackup.tsx';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Settings({ me }: { me: Member }) {
  const { data, error, act } = useLoad<RegistrySettings>('/settings/registry');
  return (
    <>
      <PageHeader title={t(PLACES.settings.name)} term={t(PLACES.settings.term)} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Panel title={t('Image registry (GHCR)')}>
        {!data ? <Loading /> : (
          <>
            <Muted>{data.hasToken ? t('Configured for {user}.', { user: data.user ?? '' }) : t('Not configured: private images cannot be pulled and nothing can be built.')}</Muted>
            {me.role === 'super_admin' ? (
              <Form onSubmit={(values, form) => act(async () => { await api('PUT', '/settings/registry', values); form.reset(); })}>
                <TextField name="user" label={t('GitHub user')} defaultValue={data.user} required />
                <SecretField name="token" label={t('Classic token')} hint={t('read:packages and write:packages permissions')} required />
                <div><Button intent="primary" submit>{t('Save')}</Button></div>
              </Form>
            ) : <Muted>{t('Only a super admin can change it.')}</Muted>}
          </>
        )}
      </Panel>
      {me.role === 'super_admin' && <GitHubAppPanel />}
      {me.role === 'super_admin' && <PanelBackup />}
    </>
  );
}
