import type { PanelBackupView } from '@deploy/contracts';
import { Button, Form, Loading, Muted, Notice, Panel, Row, SecretField, TextField } from '@deploy/ui';
import { api } from '../api.ts';
import { useLoad } from './useLoad.ts';

export function PanelBackup() {
  const { data, error, act } = useLoad<PanelBackupView>('/settings/panel-backup', 5000);
  return (
    <Panel title="Respaldo del panel">
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <>
          <Muted>Copia diaria y cifrada de la base de datos y la clave maestra. Guarda la frase fuera del servidor: sin ella la copia no sirve.</Muted>
          {data.last && (
            <Notice tone={data.last.ok ? 'success' : 'danger'}>
              {data.last.ok ? 'Última copia correcta' : 'La última copia falló'}: {new Date(data.last.at).toLocaleString()}
              {!data.last.ok && ` · ${data.last.log}`}
            </Notice>
          )}
          <Form onSubmit={(v) => act(() => api('PUT', '/settings/panel-backup', { ...v, token: v.token || undefined, passphrase: v.passphrase || undefined }))}>
            <TextField name="url" label="URL de Blobgate" defaultValue={data.url ?? 'http://blobgate:2563'} required />
            <TextField name="app" label="App de Blobgate" defaultValue={data.app} required />
            <SecretField name="token" label="Token" hint={data.configured ? 'Vacío: conserva el actual' : undefined} required={!data.configured} />
            <SecretField name="passphrase" label="Frase de cifrado" hint={data.configured ? 'Vacío: conserva la actual' : 'Al menos 12 caracteres'} required={!data.configured} />
            <TextField name="prefix" label="Carpeta (opcional)" defaultValue={data.prefix} />
            <TextField name="time" label="Hora diaria (UTC)" defaultValue={data.time ?? '04:00'} required />
            <Row>
              <Button intent="primary" submit>Guardar</Button>
              {data.configured && <Button onClick={() => void act(() => api('POST', '/settings/panel-backup/run'))}>Respaldar ahora</Button>}
            </Row>
          </Form>
        </>
      )}
    </Panel>
  );
}
