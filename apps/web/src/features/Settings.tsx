import type { Member, RegistrySettings } from '@deploy/contracts';
import { Button, Form, Loading, Muted, Notice, PageHeader, Panel, SecretField, TextField } from '@deploy/ui';
import { api } from '../api.ts';
import { PanelBackup } from './PanelBackup.tsx';
import { PLACES } from './glossary.ts';
import { useLoad } from './useLoad.ts';

export function Settings({ me }: { me: Member }) {
  const { data, error, act } = useLoad<RegistrySettings>('/settings/registry');
  return (
    <>
      <PageHeader title={PLACES.settings.name} term={PLACES.settings.term} />
      {error && <Notice tone="danger">{error}</Notice>}
      <Panel title="Registro de imágenes (GHCR)">
        {!data ? <Loading /> : (
          <>
            <Muted>{data.hasToken ? `Configurado para ${data.user}.` : 'Sin configurar: no se pueden descargar imágenes privadas ni construir.'}</Muted>
            {me.role === 'super_admin' ? (
              <Form onSubmit={(values, form) => act(async () => { await api('PUT', '/settings/registry', values); form.reset(); })}>
                <TextField name="user" label="Usuario de GitHub" defaultValue={data.user} required />
                <SecretField name="token" label="Token clásico" hint="Permisos read:packages y write:packages" required />
                <div><Button intent="primary" submit>Guardar</Button></div>
              </Form>
            ) : <Muted>Solo un super admin puede cambiarlo.</Muted>}
          </>
        )}
      </Panel>
      {me.role === 'super_admin' && <PanelBackup />}
    </>
  );
}
