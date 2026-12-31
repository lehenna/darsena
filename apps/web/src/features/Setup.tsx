import { setupSchema } from '@deploy/contracts';
import { Button, Form, More, Muted, Narrow, Notice, Panel, SecretField, TextArea, TextField, Title } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';

export function Setup({ callbackUrl, onDone }: { callbackUrl: string; onDone: () => void }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(values: Record<string, string>) {
    const parsed = setupSchema.safeParse(values);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      return setError(`${issue.path.join('.')}: ${issue.message}`);
    }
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
      <Title>Configuración inicial</Title>
      <Muted>Conecta la GitHub App de tu organización. En la App, usa esta Callback URL: {callbackUrl}</Muted>
      <Panel>
        <Form onSubmit={submit}>
          <SecretField name="token" label="Token de arranque" hint="Aparece en los logs del servidor." required />
          <TextField name="org" label="Organización" required />
          <TextField name="appId" label="App ID" required />
          <TextField name="clientId" label="Client ID" required />
          <SecretField name="clientSecret" label="Client Secret" required />
          <TextArea name="privateKey" label="Private Key (PEM)" required />
          <More summary="Opcional: webhooks y registro de imágenes">
            <SecretField name="webhookSecret" label="Webhook secret" hint="Puedes dejarlo vacío: hoy no se usa." />
            <TextField name="registryUser" label="Usuario de GHCR" />
            <SecretField name="registryToken" label="Token de GHCR" hint="PAT clásico con read:packages, para imágenes privadas." />
          </More>
          {error && <Notice tone="danger">{error}</Notice>}
          <Button intent="primary" submit loading={busy}>Guardar y continuar</Button>
        </Form>
      </Panel>
    </Narrow>
  );
}
