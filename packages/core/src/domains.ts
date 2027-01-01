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
  const names = domain.tls === 'dns' ? namesOf(domain.name) : domain.custom?.names;
  if (names && !covers(names, host)) {
    throw new DomainError('domain_not_allowed', 'The certificate of {domain} does not cover {host}.', { domain: domain.name, host });
  }
  // Whatever the panel holds in files, Traefik treats alike.
  return { mode: domain.tls === 'http' ? 'http' as const : 'custom' as const, base: domain.name };
}

/** What the panel asks Let's Encrypt for: a wildcard, so that names are not published one by one. */
const namesOf = (domain: string) => [domain, `*.${domain}`];

/** The key never leaves the server: only what it covers and when it expires. */
const publicDomain = ({ custom, dns, ...domain }: Domain) => ({
  ...domain, certificate: custom && { names: custom.names, expiresAt: custom.expiresAt }, certificateError: dns?.error,
});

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

export interface DomainInput { name: string; environments: Environment[]; tls: Domain['tls']; certificate?: string; privateKey?: string; dnsToken?: string }

const RENEW_BEFORE = 30 * 86_400_000;
/** Let's Encrypt allows few failures per hour. */
const RETRY_AFTER = 6 * 3_600_000;
const issuing = new Set<string>();

function due(domain: Domain, at: number) {
  if (domain.tls !== 'dns' || !domain.dns) return false;
  if (domain.dns.error && at - Date.parse(domain.dns.triedAt!) < RETRY_AFTER) return false;
  return !domain.custom || Date.parse(domain.custom.expiresAt) - at < RENEW_BEFORE;
}

async function issue(deps: Deps, domain: Domain) {
  const { store, issuer, certificates, now } = deps;
  issuing.add(domain.id);
  let custom: Domain['custom'];
  let error: string | undefined;
  try {
    const pair = await issuer.issue(namesOf(domain.name), domain.dns!.token, store.secretSetting('acme_account'));
    store.saveSecretSetting('acme_account', pair.accountKey);
    custom = { certificate: pair.certificate, privateKey: pair.privateKey, ...certificates.inspect(pair.certificate, pair.privateKey, now()) };
  } catch (failure) {
    error = (failure as Error).message.split(domain.dns!.token).join('***').slice(0, 300);
  } finally {
    issuing.delete(domain.id);
  }
  // It may have been edited or deleted meanwhile.
  const current = store.domains().find((d) => d.id === domain.id);
  if (current?.tls !== 'dns' || current.name !== domain.name) return;
  store.saveDomain({ ...current, custom: custom ?? current.custom, dns: { token: current.dns!.token, triedAt: now().toISOString(), error } });
  publishCertificates(deps);
}

/** Asks for the certificates over DNS that are missing or about to expire. */
export async function renewCertificates(deps: Deps) {
  const at = deps.now().getTime();
  await Promise.all(deps.store.domains().filter((d) => !issuing.has(d.id) && due(d, at)).map((d) => issue(deps, d)));
}

function assertCertificateCovers({ store }: Deps, input: DomainInput, names: string[]) {
  for (const { host } of store.configuredHosts()) {
    if (domainFor([{ ...input, id: '' }], host) && !covers(names, host)) {
      throw new DomainError('conflict', 'The certificate does not cover {host}, which is in use.', { host });
    }
  }
}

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
      assertCertificateCovers(deps, input, custom.names);
    }
    let dns: Domain['dns'];
    if (input.tls === 'dns') {
      const before = all.find((d) => d.id === id);
      const token = input.dnsToken || before?.dns?.token;
      if (!token) throw new DomainError('value_required', 'Paste the DNS token.');
      assertCertificateCovers(deps, input, namesOf(input.name));
      // Saving again tries again; the certificate is kept while the name does not change.
      custom = before?.tls === 'dns' && before.name === input.name ? before.custom : undefined;
      dns = { token };
    }
    const domain: Domain = { id: id ?? tokens.id(), name: input.name, environments: input.environments, tls: input.tls, custom, dns };
    assertHostsCovered(deps, [...all.filter((d) => d.id !== domain.id), domain]);
    store.saveDomain(domain);
    store.audit(now().toISOString(), actor.id, 'domain.saved', domain.name);
    return domain;
  });
  publishCertificates(deps);
  void renewCertificates(deps).catch(() => {});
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
