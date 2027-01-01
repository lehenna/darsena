import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DomainError, type Builder } from '@deploy/core';

export interface DockerCli { command: string; prefix: string[] }

const TIMEOUT = 45 * 60_000;

/**
 * Each build uses its own containerized BuildKit and removes it when done: the image is
 * pushed straight to the registry and neither image nor cache stays on the server.
 */
export function dockerCliBuilder(cli: DockerCli = { command: 'docker', prefix: [] }, limits = { memory: '2g', cpus: 1.5 }): Builder {
  const cache = (image: string) => `type=registry,ref=${image}:buildcache`;
  return {
    async build({ image, tag, repo, ref, gitToken, dockerfile, context, args, secrets = {}, target, cacheFrom, auth, onLog }) {
      const config = await mkdtemp(join(tmpdir(), 'build-'));
      // Secrets travel in the environment of the CLI, never in its arguments.
      const hidden = Object.entries(secrets).map(([id, value], i) => ({ id, value, variable: `BUILD_SECRET_${i}` }));
      const env = {
        ...process.env, DOCKER_CONFIG: config, GIT_AUTH_TOKEN: gitToken, BUILDKIT_PROGRESS: 'plain',
        ...Object.fromEntries(hidden.map((s) => [s.variable, s.value])),
      };
      const run = (parameters: string[]) =>
        new Promise<void>((resolve, reject) => {
          const child = spawn(cli.command, [...cli.prefix, ...parameters], { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT });
          for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', onLog);
          child.on('error', () => reject(new DomainError('docker_error', 'Could not run Docker in the panel.')));
          child.on('close', (code) => (code === 0 ? resolve() : reject(new DomainError('docker_error', 'The build ended with code {code}.', { code: code ?? -1 }))));
        });
      const name = `darsena-build-${randomUUID().slice(0, 8)}`;
      try {
        const credentials = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');
        await writeFile(join(config, 'config.json'), JSON.stringify({ auths: { 'ghcr.io': { auth: credentials } } }), { mode: 0o600 });
        await run(['buildx', 'create', '--name', name, '--driver', 'docker-container',
          '--driver-opt', `memory=${limits.memory}`, '--driver-opt', `cpu-quota=${limits.cpus * 100_000}`]);
        try {
          const subdirectory = context === '.' ? '' : context;
          await run(['buildx', 'build', '--builder', name, '--push', '--provenance=false',
            '--secret', 'id=GIT_AUTH_TOKEN,env=GIT_AUTH_TOKEN', '--file', dockerfile, '--tag', `${image}:${tag}`,
            ...hidden.flatMap((s) => ['--secret', `id=${s.id},env=${s.variable}`]),
            ...Object.entries(args).flatMap(([key, value]) => ['--build-arg', `${key}=${value}`]),
            ...(target ? ['--target', target] : []),
            ...cacheFrom.flatMap((from) => ['--cache-from', cache(from)]),
            '--cache-to', `${cache(image)},mode=max`,
            `https://github.com/${repo}.git#${ref}${subdirectory && `:${subdirectory}`}`]);
        } finally {
          await run(['buildx', 'rm', '--force', name]).catch((error: Error) => onLog(`Could not remove the builder: ${error.message}\n`));
        }
      } finally {
        await rm(config, { recursive: true, force: true });
      }
    },
  };
}
