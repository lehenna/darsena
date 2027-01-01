import type { BlobgateSummary } from '@deploy/contracts';
import { Muted, Notice, SelectField, t } from '@deploy/ui';
import { useLoad } from './useLoad.ts';

/** When connecting to a Blobgate: where the app will store its files. */
export function BucketField({ appId, environment }: { appId: string; environment: string }) {
  const { data, error } = useLoad<BlobgateSummary>(`/apps/${appId}/${environment}/blobgate`);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return null;
  if (!data.configured) {
    return <Muted>{t("This Blobgate has no management token: the app will receive the address, and the space and its token are created by hand. It is set up in the Blobgate's own Connections.")}</Muted>;
  }
  if (data.buckets.length === 0) return <Notice tone="warning">{t('That Blobgate has no bucket. Add one in its panel.')}</Notice>;
  return <SelectField name="bucketId" label="Bucket" defaultValue={String(data.buckets[0]!.id)} options={data.buckets.map((b) => ({ value: String(b.id), label: b.name }))}
    hint={t('A dedicated space will be created for the app and its token will arrive in BLOBGATE_TOKEN.')} />;
}
