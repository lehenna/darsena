import { Button, Form, More, Muted, Narrow, Notice, Panel, SecretField, t, Title, type Message } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';

export function Login({ hasOwner, denied }: { hasOwner: boolean; denied?: Message }) {
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | undefined>(denied ? { tone: 'danger', text: t(denied) } : undefined);

  async function claim({ token }: Record<string, string>) {
    try {
      await api('POST', '/setup/claim', { token });
      setMessage({ tone: 'success', text: t('Token accepted. You can now sign in with GitHub.') });
    } catch (e) {
      setMessage({ tone: 'danger', text: (e as Error).message });
    }
  }

  return (
    <Narrow>
      <Title>{t('Enter the harbor')}</Title>
      <Panel>
        <Muted>{hasOwner ? t('Only authorized accounts get in.') : t('The first account to sign in becomes super_admin.')}</Muted>
        <Button intent="primary" href="/api/v1/auth/github">{t('Sign in with GitHub')}</Button>
        {!hasOwner && (
          <More summary={t('Asking for the setup token?')}>
            <Form onSubmit={claim}>
              <SecretField name="token" label={t('Setup token')} required />
              <Button submit>{t('Check token')}</Button>
            </Form>
          </More>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
      </Panel>
    </Narrow>
  );
}
