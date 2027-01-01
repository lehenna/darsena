import { randomUUID } from 'node:crypto';
import type { RegistryAuth, Runner, TaskResult } from '@deploy/core';
import { authHeader, demux, dockerClient, type DockerTarget } from './client.ts';

const TIMEOUT = 2 * 60 * 60_000;
const PUBLIC_NETWORK = 'proxy_net';

interface Container {
  image: string;
  entrypoint: string[];
  cmd: string[];
  env?: Record<string, string>;
  network: string;
  networks?: string[];
  volume?: string;
  auth?: RegistryAuth;
  user?: string;
  /** File left in /tmp before starting. */
  file?: { name: string; data: Uint8Array };
}

/** A single-file tar, which is what the Docker API asks for. */
export function tar(name: string, data: Uint8Array): Buffer {
  const header = Buffer.alloc(512);
  const octal = (value: number, offset: number, length: number) => header.write(value.toString(8).padStart(length - 1, '0'), offset);
  header.write(name, 0, 100);
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(data.length, 124, 12);
  octal(Math.floor(Date.now() / 1000), 136, 12);
  header.write('        ', 148);
  header.write('0', 156);
  header.write('ustar\u000000', 257);
  octal(header.reduce((sum, byte) => sum + byte, 0), 148, 7);
  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512 + 1024)]);
}

/** Single-use containers: created, their logs read, then deleted. */
export function dockerRunner(target: DockerTarget, helperImage = 'curlimages/curl:8.11.1'): Runner {
  const { raw, call, ok, failed } = dockerClient(target);

  async function run({ image, entrypoint, cmd, env = {}, network, networks, volume, auth, file, user }: Container): Promise<TaskResult> {
    const body = {
      Image: image,
      Entrypoint: entrypoint,
      ...(user && { User: user }),
      Cmd: cmd,
      Env: Object.entries(env).map(([key, value]) => `${key}=${value}`),
      Labels: { 'darsena.managed': 'true' },
      HostConfig: { NetworkMode: network, ...(volume && { Binds: [`${volume}:/backup`] }) },
    };
    let created = await call('POST', '/containers/create', body);
    if (created.status === 404) {
      const [name, digest] = image.split('@');
      const from = digest ? `fromImage=${encodeURIComponent(image)}` : `fromImage=${encodeURIComponent(name!.replace(/:[^/:]*$/, ''))}&tag=${encodeURIComponent(name!.match(/:([^/:]*)$/)?.[1] ?? 'latest')}`;
      await ok('POST', `/images/create?${from}`, undefined, authHeader(image.startsWith('ghcr.io/') ? auth : undefined), TIMEOUT);
      created = await call('POST', '/containers/create', body);
    }
    if (created.status >= 300) throw failed(created.body, created.status);
    const id = created.body.Id as string;
    try {
      if (file) {
        const sent = await raw('PUT', `/containers/${id}/archive?path=%2Ftmp`, tar(file.name, file.data));
        if (sent.status >= 300) throw failed(undefined, sent.status);
      }
      for (const extra of networks ?? []) await ok('POST', `/networks/${encodeURIComponent(extra)}/connect`, { Container: id });
      await ok('POST', `/containers/${id}/start`);
      const { StatusCode } = await ok('POST', `/containers/${id}/wait`, undefined, undefined, TIMEOUT);
      const logs = await raw('GET', `/containers/${id}/logs?stdout=1&stderr=1&tail=200`);
      return { ok: StatusCode === 0, log: demux(logs.data) };
    } finally {
      // v=true also deletes the anonymous volumes the image declares.
      await call('DELETE', `/containers/${id}?force=true&v=true`);
    }
  }

  const curl = (script: string, env: Record<string, string>, volume?: string) =>
    run({ image: helperImage, entrypoint: ['sh', '-c'], cmd: [script], env, network: PUBLIC_NETWORK, volume });
  // The token goes in through curl's stdin so it does not show in the process list.
  const AUTH = `printf 'header = "Authorization: Bearer %s"\\n' "$TOKEN" | curl -K - -fsS`;

  /** Pass-through volume between the container that dumps and the one that uploads. */
  async function withVolume<T>(work: (volume: string) => Promise<T>): Promise<T> {
    const volume = `darsena-backup-${randomUUID()}`;
    await ok('POST', '/volumes/create', { Name: volume, Labels: { 'darsena.managed': 'true' } });
    try {
      return await work(volume);
    } finally {
      await call('DELETE', `/volumes/${volume}`);
    }
  }

  return {
    restore: ({ image, env, network, networks, command, auth, ...source }) => withVolume(async (volume) => {
      // A new volume belongs to root: getting the copy runs as root and leaves it readable.
      const fetch = 'download' in source
        ? { env: { TOKEN: source.download.token, URL: source.download.url }, cmd: [`${AUTH} --max-time 7000 -o /backup/dump "$URL" && chmod 644 /backup/dump`] }
        : { file: { name: 'dump', data: source.file }, cmd: ['cp /tmp/dump /backup/dump && chmod 644 /backup/dump'] };
      const got = await run({ image: helperImage, entrypoint: ['sh', '-c'], user: '0', network: PUBLIC_NETWORK, volume, ...fetch });
      if (!got.ok) return got;
      return run({ image, network, networks, auth, volume, env: { ...env, BACKUP_FILE: '/backup/dump' }, entrypoint: ['sh', '-c'], cmd: [command] });
    }),

    upload: (url, token, data) => run({
      image: helperImage, entrypoint: ['sh', '-c'], network: PUBLIC_NETWORK, env: { TOKEN: token, URL: url },
      cmd: [`${AUTH} --max-time 600 -o /dev/null -H 'Content-Type: application/octet-stream' -T /tmp/payload "$URL"`],
      file: { name: 'payload', data },
    }),

    command: ({ image, env, network, networks, command, auth }) => run({ image, env, network, networks, auth, entrypoint: ['sh', '-c'], cmd: [command] }),

    backup: ({ image, env, network, networks, command, auth, upload }) => withVolume(async (volume) => {
        const dump = await run({ image, network, networks, auth, volume, env: { ...env, BACKUP_FILE: '/backup/dump' }, entrypoint: ['sh', '-c'], cmd: [command] });
        if (!dump.ok) return dump;
        const sent = await curl(
          `test -s /backup/dump && ${AUTH} --max-time 7000 -o /dev/null -H 'Content-Type: application/octet-stream' -T /backup/dump "$URL" && echo "bytes=$(wc -c < /backup/dump)"`,
          { TOKEN: upload.token, URL: upload.url }, volume,
        );
        const bytes = sent.log.match(/bytes=\s*(\d+)/)?.[1];
        return { ok: sent.ok, log: `${dump.log}${sent.ok ? sent.log : sent.log || 'The dump came out empty or could not be uploaded.'}`, bytes: bytes ? Number(bytes) : undefined };
    }),

    http: ({ method, url }) =>
      run({ image: helperImage, entrypoint: ['curl'], cmd: ['-sS', '-i', '--fail-with-body', '--max-time', '60', '-X', method, '--', url], network: PUBLIC_NETWORK }),

    removeObject: (url, token) => curl(`${AUTH} --max-time 60 -X DELETE "$URL"`, { TOKEN: token, URL: url }),
  };
}
