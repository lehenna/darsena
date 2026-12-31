import { DomainError, type BlobgateGateway } from '@deploy/core';

/** La API de gestión de Blobgate, con el token que dio su administrador. */
export const blobgateGateway = (timeoutMs = 10_000): BlobgateGateway => ({
  async call<T>(access: { url: string; token: string }, method: string, path: string, body?: object) {
    const response = await fetch(`${access.url.replace(/\/+$/, '')}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${access.token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      // Un redireccionamiento se llevaría el token a otro sitio.
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => {
      throw new DomainError('blobgate_error', 'Blobgate no responde en esa dirección.');
    });
    const text = await response.text();
    const data = text ? (JSON.parse(text.startsWith('{') || text.startsWith('[') ? text : 'null') as unknown) : undefined;
    if (!response.ok) {
      const reason = (data as { error?: string } | null)?.error ?? `respondió ${response.status}`;
      throw new DomainError('blobgate_error', `Blobgate: ${reason}`);
    }
    return data as T;
  },
});
