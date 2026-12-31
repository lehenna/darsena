import { DomainError, type Registry } from '@deploy/core';

const ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

/** GHCR o Docker Hub, que es de donde salen las imágenes oficiales (postgres, redis…). */
function locate(image: string, ghcr: string, hub: { auth: string; api: string }) {
  const [first, ...rest] = image.split('/');
  if (first === 'ghcr.io') return { token: `${ghcr}/token?service=ghcr.io`, api: ghcr, repository: rest.join('/'), credentials: true };
  if (first !== 'docker.io' && rest.length && /[.:]/.test(first!)) {
    throw new DomainError('image_missing', `Solo se admiten imágenes de ghcr.io y Docker Hub, no ${image}.`);
  }
  const path = first === 'docker.io' ? rest : [first, ...rest];
  return { token: `${hub.auth}/token?service=registry.docker.io`, api: hub.api, repository: path.length === 1 ? `library/${path[0]}` : path.join('/'), credentials: false };
}

/** Consulta digests con la API de registro v2. */
export function ghcrRegistry(url?: string): Registry {
  const ghcr = url ?? 'https://ghcr.io';
  const hub = { auth: url ?? 'https://auth.docker.io', api: url ?? 'https://registry-1.docker.io' };
  return {
    async digest(image, tag, auth) {
      const { token: tokenUrl, api, repository, credentials } = locate(image, ghcr, hub);
      const request = (input: string, init: RequestInit) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }).catch(() => {
          throw new DomainError('github_error', 'No se pudo conectar con el registro.');
        });

      const basic: Record<string, string> = auth && credentials ? { authorization: `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}` } : {};
      const tokenResponse = await request(`${tokenUrl}&scope=repository:${repository}:pull`, { headers: basic });
      if (!tokenResponse.ok) throw new DomainError('github_error', 'El registro rechazó las credenciales. Revisa el token de GHCR.');
      const { token } = (await tokenResponse.json()) as { token: string };

      const manifest = await request(`${api}/v2/${repository}/manifests/${encodeURIComponent(tag)}`, {
        method: 'HEAD',
        headers: { authorization: `Bearer ${token}`, accept: ACCEPT },
      });
      // GHCR responde "denied" a un paquete que todavía no existe.
      if (manifest.status === 404) return undefined;
      const digest = manifest.headers.get('docker-content-digest');
      if (!manifest.ok || !digest) throw new DomainError('github_error', `El registro respondió ${manifest.status} al buscar ${image}:${tag}.`);
      return digest;
    },
  };
}
