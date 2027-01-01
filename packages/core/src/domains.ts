import { requireRole } from './access.ts';
import { covers, DomainError, type Domain, type Environment, type User } from './domain.ts';
import type { Deps } from './ports.ts';

/** The most specific registered domain that covers that name. */
export const domainFor = (domains: Domain[], host: string) =>
  domains.filter((d) => host === d.name || host.endsWith(`.${d.name}`)).sort((a, b) => b.name.length - a.name.length)[0];

export function certificateFor(domains: Domain[], host: string, environment: Environment) {
  const domain = domainFor(domains, host);
  if (!domain?.environments.includes(environment)) {
    throw new DomainError('domain_not_allowed', '{host} does not belong to a domain enabled for {environment}.', { host, environment });
  }
  if (domain.tls === 'custom' && !covers(domain.custom!.names, host)) {
    throw new DomainError('domain_not_allowed', 'The certificate of {domain} does not cover {host}.', { domain: domain.name, host });
  }
  return { mode: domain.tls, base: domain.name };
}

/** The key never leaves the server: only what it covers and when it expires. */
const publicDomain = ({ custom, ...domain }: Domain) => ({ ...domain, certificate: custom && { names: custom.names, expiresAt: custom.expiresAt } });

export const listDomains = ({ store }: Deps) => store.domains().map(publicDomain);

export const publishCertificates = ({ store, certificates }: Deps) =>
  certificates.publish(store.domains().flatMap((d) => (d.custom ? [{ name: d.name, certificate: d.custom.certificate, privateKey: d.custom.privateKey }] : [])));

/** No change may leave a configured name without a domain that allows it. */
function assertHostsCovered({ store }: Deps, next: Domain[]) {
  const current = store.domains();
  for (const { host, environment } of store.configuredHosts()) {
    if (domainFor(current, host) && !domainFor(next, host)?.environments.includes(environment)) {
      throw new DomainError('conflict', '{host} is in use in {environment}. Change it first.', { host, environment });
    }
  }
}

export interface DomainInput { name: string; environments: Environment[]; tls: Domain['tls']; certificate?: string; privateKey?: string }

export function saveDomain(deps: Deps, actor: User, input: DomainInput, id?: string) {
  const unknown = input.environments.find((e) => !deps.store.environments().some((known) => known.slug === e));
  if (unknown) throw new DomainError('not_found', 'The environment "{slug}" does not exist.', { slug: unknown });
  requireRole(actor, 'admin');
  const { store, tokens, now } = deps;
  const saved = store.transaction(() => {
    const all = store.domains();
    if (id && !all.some((d) => d.id === id)) throw new DomainError('not_found', 'The domain does not exist.');
    if (all.some((d) => d.name === input.name && d.id !== id)) throw new DomainError('conflict', 'That domain is already registered.');
    let custom: Domain['custom'];
    if (input.tls === 'custom') {
      // Without new files the saved certificate is kept.
      const current = all.find((d) => d.id === id)?.custom;
      const certificate = input.certificate || current?.certificate;
      const privateKey = input.privateKey || current?.privateKey;
      if (!certificate || !privateKey) throw new DomainError('value_required', 'Paste the certificate and the private key.');
      custom = { certificate, privateKey, ...deps.certificates.inspect(certificate, privateKey, now()) };
      for (const { host } of store.configuredHosts()) {
        if (domainFor([{ ...input, id: '' }], host) && !covers(custom.names, host)) {
          throw new DomainError('conflict', 'The certificate does not cover {host}, which is in use.', { host });
        }
      }
    }
    const domain: Domain = { id: id ?? tokens.id(), name: input.name, environments: input.environments, tls: input.tls, custom };
    assertHostsCovered(deps, [...all.filter((d) => d.id !== domain.id), domain]);
    store.saveDomain(domain);
    store.audit(now().toISOString(), actor.id, 'domain.saved', domain.name);
    return domain;
  });
  publishCertificates(deps);
  return publicDomain(saved);
}

export function deleteDomain(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'admin');
  const { store, now } = deps;
  store.transaction(() => {
    const domain = store.domains().find((d) => d.id === id);
    if (!domain) throw new DomainError('not_found', 'The domain does not exist.');
    assertHostsCovered(deps, store.domains().filter((d) => d.id !== id));
    store.deleteDomain(id);
    store.audit(now().toISOString(), actor.id, 'domain.deleted', domain.name);
  });
  publishCertificates(deps);
}
