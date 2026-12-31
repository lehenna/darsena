import type { ClusterNode, EnvironmentDef } from '@deploy/contracts';
import { Button, Form, Loading, Modal, More, Notice, SelectField, TextField } from '@deploy/ui';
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
    <Modal title="Nueva base de datos o servicio" description="Se crea ya configurado. Después lo despliegas como cualquier app." onClose={onClose}>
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
          <SelectField name="kind" label="Tipo" defaultValue={kind} onChange={setKind}
            options={catalog.data!.map((e) => ({ value: e.kind, label: e.label }))} />
          <TextField name="slug" label="Nombre" hint="Minúsculas y guiones" defaultValue={blobgate ? 'blobgate' : `${kind}`} required />
          <SelectField name="environment" label="Entorno" defaultValue={environments.data[0]!.slug}
            options={environments.data.map((e) => ({ value: e.slug, label: e.name }))} />
          {nodes.data.length > 1 && (
            <SelectField name="node" label="Servidor" defaultValue={nodes.data[0]!.hostname}
              options={nodes.data.map((n) => ({ value: n.hostname, label: n.hostname }))} />
          )}
          {blobgate && <TextField name="masterKey" label="Clave maestra" hint="32 caracteres o más. Guárdala fuera: sin ella no se recuperan las credenciales de S3." required />}
          {blobgate && <TextField name="password" label="Contraseña de admin" hint="12 caracteres o más" required />}
          {blobgate && <TextField name="publicUrl" label="URL del panel" hint="Opcional, p. ej. https://blob.ejemplo.com" />}
          <More summary="Opciones avanzadas">
            <SelectField name="version" label="Versión" defaultValue={entry.versions[0]!} options={entry.versions.map((v) => ({ value: v, label: v }))} />
            {['postgres', 'mysql', 'mariadb', 'mongodb'].includes(kind) && <TextField name="user" label="Usuario" hint="Vacío: se elige uno" />}
            {['postgres', 'mysql', 'mariadb'].includes(kind) && <TextField name="database" label="Base de datos" hint="Vacío: el nombre del servicio" />}
            {!blobgate && <TextField name="password" label="Contraseña" hint="Vacío: se genera una y queda guardada como secreta" />}
            <TextField name="volumeName" label="Volumen existente" hint="Para reutilizar datos. Escribe también sus credenciales y su versión." />
          </More>
          <div><Button intent="primary" submit>Crear</Button></div>
        </Form>
      )}
    </Modal>
  );
}

