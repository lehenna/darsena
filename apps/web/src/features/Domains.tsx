import type { Domain, EnvironmentDef } from '@deploy/contracts';
import { Button, CheckField, Chip, DataTable, Empty, Form, IconButton, Listed, Modal, Muted, Notice, PageHeader, Row, SelectField, TextArea, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { Topic } from './help.tsx';
import { useLoad } from './useLoad.ts';

const TLS = { http: "Automático (Let's Encrypt)", custom: 'Certificado propio' };

function urgency(days: number) {
  if (days < 7) return 'bad';
  return days < 30 ? 'warn' : 'ok';
}

function Expiry({ date }: { date: string }) {
  const days = Math.floor((Date.parse(date) - Date.now()) / 86_400_000);
  return <Chip tone={urgency(days)}>Propio · vence {new Date(date).toLocaleDateString()}</Chip>;
}

export function Domains() {
  const { data, error, act } = useLoad<Domain[]>('/domains');
  const environments = useLoad<EnvironmentDef[]>('/environments');
  const [editing, setEditing] = useState<Domain | 'new'>();
  const [removing, setRemoving] = useState<Domain>();
  const current = typeof editing === 'object' ? editing : undefined;
  const [tls, setTls] = useState<string>('custom');
  const create = <Button intent="primary" onClick={() => { setTls('custom'); setEditing('new'); }}>Añadir dominio</Button>;

  async function save(values: Record<string, string>) {
    const body = { name: values.name, tls: values.tls, certificate: values.certificate || undefined, privateKey: values.privateKey || undefined, environments: environments.data!.map((e) => e.slug).filter((slug) => values[`env:${slug}`] === 'on') };
    if (await act(() => (current ? api('PUT', `/domains/${current.id}`, body) : api('POST', '/domains', body)))) setEditing(undefined);
  }

  return (
    <>
      <PageHeader title={PLACES.domains.name} term={PLACES.domains.term} subtitle="Cada app elige un subdominio de estos dominios." actions={data?.length ? create : undefined} />
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      <Topic id="domains" />
      <Listed items={data} empty={<Empty title="Registra un dominio para publicar tus apps">{create}</Empty>}>{(items) => (
        <DataTable caption="Dominios" columns={['Dominio', 'Entornos', 'Certificado', '']}
          rows={items.map((d) => ({
            id: d.id,
            cells: [
              d.name, d.environments.join(', ') || 'ninguno',
              d.certificate ? <Expiry date={d.certificate.expiresAt} /> : <Chip tone="ok">{TLS[d.tls]}</Chip>,
              <Row>
                <Button onClick={() => { setTls(d.tls); setEditing(d); }}>Editar</Button>
                <IconButton icon="remove" intent="danger" label={`Borrar ${d.name}`} onClick={() => setRemoving(d)} />
              </Row>,
            ],
          }))} />
      )}</Listed>
      {editing && environments.data && (
        <Modal title={current ? current.name : 'Añadir dominio'} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            <TextField name="name" label="Dominio base" hint="Sin subdominio, p. ej. ejemplo.com" defaultValue={current?.name} required />
            <Row>
              {environments.data.map((e) => <CheckField key={e.slug} name={`env:${e.slug}`} label={`Usar en ${e.name}`} defaultChecked={current?.environments.includes(e.slug)} />)}
            </Row>
            <SelectField name="tls" label="Certificado" defaultValue={current?.tls ?? 'custom'} onChange={setTls}
              options={[{ value: 'custom', label: TLS.custom }, { value: 'http', label: TLS.http }]} />
            {tls === 'custom' ? (
              <>
                <TextArea name="certificate" label="Certificado (PEM)" hint={current?.certificate ? 'Vacío: conserva el actual' : 'Con la cadena, desde -----BEGIN CERTIFICATE-----'} />
                <TextArea name="privateKey" label="Clave privada (PEM)" hint={current?.certificate ? 'Vacío: conserva la actual' : 'Sin contraseña. Se guarda cifrada y no vuelve a mostrarse.'} />
                <Muted>Un certificado de origen de Cloudflare solo vale con el proxy de Cloudflare activado.</Muted>
              </>
            ) : <Muted>El dominio tiene que apuntar a la IP pública del servidor.</Muted>}
            <div><Button intent="primary" submit>Guardar</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: `¿Borrar ${removing.name}?`, label: 'Borrar', description: 'Solo se puede borrar si ninguna app lo usa.',
          run: () => void act(() => api('DELETE', `/domains/${removing.id}`)),
        }} />
      )}
    </>
  );
}
