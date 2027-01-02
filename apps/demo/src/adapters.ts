// What plays GitHub, encryption and the server in the demo. Nothing leaves the browser.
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

/** Unencrypted: the demo only holds made-up data that disappears on reload. */
export const plainBox = {
  seal: (plain: string) => new TextEncoder().encode(plain),
  open: (sealed: Uint8Array) => new TextDecoder().decode(sealed),
};

const person = (login: string): GitHubIdentity => ({ id: Math.abs([...login].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % 1_000_000), login });
export const OWNER = { ...person('captain'), name: 'Demo Person' };

const REPOS = ['harbor/shop', 'harbor/blog'];
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const github: Deps['github'] = {
  describeApp: async () => ({ owner: 'harbor', clientId: 'Iv1.demo' }),
  authorizeUrl: () => './',
  checkSecret: async () => true,
  installUrl: async () => 'https://github.com/apps/darsena-demo/installations/new',
  identify: async () => OWNER,
  userByLogin: async (login) => person(login),
  repos: async () => REPOS.map((fullName) => ({ fullName, private: true })),
  releases: async () => ['v1.4.0', 'v1.3.2', 'v1.3.0'].map((tag, i) => ({ tag, name: tag, publishedAt: daysAgo(i * 6 + 1), prerelease: false })),
  commitOf: async () => '4f2a9c1d7b3e',
  checks: async () => ({ ok: true, detail: '' }),
  workflows: async () => [
    { name: 'CI', path: '.github/workflows/ci.yml' },
    { name: 'Desktop apps', path: '.github/workflows/desktop.yml' },
    { name: 'Lint', path: '.github/workflows/lint.yml' },
  ],
  cloneToken: async () => 'demo',
  file: async (_appId, _key, _repo, path) => (path === 'Dockerfile' ? 'FROM node:26-alpine\nEXPOSE 3000\n' : undefined),
};

const MESSAGES = [
  'INFO request served in 12 ms', 'GET /health 200', '{"level":"debug","msg":"database connection opened"}',
  'INFO order saved', '{"level":40,"msg":"slow query: 1200 ms"}', 'GET /api/products 200', 'ERROR could not send the email, it will be retried',
];

export function demoDeps(store: Deps['store']): Deps {
  const infra = fakeInfra();
  infra.cluster.push({ id: 'n2', hostname: 'two', address: '100.0.0.2', manager: false, ready: true, availability: 'active', cpus: 2, memoryBytes: 4e9, local: false });
  infra.state.images.push({ id: 'sha256:old', repository: 'ghcr.io/harbor/shop', refs: ['ghcr.io/harbor/shop:v1.2.0'] });
  const start = Date.now() - 600_000;
  const history = Array.from({ length: 600 }, (_, i) => `${new Date(start + i * 1000).toISOString()} ${MESSAGES[i % MESSAGES.length]}`);
  return {
    // The demo's repositories have no compose file.
    compose: () => [],
    store,
    tokens,
    github,
    now: () => new Date(),
    panelSnapshot: () => new Uint8Array([1]),
    resources: infra.resources,
    certificates: infra.certificates,
    issuer: infra.issuer,
    registry: infra.registry,
    builder: infra.builder,
    runner: infra.runner,
    docker: { ...infra.docker, logs: async (_name, { lines, since }) => history.filter((line) => !since || line >= since).slice(-(lines ?? history.length)).join('\n') },
    // Any management token works in the demo.
    blobgate: { call: (access, method, path, body) => infra.blobgate.call({ ...access, token: 'bga_valid' }, method, path, body) },
  };
}
