import { DomainError, msg, type BlobgateGateway } from '@deploy/core';

/** Blobgate's management API, with the token its administrator gave. */
export const blobgateGateway = (timeoutMs = 10_000): BlobgateGateway => ({
  async call<T>(access: { url: string; token: string }, method: string, path: string, body?: object) {
    const response = await fetch(`${access.url.replace(/\/+$/, '')}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${access.token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      // A redirect would take the token somewhere else.
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => {
      throw new DomainError('blobgate_error', 'Blobgate does not answer at that address.');
    });
    const text = await response.text();
    const data = text ? (JSON.parse(text.startsWith('{') || text.startsWith('[') ? text : 'null') as unknown) : undefined;
    if (!response.ok) {
      const reason = (data as { error?: string } | null)?.error ?? msg('it answered {status}', { status: response.status });
      throw new DomainError('blobgate_error', 'Blobgate: {reason}', { reason });
    }
    return data as T;
  },
});
