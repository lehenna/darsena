import { describeIssue, setupSchema } from '@deploy/contracts';
import { Button, Form, More, Muted, Narrow, Notice, Panel, SecretField, t, TextField, Title } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { GitHubAppFields } from './GitHubAppFields.tsx';

export function Setup({ callbackUrl, onDone }: { callbackUrl: string; onDone: () => void }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(values: Record<string, string>) {
    const parsed = setupSchema.safeParse(values);
    if (!parsed.success) return setError(t(describeIssue(parsed.error.issues[0]!)));
    setBusy(true);
    setError(undefined);
    try {
      await api('POST', '/setup', values);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Narrow>
      <Title>{t('Initial setup')}</Title>
      <Muted>{t("Connect your organization's GitHub App. In the App, use this Callback URL: {url}", { url: callbackUrl })}</Muted>
      <Panel>
        <Form onSubmit={submit}>
          <SecretField name="token" label={t('Setup token')} hint={t('It appears in the server logs.')} required />
          <GitHubAppFields />
          <More summary={t('Optional: webhooks and image registry')}>
            <SecretField name="webhookSecret" label="Webhook secret" hint={t('You can leave it empty: it is not used today.')} />
            <TextField name="registryUser" label={t('GHCR user')} />
            <SecretField name="registryToken" label={t('GHCR token')} hint={t('Classic PAT with read:packages and write:packages, to pull private images and publish the ones built.')} />
          </More>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button intent="primary" submit loading={busy}>{t('Save and continue')}</Button>
        </Form>
      </Panel>
    </Narrow>
  );
}
