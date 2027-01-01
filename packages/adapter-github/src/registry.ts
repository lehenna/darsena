import { DomainError, type Registry, type RegistryAuth } from '@deploy/core';

const ACCEPT = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

/** GHCR or Docker Hub, where the official images come from (postgres, redis…). */
function locate(image: string, ghcr: string, hub: { auth: string; api: string }) {
  const [first, ...rest] = image.split('/');
  if (first === 'ghcr.io') return { token: `${ghcr}/token?service=ghcr.io`, api: ghcr, repository: rest.join('/'), credentials: true };
  if (first !== 'docker.io' && rest.length && /[.:]/.test(first!)) {
    throw new DomainError('image_missing', 'Only images from ghcr.io and Docker Hub are supported, not {image}.', { image });
  }
  const path = first === 'docker.io' ? rest : [first, ...rest];
  return { token: `${hub.auth}/token?service=registry.docker.io`, api: hub.api, repository: path.length === 1 ? `library/${path[0]}` : path.join('/'), credentials: false };
}

/** Looks up digests with the registry v2 API. */
export function ghcrRegistry(url?: string): Registry {
  const ghcr = url ?? 'https://ghcr.io';
  const hub = { auth: url ?? 'https://auth.docker.io', api: url ?? 'https://registry-1.docker.io' };
  const request = (input: string, init: RequestInit) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }).catch(() => {
      throw new DomainError('github_error', 'Could not connect to the registry.');
    });
  const basicAuth = (auth: RegistryAuth) => ({ authorization: `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}` });

  return {
    async check(auth) {
      const response = await request(`${ghcr}/token?service=ghcr.io`, { headers: basicAuth(auth) });
      if (response.ok) return true;
      if (response.status === 401 || response.status === 403) return false;
      throw new DomainError('github_error', 'Could not connect to the registry.');
    },
    async digest(image, tag, auth) {
      const { token: tokenUrl, api, repository, credentials } = locate(image, ghcr, hub);
      const basic: Record<string, string> = auth && credentials ? basicAuth(auth) : {};
      const tokenResponse = await request(`${tokenUrl}&scope=repository:${repository}:pull`, { headers: basic });
      if (!tokenResponse.ok) throw new DomainError('github_error', 'The registry rejected the credentials. Check the GHCR token.');
      const { token } = (await tokenResponse.json()) as { token: string };

      const manifest = await request(`${api}/v2/${repository}/manifests/${encodeURIComponent(tag)}`, {
        method: 'HEAD',
        headers: { authorization: `Bearer ${token}`, accept: ACCEPT },
      });
      // GHCR answers "denied" for a package that does not exist yet.
      if (manifest.status === 404) return undefined;
      const digest = manifest.headers.get('docker-content-digest');
      if (!manifest.ok || !digest) throw new DomainError('github_error', 'The registry answered {status} when looking up {image}.', { status: manifest.status, image: `${image}:${tag}` });
      return digest;
    },
  };
}
