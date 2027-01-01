import type { ApiScope, ApiToken } from '@deploy/contracts';
import { Badge, Button, DataTable, Empty, Form, formatDate, IconButton, Listed, Modal, More, msg, Muted, Notice, PageHeader, SelectField, t, TextField, type Tone } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

const SCOPES: Record<ApiScope, { label: string; tone: Tone; can: string }> = {
  read: { label: msg('Read only'), tone: 'neutral', can: msg('See projects, status, logs and history.') },
  deploy: { label: msg('Deploy'), tone: 'accent', can: msg('The above, plus deploy, restart, roll back and run jobs.') },
  full: { label: msg('Full management'), tone: 'warning', can: msg('Everything you can, except members, tokens and panel settings. It amounts to controlling the server.') },
};
const EXPIRY = [{ value: '30', label: msg('30 days') }, { value: '90', label: msg('90 days') }, { value: '365', label: msg('1 year') }, { value: '0', label: msg('Never expires') }];

export function ApiTokens() {
  const { data, error, act } = useLoad<ApiToken[]>('/tokens');
  const [creating, setCreating] = useState(false);
  const [value, setValue] = useState<string>();
  const [revoking, setRevoking] = useState<ApiToken>();

  async function create(values: Record<string, string>) {
    const made = await act(async () => setValue((await api<{ value: string }>('POST', '/tokens', values)).value));
    if (made) setCreating(false);
  }

  return (
    <>
      <PageHeader title={t(PLACES.tokens.name)} term={t(PLACES.tokens.term)} subtitle={t('So another application can query or operate this panel.')}
        actions={<Button intent="primary" onClick={() => setCreating(true)}>{t('Create token')}</Button>} />
      {error && !creating && <Notice tone="danger">{error}</Notice>}
      <Listed items={data} empty={<Empty title={t('You have no tokens yet')} />}>{(items) => (
        <DataTable caption={t('API tokens')} columns={[t('Name'), t('Scope'), t('Last used'), t('Expires'), '']}
          rows={items.map((token) => ({
            id: token.id,
            cells: [
              token.name,
              <Badge tone={SCOPES[token.scope].tone}>{t(SCOPES[token.scope].label)}</Badge>,
              token.lastUsedAt ? formatDate(token.lastUsedAt) : t('Never'),
              token.expiresAt ? formatDate(token.expiresAt) : t('Never expires'),
              <IconButton icon="remove" intent="danger" label={t('Revoke {name}', { name: token.name })} onClick={() => setRevoking(token)} />,
            ],
          }))} />
      )}</Listed>
      <More summary={t('How to use it')}>
        <Muted>{t('Send the token in the header of every request to the panel API:')}</Muted>
        <code className="ui-wrap">{`curl -H "Authorization: Bearer dsn_..." ${location.origin}/api/v1/apps`}</code>
      </More>
      {creating && (
        <Modal title={t('Create token')} onClose={() => setCreating(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={create}>
            <TextField name="name" label={t('Name')} hint={t('Which application will use it.')} required />
            <SelectField name="scope" label={t('Scope')} defaultValue="read"
              options={Object.entries(SCOPES).map(([id, s]) => ({ value: id, label: t(s.label) }))} />
            {Object.entries(SCOPES).map(([id, s]) => <Muted key={id}><strong>{t(s.label)}:</strong> {t(s.can)}</Muted>)}
            <SelectField name="days" label={t('Expires in')} defaultValue="90" options={EXPIRY.map((e) => ({ value: e.value, label: t(e.label) }))} />
            <div><Button intent="primary" submit>{t('Create token')}</Button></div>
          </Form>
        </Modal>
      )}
      {value && (
        <Modal title={t('Copy the token now')} description={t('It will not be shown again.')} onClose={() => setValue(undefined)}>
          <code className="ui-wrap">{value}</code>
          <div><Button intent="primary" onClick={() => setValue(undefined)}>{t('I have saved it')}</Button></div>
        </Modal>
      )}
      {revoking && (
        <ConfirmAction onClose={() => setRevoking(undefined)} action={{
          title: t('Revoke {name}?', { name: revoking.name }), label: t('Revoke'), description: t('The application using it will lose access immediately.'),
          run: () => void act(() => api('DELETE', `/tokens/${revoking.id}`)),
        }} />
      )}
    </>
  );
}
