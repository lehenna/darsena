import type { ServiceSpec } from '@deploy/core';

const TAILNET = '100.64.0.0/10,fd7a:115c:a1e0::/48';

/** Labels de Traefik; sin dominio o sin puerto el servicio no se publica. */
export function traefikLabels(spec: ServiceSpec, publicNetwork: string): Record<string, string> {
  if (!spec.domain || !spec.port) return { 'traefik.enable': 'false' };
  const router = `traefik.http.routers.${spec.name}`;
  const hosts = [spec.domain, ...(spec.aliases ?? [])];
  return {
    'traefik.enable': 'true',
    'traefik.swarm.network': publicNetwork,
    [`${router}.rule`]: hosts.map((host) => `Host(\`${host}\`)`).join(' || '),
    [`${router}.entrypoints`]: 'websecure',
    // Los certificados propios los carga Traefik por archivo y los elige por nombre.
    ...(spec.certificate?.mode === 'custom' ? { [`${router}.tls`]: 'true' } : { [`${router}.tls.certresolver`]: 'le' }),
    [`traefik.http.services.${spec.name}.loadbalancer.server.port`]: String(spec.port),
    ...(spec.tailnetOnly && {
      [`${router}.middlewares`]: `${spec.name}-tailnet`,
      [`traefik.http.middlewares.${spec.name}-tailnet.ipallowlist.sourcerange`]: TAILNET,
    }),
  };
}
