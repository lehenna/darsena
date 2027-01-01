import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { BlockList, isIP } from 'node:net';
import { GITHUB } from '@deploy/adapter-github';

const tailnet = new BlockList();
tailnet.addSubnet('100.64.0.0', 10, 'ipv4');
tailnet.addSubnet('fd7a:115c:a1e0::', 48, 'ipv6');
const FORBIDDEN_PORTS = [80, 81, 443, 3000, 8080, 9443];

export function loadConfig(env: NodeJS.ProcessEnv) {
  const production = env.NODE_ENV === 'production';
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`Missing environment variable ${name}.`);
    return value;
  };

  const bind = env.BIND_ADDR ?? '127.0.0.1';
  const family = isIP(bind) === 6 ? 'ipv6' : 'ipv4';
  const loopback = bind === '127.0.0.1' || bind === '::1';
  if (!isIP(bind) || !(tailnet.check(bind, family) || (!production && loopback))) {
    throw new Error(`BIND_ADDR=${bind} is not a Tailscale IP.`);
  }
  const port = Number(env.PORT ?? 38472);
  if (!Number.isInteger(port) || port < 1024 || FORBIDDEN_PORTS.includes(port)) {
    throw new Error(`PORT=${env.PORT} is not allowed: use an uncommon port.`);
  }

  const publicUrl = new URL(env.PUBLIC_URL ?? `http://${family === 'ipv6' ? `[${bind}]` : bind}:${port}`).origin;
  const tls = env.TLS_CERT_FILE && env.TLS_KEY_FILE
    ? { cert: readFileSync(env.TLS_CERT_FILE), key: readFileSync(env.TLS_KEY_FILE) }
    : undefined;

  // Half of the server's processors, so that builds leave room for the apps.
  const buildLimits = { memory: env.BUILD_MEMORY || '4g', cpus: Number(env.BUILD_CPUS) || Math.max(1, Math.floor(availableParallelism() / 2)) };

  return {
    buildLimits,
    bind,
    port,
    publicUrl,
    tls,
    databasePath: env.DATABASE_PATH ?? '.data/dashboard.db',
    certsDir: env.CERTS_DIR ?? (production ? '/certs' : '.data/certs'),
    masterKey: readFileSync(need('MASTER_KEY_FILE')),
    webRoot: env.WEB_ROOT,
    docker: !production && env.DOCKER_PORT ? { host: '127.0.0.1', port: Number(env.DOCKER_PORT) } : { socketPath: env.DOCKER_SOCKET ?? '/var/run/docker.sock' },
    dockerCli: !production && env.DOCKER_CLI ? { command: process.execPath, prefix: [env.DOCKER_CLI] } : { command: 'docker', prefix: [] },
    helperImage: env.HELPER_IMAGE ?? 'curlimages/curl:8.11.1',
    registryUrl: !production && env.REGISTRY_URL ? env.REGISTRY_URL : undefined,
    // Another GitHub only in development, for the local simulator.
    github: production ? GITHUB : { web: env.GITHUB_WEB_URL ?? GITHUB.web, api: env.GITHUB_API_URL ?? GITHUB.api },
  };
}
export type Config = ReturnType<typeof loadConfig>;
