import { Button, Form, More, Muted, Narrow, Notice, Panel, SecretField, Title } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';

export function Login({ hasOwner }: { hasOwner: boolean }) {
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string }>();

  async function claim({ token }: Record<string, string>) {
    try {
      await api('POST', '/setup/claim', { token });
      setMessage({ tone: 'success', text: 'Token aceptado. Ya puedes entrar con GitHub.' });
    } catch (e) {
      setMessage({ tone: 'danger', text: (e as Error).message });
    }
  }

  return (
    <Narrow>
      <Title>Entrar al puerto</Title>
      <Panel>
        <Muted>{hasOwner ? 'Solo entran las cuentas autorizadas.' : 'La primera cuenta que entre será super_admin.'}</Muted>
        <Button intent="primary" href="/api/v1/auth/github">Entrar con GitHub</Button>
        {!hasOwner && (
          <More summary="¿Pide el token de arranque?">
            <Form onSubmit={claim}>
              <SecretField name="token" label="Token de arranque" required />
              <Button submit>Validar token</Button>
            </Form>
          </More>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
      </Panel>
    </Narrow>
  );
}
