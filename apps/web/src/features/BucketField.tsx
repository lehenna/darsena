import type { BlobgateSummary } from '@deploy/contracts';
import { Muted, Notice, SelectField } from '@deploy/ui';
import { useLoad } from './useLoad.ts';

/** Al conectar con un Blobgate: dónde guardará sus archivos la app. */
export function BucketField({ appId, environment }: { appId: string; environment: string }) {
  const { data, error } = useLoad<BlobgateSummary>(`/apps/${appId}/${environment}/blobgate`);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return null;
  if (!data.configured) {
    return <Muted>Este Blobgate no tiene token de gestión: la app recibirá la dirección, y el espacio y su token se crean a mano. Se configura en Conexiones del propio Blobgate.</Muted>;
  }
  if (data.buckets.length === 0) return <Notice tone="warning">Ese Blobgate no tiene ningún bucket. Añade uno en su panel.</Notice>;
  return <SelectField name="bucketId" label="Bucket" defaultValue={String(data.buckets[0]!.id)} options={data.buckets.map((b) => ({ value: String(b.id), label: b.name }))}
    hint="Se creará un espacio propio para la app y su token llegará en BLOBGATE_TOKEN." />;
}
