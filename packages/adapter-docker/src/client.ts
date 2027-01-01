import { request } from 'node:http';
import { DomainError, type RegistryAuth } from '@deploy/core';

export type DockerTarget = { socketPath: string } | { host: string; port: number };

export const query = (filters: object) => encodeURIComponent(JSON.stringify(filters));

export const authHeader = (auth?: RegistryAuth): Record<string, string> =>
  auth ? { 'x-registry-auth': Buffer.from(JSON.stringify({ ...auth, serveraddress: 'ghcr.io' })).toString('base64url') } : {};

/** Docker logs come in frames: 1 byte of stream, 3 empty, 4 of length and the text. */
export function demux(data: Buffer): string {
  const parts: Buffer[] = [];
  let offset = 0;
  while (offset + 8 <= data.length && data[offset]! <= 2 && data.readUInt16BE(offset + 1) === 0) {
    const length = data.readUInt32BE(offset + 4);
    parts.push(data.subarray(offset + 8, offset + 8 + length));
    offset += 8 + length;
  }
  return (offset ? Buffer.concat(parts) : data).toString('utf8');
}

export function dockerClient(target: DockerTarget) {
  function raw(method: string, path: string, body?: object | Buffer, headers: Record<string, string> = {}, timeout = 30_000) {
    return new Promise<{ status: number; data: Buffer }>((resolve, reject) => {
      const binary = Buffer.isBuffer(body);
      const data = binary ? body : body && JSON.stringify(body);
      const req = request(
        { ...target, method, path, headers: { ...headers, ...(data && { 'content-type': binary ? 'application/x-tar' : 'application/json', 'content-length': String(Buffer.byteLength(data)) }) }, timeout },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => resolve({ status: res.statusCode!, data: Buffer.concat(chunks) }));
        },
      );
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', () => reject(new DomainError('docker_error', 'Could not connect to Docker.')));
      req.end(data);
    });
  }

  async function call(method: string, path: string, body?: object, headers?: Record<string, string>, timeout?: number) {
    const { status, data } = await raw(method, path, body, headers, timeout);
    return { status, body: parseBody(data.toString('utf8')) };
  }

  function parseBody(text: string): any {
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      // Some endpoints answer plain text, which is handed over as it is.
      return text;
    }
  }

  const failed = (body: any, status: number) => new DomainError('docker_error', 'Docker: {reason}', { reason: body?.message ?? status });

  async function ok(method: string, path: string, body?: object, headers?: Record<string, string>, timeout?: number) {
    const response = await call(method, path, body, headers, timeout);
    if (response.status >= 300) throw failed(response.body, response.status);
    return response.body;
  }

  return { raw, call, ok, failed };
}
export type DockerClient = ReturnType<typeof dockerClient>;
