// Lo que en la demo hace de GitHub, de cifrado y de servidor. Nada sale del navegador.
import { fakeInfra } from '@deploy/adapter-memory';
import type { Deps, GitHubIdentity, Tokens } from '@deploy/core';

const hash = (text: string) => {
  let value = 0x811c9dc5;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 0x01000193);
  return (value >>> 0).toString(36).padStart(7, '0').repeat(3);
};

const tokens: Tokens = {
  random: () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
  id: () => crypto.randomUUID(),
  hash,
  equals: (a, b) => a === b,
};

/** Sin cifrar: en la demo solo hay datos inventados que desaparecen al recargar. */
export const plainBox = {
  seal: (plain: string) => new TextEncoder().encode(plain),
  open: (sealed: Uint8Array) => new TextDecoder().decode(sealed),
};

const person = (login: string): GitHubIdentity => ({ id: Math.abs([...login].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % 1_000_000), login });
export const OWNER = { ...person('capitana'), name: 'Persona de la demo' };

const REPOS = ['muelle/tienda', 'muelle/blog'];
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const github: Deps['github'] = {
  describeApp: async () => ({ owner: 'muelle', clientId: 'Iv1.demo' }),
  authorizeUrl: () => './',
  identify: async () => OWNER,
  userByLogin: async (login) => person(login),
  repos: async () => REPOS.map((fullName) => ({ fullName, private: true })),
  releases: async () => ['v1.4.0', 'v1.3.2', 'v1.3.0'].map((tag, i) => ({ tag, name: tag, publishedAt: daysAgo(i * 6 + 1), prerelease: false })),
  commitOf: async () => '4f2a9c1d7b3e',
  checks: async () => ({ ok: true, detail: '' }),
  cloneToken: async () => 'demo',
  file: async (_appId, _key, _repo, path) => (path === 'Dockerfile' ? 'FROM node:26-alpine\nEXPOSE 3000\n' : undefined),
};

const MESSAGES = [
  'INFO petición atendida en 12 ms', 'GET /health 200', '{"level":"debug","msg":"conexión con la base abierta"}',
  'INFO pedido guardado', '{"level":40,"msg":"consulta lenta: 1200 ms"}', 'GET /api/productos 200', 'ERROR no se pudo enviar el correo, se reintentará',
];

export function demoDeps(store: Deps['store']): Deps {
  const infra = fakeInfra();
  infra.cluster.push({ id: 'n2', hostname: 'dos', address: '100.0.0.2', manager: false, ready: true, availability: 'active', cpus: 2, memoryBytes: 4e9, local: false });
  infra.state.images.push({ id: 'sha256:vieja', repository: 'ghcr.io/muelle/tienda', refs: ['ghcr.io/muelle/tienda:v1.2.0'] });
  const start = Date.now() - 600_000;
  const history = Array.from({ length: 600 }, (_, i) => `${new Date(start + i * 1000).toISOString()} ${MESSAGES[i % MESSAGES.length]}`);
  return {
    store,
    tokens,
    github,
    now: () => new Date(),
    panelSnapshot: () => new Uint8Array([1]),
    resources: infra.resources,
    certificates: infra.certificates,
    registry: infra.registry,
    builder: infra.builder,
    runner: infra.runner,
    docker: { ...infra.docker, logs: async (_name, { lines, since }) => history.filter((line) => !since || line >= since).slice(-(lines ?? history.length)).join('\n') },
    // En la demo sirve cualquier token de gestión.
    blobgate: { call: (access, method, path, body) => infra.blobgate.call({ ...access, token: 'bga_valido' }, method, path, body) },
  };
}
