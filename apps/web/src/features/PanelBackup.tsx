import type { PanelBackupView } from '@deploy/contracts';
import { Button, Form, formatDateTime, Loading, Muted, Notice, Panel, Row, SecretField, t, TextField } from '@deploy/ui';
import { api } from '../api.ts';
import { useLoad } from './useLoad.ts';

export function PanelBackup() {
  const { data, error, act } = useLoad<PanelBackupView>('/settings/panel-backup', 5000);
  return (
    <Panel title={t('Panel backup')}>
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <>
          <Muted>{t('Daily encrypted copy of the database and the master key. Keep the passphrase off the server: without it the copy is useless.')}</Muted>
          {data.last && (
            <Notice tone={data.last.ok ? 'success' : 'danger'}>
              {data.last.ok ? t('Last successful backup') : t('The last backup failed')}: {formatDateTime(data.last.at)}
              {!data.last.ok && ` · ${data.last.log}`}
            </Notice>
          )}
          <Form onSubmit={(v) => act(() => api('PUT', '/settings/panel-backup', { ...v, token: v.token || undefined, passphrase: v.passphrase || undefined }))}>
            <TextField name="url" label={t('Blobgate URL')} defaultValue={data.url ?? 'http://blobgate:2563'} required />
            <TextField name="app" label={t('Blobgate app')} defaultValue={data.app} required />
            <SecretField name="token" label="Token" hint={data.configured ? t('Empty: keeps the current one') : undefined} required={!data.configured} />
            <SecretField name="passphrase" label={t('Encryption passphrase')} hint={data.configured ? t('Empty: keeps the current passphrase') : t('At least 12 characters')} required={!data.configured} />
            <TextField name="prefix" label={t('Folder (optional)')} defaultValue={data.prefix} />
            <TextField name="time" label={t('Daily time (UTC)')} defaultValue={data.time ?? '04:00'} required />
            <Row>
              <Button intent="primary" submit>{t('Save')}</Button>
              {data.configured && <Button onClick={() => void act(() => api('POST', '/settings/panel-backup/run'))}>{t('Back up now')}</Button>}
            </Row>
          </Form>
        </>
      )}
    </Panel>
  );
}
