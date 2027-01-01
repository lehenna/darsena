import type { ClusterNode, EnvironmentDef } from '@deploy/contracts';
import { Button, Form, Loading, Modal, More, Notice, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { useLoad } from './useLoad.ts';

interface CatalogEntry { kind: string; label: string; versions: string[] }

export function NewService({ projectId, onClose, onCreated }: { projectId: string; onClose: () => void; onCreated: (appId: string) => void }) {
  const catalog = useLoad<CatalogEntry[]>('/catalog');
  const environments = useLoad<EnvironmentDef[]>('/environments');
  const nodes = useLoad<ClusterNode[]>('/nodes');
  const [kind, setKind] = useState('postgres');
  const [failure, setFailure] = useState<string>();
  const entry = catalog.data?.find((e) => e.kind === kind);
  const blobgate = kind === 'blobgate';

  return (
    <Modal title={t('New database or service')} description={t('It is created ready configured. Then you deploy it like any app.')} onClose={onClose}>
      {failure && <Notice tone="danger">{failure}</Notice>}
      {!entry || !environments.data || !nodes.data ? <Loading /> : (
        <Form key={kind} onSubmit={async (values) => {
          setFailure(undefined);
          try {
            const app = await api<{ id: string }>('POST', `/projects/${projectId}/services`, {
              ...values, kind, node: values.node || undefined,
              volumeName: values.volumeName || undefined, user: values.user || undefined, database: values.database || undefined,
            });
            onCreated(app.id);
          } catch (e) {
            setFailure((e as Error).message);
          }
        }}>
          <SelectField name="kind" label={t('Type')} defaultValue={kind} onChange={setKind}
            options={catalog.data!.map((e) => ({ value: e.kind, label: e.label }))} />
          <TextField name="slug" label={t('Name')} hint={t('Lowercase and hyphens')} defaultValue={blobgate ? 'blobgate' : `${kind}`} required />
          <SelectField name="environment" label={t('Environment')} defaultValue={environments.data[0]!.slug}
            options={environments.data.map((e) => ({ value: e.slug, label: e.name }))} />
          {nodes.data.length > 1 && (
            <SelectField name="node" label={t('Server')} defaultValue={nodes.data[0]!.hostname}
              options={nodes.data.map((n) => ({ value: n.hostname, label: n.hostname }))} />
          )}
          {blobgate && <TextField name="masterKey" label={t('Master key')} hint={t('32 characters or more. Keep it elsewhere: without it the S3 credentials cannot be recovered.')} required />}
          {blobgate && <TextField name="password" label={t('Admin password')} hint={t('12 characters or more')} required />}
          {blobgate && <TextField name="publicUrl" label={t('Panel URL')} hint={t('Optional, e.g. https://blob.example.com')} />}
          <More summary={t('Advanced options')}>
            <SelectField name="version" label={t('Version')} defaultValue={entry.versions[0]!} options={entry.versions.map((v) => ({ value: v, label: v }))} />
            {['postgres', 'mysql', 'mariadb', 'mongodb'].includes(kind) && <TextField name="user" label={t('User')} hint={t('Empty: one is chosen')} />}
            {['postgres', 'mysql', 'mariadb'].includes(kind) && <TextField name="database" label={t('Database')} hint={t('Empty: the service name')} />}
            {!blobgate && <TextField name="password" label={t('Password')} hint={t('Empty: one is generated and saved as secret')} />}
            <TextField name="volumeName" label={t('Existing volume')} hint={t('To reuse data. Also enter its credentials and its version.')} />
          </More>
          <div><Button intent="primary" submit>{t('Create')}</Button></div>
        </Form>
      )}
    </Modal>
  );
}

