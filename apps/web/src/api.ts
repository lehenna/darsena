import type { ApiError } from '@deploy/contracts';
import { msg, t } from '@deploy/ui';

export class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// A file travels as it is; anything else, as JSON.
function payload(body: unknown): RequestInit {
  if (!body) return {};
  if (body instanceof Blob) return { headers: { 'content-type': 'application/octet-stream' }, body };
  return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { method, ...payload(body) });
  if (!response.ok) {
    const failure = (await response.json().catch(() => undefined)) as ApiError | undefined;
    throw new RequestError(response.status, t(failure?.error.detail ?? failure?.error.message ?? msg('The request could not be completed.')));
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}
