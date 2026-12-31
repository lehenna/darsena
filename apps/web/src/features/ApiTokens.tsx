import type { ApiScope, ApiToken } from '@deploy/contracts';
import { Badge, Button, DataTable, Empty, Form, IconButton, Listed, Modal, More, Muted, Notice, PageHeader, SelectField, TextField, type Tone } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

const SCOPES: Record<ApiScope, { label: string; tone: Tone; can: string }> = {
  read: { label: 'Solo lectura', tone: 'neutral', can: 'Ver proyectos, estado, logs e historial.' },
  deploy: { label: 'Desplegar', tone: 'accent', can: 'Lo anterior, y desplegar, reiniciar, volver atrás y ejecutar tareas.' },
  full: { label: 'Gestión total', tone: 'warning', can: 'Todo lo que puedas tú, menos miembros, tokens y ajustes del panel. Equivale a controlar el servidor.' },
};
const EXPIRY = [{ value: '30', label: '30 días' }, { value: '90', label: '90 días' }, { value: '365', label: '1 año' }, { value: '0', label: 'No caduca' }];

const date = (value: string) => new Date(value).toLocaleDateString('es');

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
      <PageHeader title={PLACES.tokens.name} term={PLACES.tokens.term} subtitle="Para que otra aplicación consulte o maneje este panel."
        actions={<Button intent="primary" onClick={() => setCreating(true)}>Crear token</Button>} />
      {error && !creating && <Notice tone="danger">{error}</Notice>}
      <Listed items={data} empty={<Empty title="Todavía no tienes tokens" />}>{(items) => (
        <DataTable caption="Tokens de API" columns={['Nombre', 'Alcance', 'Último uso', 'Caduca', '']}
          rows={items.map((token) => ({
            id: token.id,
            cells: [
              token.name,
              <Badge tone={SCOPES[token.scope].tone}>{SCOPES[token.scope].label}</Badge>,
              token.lastUsedAt ? date(token.lastUsedAt) : 'Nunca',
              token.expiresAt ? date(token.expiresAt) : 'No caduca',
              <IconButton icon="remove" intent="danger" label={`Revocar ${token.name}`} onClick={() => setRevoking(token)} />,
            ],
          }))} />
      )}</Listed>
      <More summary="Cómo se usa">
        <Muted>Envía el token en la cabecera de cada petición a la API del panel:</Muted>
        <code className="ui-wrap">{`curl -H "Authorization: Bearer dsn_..." ${location.origin}/api/v1/apps`}</code>
      </More>
      {creating && (
        <Modal title="Crear token" onClose={() => setCreating(false)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={create}>
            <TextField name="name" label="Nombre" hint="Qué aplicación lo va a usar." required />
            <SelectField name="scope" label="Alcance" defaultValue="read"
              options={Object.entries(SCOPES).map(([id, s]) => ({ value: id, label: s.label }))} />
            {Object.values(SCOPES).map((s) => <Muted key={s.label}><strong>{s.label}:</strong> {s.can}</Muted>)}
            <SelectField name="days" label="Caduca en" defaultValue="90" options={EXPIRY} />
            <div><Button intent="primary" submit>Crear token</Button></div>
          </Form>
        </Modal>
      )}
      {value && (
        <Modal title="Copia el token ahora" description="No se volverá a mostrar." onClose={() => setValue(undefined)}>
          <code className="ui-wrap">{value}</code>
          <div><Button intent="primary" onClick={() => setValue(undefined)}>Ya lo he guardado</Button></div>
        </Modal>
      )}
      {revoking && (
        <ConfirmAction onClose={() => setRevoking(undefined)} action={{
          title: `¿Revocar ${revoking.name}?`, label: 'Revocar', description: 'La aplicación que lo use dejará de tener acceso al momento.',
          run: () => void act(() => api('DELETE', `/tokens/${revoking.id}`)),
        }} />
      )}
    </>
  );
}
