import type { BlobgateSummary } from '@deploy/contracts';
import { Button, Chip, DataTable, Form, Loading, More, Muted, Notice, Panel, Row, SecretField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { useLoad } from './useLoad.ts';

/** With a management token, Dársena creates in this Blobgate what each app needs. */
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
      <TextField name="url" label={t('Blobgate panel address')} defaultValue={data?.url} hint={t('The same one you open in the browser. Dársena must be able to reach it.')} required />
      <SecretField name="token" label={t('Management token')} hint={t('In Blobgate: My account → Create token → Manage (Blobgate 0.3.0 or later).')} required />
      <div><Button intent="primary" submit loading={busy}>{t('Save')}</Button></div>
    </Form>
  );

  const detail = () => {
    if (!data) return !error && <Loading />;
    if (!data.configured) return (
      <>
        <Muted>{t('Without this, connected apps only receive the address, and the space and token are created by hand in Blobgate.')}</Muted>
        {form}
      </>
    );
    return (
      <>
        <Row>
          <Button href={data.url}>{t('Open Blobgate')}</Button>
          <Button intent="danger" onClick={() => void act(() => api('DELETE', path))}>{t('Forget token')}</Button>
        </Row>
        <Muted>{t('Buckets:')} {data.buckets.map((b) => b.name).join(', ') || t('none yet; add one in Blobgate.')}</Muted>
        {data.spaces.length > 0 && (
          <DataTable caption={t('Blobgate spaces')} columns={[t('Space'), t('Status')]}
            rows={data.spaces.map((s) => ({ id: s.slug, cells: [s.name, <Chip tone={s.active ? 'ok' : 'warn'}>{s.active ? t('Active') : t('Disabled')}</Chip>] }))} />
        )}
        <More summary={t('Change the address or the token')}>{form}</More>
      </>
    );
  };

  return (
    <Panel title={t('Manage this Blobgate')} status={data?.configured && <Chip tone="ok">{t('Connected')}</Chip>}>
      {error && <Notice tone="danger">{error}</Notice>}
      {detail()}
    </Panel>
  );
}
