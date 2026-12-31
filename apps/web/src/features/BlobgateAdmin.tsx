import type { BlobgateSummary } from '@deploy/contracts';
import { Button, Chip, DataTable, Form, Loading, More, Muted, Notice, Panel, Row, SecretField, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { useLoad } from './useLoad.ts';

/** Con un token de gestión, Dársena crea en este Blobgate lo que cada app necesita. */
export function BlobgateAdmin({ appId, environment }: { appId: string; environment: string }) {
  const path = `/apps/${appId}/${environment}/blobgate`;
  const { data, error, act } = useLoad<BlobgateSummary>(path);
  const [busy, setBusy] = useState(false);

  const form = (
    <Form onSubmit={async (values, element) => {
      setBusy(true);
      if (await act(() => api('PUT', path, values))) element.reset();
      setBusy(false);
    }}>
      <TextField name="url" label="Dirección del panel de Blobgate" defaultValue={data?.url} hint="La misma que abres en el navegador. Dársena tiene que poder llegar a ella." required />
      <SecretField name="token" label="Token de gestión" hint="En Blobgate: Mi cuenta → Crear token → Gestionar (Blobgate 0.3.0 o posterior)." required />
      <div><Button intent="primary" submit loading={busy}>Guardar</Button></div>
    </Form>
  );

  const detail = () => {
    if (!data) return !error && <Loading />;
    if (!data.configured) return (
      <>
        <Muted>Sin esto, las apps conectadas solo reciben la dirección y el espacio y el token se crean a mano en Blobgate.</Muted>
        {form}
      </>
    );
    return (
      <>
        <Row>
          <Button href={data.url}>Abrir Blobgate</Button>
          <Button intent="danger" onClick={() => void act(() => api('DELETE', path))}>Olvidar token</Button>
        </Row>
        <Muted>Buckets: {data.buckets.map((b) => b.name).join(', ') || 'ninguno todavía; añádelo en Blobgate.'}</Muted>
        {data.spaces.length > 0 && (
          <DataTable caption="Espacios de Blobgate" columns={['Espacio', 'Estado']}
            rows={data.spaces.map((s) => ({ id: s.slug, cells: [s.name, <Chip tone={s.active ? 'ok' : 'warn'}>{s.active ? 'Activo' : 'Desactivado'}</Chip>] }))} />
        )}
        <More summary="Cambiar la dirección o el token">{form}</More>
      </>
    );
  };

  return (
    <Panel title="Administrar este Blobgate" status={data?.configured && <Chip tone="ok">Conectado</Chip>}>
      {error && <Notice tone="danger">{error}</Notice>}
      {detail()}
    </Panel>
  );
}
