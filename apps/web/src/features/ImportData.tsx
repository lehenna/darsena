import type { ImportResult } from '@deploy/contracts';
import { Button, FileField, Form, Log, Muted, Notice, Panel, t } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { useLoad } from './useLoad.ts';

interface Kind { kind: string; imports: boolean }

/** Loads a dump made elsewhere into a database of the panel. */
export function ImportData({ appId, kind, environment, phrase }: { appId: string; kind: string; environment: string; phrase: string }) {
  const catalog = useLoad<Kind[]>('/catalog');
  const [file, setFile] = useState<File>();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult>();
  const [failure, setFailure] = useState<string>();
  if (!catalog.data?.find((k) => k.kind === kind)?.imports) return null;

  async function load(chosen: File, confirm?: string) {
    setLoading(true);
    setFailure(undefined);
    try {
      setResult(await api<ImportResult>('POST', `/apps/${appId}/${environment}/import?confirm=${encodeURIComponent(confirm ?? '')}`, chosen));
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel title={t('Load a backup file')}>
      <Muted>{t('A dump made outside the panel, up to 128 MB, compressed or not. Use it on a new, empty database.')}</Muted>
      {failure && <Notice tone="danger">{failure}</Notice>}
      {result && <Notice tone={result.ok ? 'success' : 'danger'}>{result.ok ? t('The data was loaded.') : t('It could not be loaded. Nothing changes after an error in PostgreSQL.')}</Notice>}
      {result?.log && <Log text={result.log} />}
      <Form onSubmit={(_values, form) => {
        const chosen = new FormData(form).get('dump') as File;
        if (chosen.size) setFile(chosen);
      }}>
        <FileField name="dump" label={t('Backup file')} required />
        <div><Button intent="primary" submit loading={loading}>{t('Load')}</Button></div>
      </Form>
      {file && (
        <ConfirmAction onClose={() => setFile(undefined)} action={{
          title: t('Load {name}', { name: file.name }), label: t('Load'), phrase,
          description: t('It writes the file into the database of this environment.'),
          run: (confirm) => void load(file, confirm),
        }} />
      )}
    </Panel>
  );
}
