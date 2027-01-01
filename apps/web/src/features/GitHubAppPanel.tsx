import { describeIssue, githubAppSchema, type GitHubAppSettings } from '@deploy/contracts';
import { Button, Form, Loading, Modal, Muted, Notice, Panel, t } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { GitHubAppFields } from './GitHubAppFields.tsx';
import { useLoad } from './useLoad.ts';

export function GitHubAppPanel() {
  const { data, error, act } = useLoad<GitHubAppSettings>('/settings/github');
  const [changing, setChanging] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function change(values: Record<string, string>) {
    const parsed = githubAppSchema.safeParse(values);
    if (!parsed.success) return setFailure(t(describeIssue(parsed.error.issues[0]!)));
    setBusy(true);
    setFailure(undefined);
    try {
      await api('PUT', '/settings/github', values);
      setChanging(false);
      await act(async () => {});
    } catch (e) {
      setFailure((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <Panel title="GitHub App">
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <>
          <Muted>{t('App ID {id}, owned by {owner}.', { id: data.appId, owner: data.org })}</Muted>
          <div><Button onClick={() => { setFailure(undefined); setChanging(true); }}>{t('Change GitHub App')}</Button></div>
        </>
      )}
      {changing && (
        <Modal title={t('Change GitHub App')} onClose={() => setChanging(false)}>
          <Notice tone="warning">{t('Install the new App on the repositories you already use, or they cannot be deployed. Its Callback URL must be this panel\'s.')}</Notice>
          <Muted>{t('Callback URL: {url}', { url: `${location.origin}/api/v1/auth/github/callback` })}</Muted>
          <Form onSubmit={change}>
            <GitHubAppFields current={data} />
            {failure && <Notice tone="danger">{failure}</Notice>}
            <div><Button intent="primary" submit loading={busy}>{t('Change')}</Button></div>
          </Form>
        </Modal>
      )}
    </Panel>
  );
}
