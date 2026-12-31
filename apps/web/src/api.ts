import type { ApiError } from '@deploy/contracts';

export class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => undefined)) as ApiError | undefined;
    throw new RequestError(response.status, detail?.error.message ?? 'No se pudo completar la petición.');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}
