import type { Domain, EnvironmentDef } from '@deploy/contracts';
import { Button, CheckField, Chip, DataTable, Empty, Form, formatDate, IconButton, Listed, Modal, msg, Muted, Notice, PageHeader, Row, SecretField, SelectField, t, TextArea, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { Topic } from './help.tsx';
import { useLoad } from './useLoad.ts';

const TLS = { http: msg("Automatic (Let's Encrypt)"), dns: msg("Automatic over DNS (Let's Encrypt)"), custom: msg('Own certificate') };

function urgency(days: number) {
  if (days < 7) return 'bad';
  return days < 30 ? 'warn' : 'ok';
}

function Certificate({ domain }: { domain: Domain }) {
  const { certificate, certificateError, tls } = domain;
  if (certificateError) return <><Chip tone="bad">{t('Certificate failed')}</Chip><Muted>{certificateError}</Muted></>;
  if (!certificate) return <Chip tone={tls === 'dns' ? 'busy' : 'ok'}>{tls === 'dns' ? t('Asking for the certificate') : t(TLS[tls])}</Chip>;
  const days = Math.floor((Date.parse(certificate.expiresAt) - Date.now()) / 86_400_000);
  const date = formatDate(certificate.expiresAt);
  return <Chip tone={urgency(days)}>{tls === 'dns' ? t('Automatic · expires {date}', { date }) : t('Own · expires {date}', { date })}</Chip>;
}

export function Domains() {
  const { data, error, act } = useLoad<Domain[]>('/domains', 5000);
  const environments = useLoad<EnvironmentDef[]>('/environments');
  const [editing, setEditing] = useState<Domain | 'new'>();
  const [removing, setRemoving] = useState<Domain>();
  const current = typeof editing === 'object' ? editing : undefined;
  const [tls, setTls] = useState<string>('custom');
  const create = <Button intent="primary" onClick={() => { setTls('custom'); setEditing('new'); }}>{t('Add domain')}</Button>;

  async function save(values: Record<string, string>) {
    const body = { name: values.name, tls: values.tls, certificate: values.certificate || undefined, privateKey: values.privateKey || undefined, dnsToken: values.dnsToken || undefined, environments: environments.data!.map((e) => e.slug).filter((slug) => values[`env:${slug}`] === 'on') };
    if (await act(() => (current ? api('PUT', `/domains/${current.id}`, body) : api('POST', '/domains', body)))) setEditing(undefined);
  }

  return (
    <>
      <PageHeader title={t(PLACES.domains.name)} term={t(PLACES.domains.term)} subtitle={t('Each app picks a subdomain of these domains.')} actions={data?.length ? create : undefined} />
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      <Topic id="domains" />
      <Listed items={data} empty={<Empty title={t('Register a domain to publish your apps')}>{create}</Empty>}>{(items) => (
        <DataTable caption={t('Domains')} columns={[t('Domain'), t('Environments'), t('Certificate'), '']}
          rows={items.map((d) => ({
            id: d.id,
            cells: [
              d.name, d.environments.join(', ') || t('none'),
              <Certificate domain={d} />,
              <Row>
                <Button onClick={() => { setTls(d.tls); setEditing(d); }}>{t('Edit')}</Button>
                <IconButton icon="remove" intent="danger" label={t('Delete {name}', { name: d.name })} onClick={() => setRemoving(d)} />
              </Row>,
            ],
          }))} />
      )}</Listed>
      {editing && environments.data && (
        <Modal title={current ? current.name : t('Add domain')} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            <TextField name="name" label={t('Base domain')} hint={t('Without subdomain, e.g. example.com')} defaultValue={current?.name} required />
            <Row>
              {environments.data.map((e) => <CheckField key={e.slug} name={`env:${e.slug}`} label={t('Use in {environment}', { environment: e.name })} defaultChecked={current?.environments.includes(e.slug)} />)}
            </Row>
            <SelectField name="tls" label={t('Certificate')} defaultValue={current?.tls ?? 'custom'} onChange={setTls}
              options={[{ value: 'custom', label: t(TLS.custom) }, { value: 'http', label: t(TLS.http) }, { value: 'dns', label: t(TLS.dns) }]} />
            {tls === 'dns' && (
              <>
                <SecretField name="dnsToken" label={t('Cloudflare API token')} hint={current?.tls === 'dns' ? t('Empty: keeps the current token') : t('With Zone: Read and DNS: Edit on this zone only. Stored encrypted.')} />
                <Muted>{t('For domains that are not public, such as those only reachable from Tailscale. The certificate covers the domain and one level below it.')}</Muted>
              </>
            )}
            {tls === 'custom' && (
              <>
                <TextArea name="certificate" label={t('Certificate (PEM)')} hint={current?.certificate ? t('Empty: keeps the current certificate') : t('With the chain, from -----BEGIN CERTIFICATE-----')} />
                <TextArea name="privateKey" label={t('Private key (PEM)')} hint={current?.certificate ? t('Empty: keeps the current key') : t('Without a passphrase. It is stored encrypted and never shown again.')} />
                <Muted>{t("A Cloudflare origin certificate only works with Cloudflare's proxy turned on.")}</Muted>
              </>
            )}
            {tls === 'http' && <Muted>{t("The domain must point to the server's public IP.")}</Muted>}
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: t('Delete {name}?', { name: removing.name }), label: t('Delete'), description: t('It can only be deleted if no app uses it.'),
          run: () => void act(() => api('DELETE', `/domains/${removing.id}`)),
        }} />
      )}
    </>
  );
}
