import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { secretBox, tokens } from '@deploy/adapter-crypto';
import { sqliteStore } from '@deploy/adapter-db';
import { connectionsFor, issueBootstrapToken, type Deps, type GitHubIdentity } from '@deploy/core';
import { createApp } from '../src/app.ts';
import { fakeInfra } from '@deploy/adapter-memory';
import { loadConfig } from '../src/config.ts';

const ORIGIN = 'http://panel.test';
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const people: Record<string, GitHubIdentity> = { ana: { id: 1, login: 'ana' }, bob: { id: 2, login: 'bob' }, eve: { id: 3, login: 'eve' } };

function harness() {
  const infra = fakeInfra();
  const deps: Deps = {
    compose: () => [],
    registry: infra.registry,
    docker: infra.docker,
    builder: infra.builder,
    runner: infra.runner,
    panelSnapshot: () => new Uint8Array([1]),
    blobgate: infra.blobgate,
    resources: infra.resources,
    certificates: infra.certificates,
    issuer: infra.issuer,
    store: sqliteStore(':memory:', secretBox(randomBytes(32))),
    tokens,
    now: () => new Date(),
    github: {
      describeApp: async () => ({ owner: 'acme', clientId: 'Iv1.test' }),
      installUrl: async () => 'https://github.com/apps/test/installations/new',
      authorizeUrl: ({ state }) => `https://github.test/authorize?state=${state}`,
      checkSecret: async (_id, secret) => secret !== 'wrong',
      identify: async ({ code }) => people[code]!,
      userByLogin: async (login) => people[login],
      repos: async () => [{ fullName: 'acme/web', private: true }],
      releases: async () => [],
      commitOf: async () => 'abc123',
      checks: async () => ({ ok: true, detail: '' }),
      workflows: async () => [{ name: 'CI', path: '.github/workflows/ci.yml' }],
      cloneToken: async () => 'clone-token',
      file: async () => undefined,
    },
  };
  const app = createApp(deps, { publicUrl: ORIGIN });

  /** A browser with its own cookie jar. */
  function browser() {
    const jar = new Map<string, string>();
    return async (method: string, path: string, body?: object, origin = ORIGIN) => {
      const response = await app.request(`/api/v1${path}`, {
        method,
        headers: { origin, 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
        body: body && JSON.stringify(body),
      });
      for (const line of response.headers.getSetCookie()) {
        const [name, value] = line.split(';')[0]!.split('=');
        if (value) jar.set(name!, value);
        else jar.delete(name!);
      }
      return response;
    };
  }
  async function login(send: ReturnType<typeof browser>, who: string) {
    const start = await send('GET', '/auth/github');
    const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
    return send('GET', `/auth/github/callback?code=${who}&state=${state}`);
  }
  return { deps, infra, browser, login };
}

const form = (token: string) => ({ token, org: 'acme', appId: 7, clientId: 'Iv1.test', clientSecret: 'shh', privateKey: pem });

test('setup wizard, first super_admin and allowlist', async () => {
  const { deps, browser, login } = harness();
  const token = issueBootstrapToken(deps)!;
  const owner = browser();
  const stranger = browser();

  assert.equal((await owner('POST', '/setup', form('wrong'))).status, 403);
  assert.equal((await owner('POST', '/setup', form(token), 'http://other.test')).status, 403);
  assert.equal((await owner('POST', '/setup', form(token))).status, 204);
  assert.equal((await owner('POST', '/setup', form(token))).status, 409);

  // Another tailnet member cannot get there first without the token.
  assert.equal((await login(stranger, 'eve')).status, 403);
  assert.equal(deps.store.countUsers(), 0);

  assert.equal((await login(owner, 'ana')).status, 302);
  assert.equal((await (await owner('GET', '/me')).json()).role, 'super_admin');
  assert.equal(deps.store.bootstrapHash(), undefined);

  assert.equal((await login(stranger, 'eve')).status, 403);
  assert.equal((await stranger('GET', '/me')).status, 401);
  assert.equal(deps.store.githubApp()!.clientSecret, 'shh');
});

test('roles limit member management', async () => {
  const { deps, browser, login } = harness();
  const token = issueBootstrapToken(deps)!;
  const owner = browser();
  await owner('POST', '/setup', form(token));
  await login(owner, 'ana');

  const added = await owner('POST', '/members', { login: 'bob', role: 'admin' });
  assert.equal(added.status, 201);
  const bob = await added.json();
  const admin = browser();
  assert.equal((await login(admin, 'bob')).status, 302);

  assert.equal((await admin('POST', '/members', { login: 'eve', role: 'admin' })).status, 403);
  assert.equal((await admin('POST', '/members', { login: 'eve', role: 'viewer' })).status, 201);

  const me = await (await owner('GET', '/me')).json();
  assert.equal((await admin('DELETE', `/members/${me.id}`)).status, 403);
  assert.equal((await owner('PATCH', `/members/${me.id}`, { role: 'admin' })).status, 409);

  // Deactivating ends the open session.
  assert.equal((await owner('PATCH', `/members/${bob.id}`, { active: false })).status, 200);
  assert.equal((await admin('GET', '/me')).status, 401);
});

test('the server only listens on Tailscale and on uncommon ports', () => {
  const env = { NODE_ENV: 'production', MASTER_KEY_FILE: import.meta.filename };
  assert.throws(() => loadConfig({ ...env, BIND_ADDR: '0.0.0.0' }), /Tailscale/);
  assert.throws(() => loadConfig({ ...env, BIND_ADDR: '127.0.0.1' }), /Tailscale/);
  assert.throws(() => loadConfig({ ...env, BIND_ADDR: '100.100.100.1', PORT: '8080' }), /PORT/);
  assert.equal(loadConfig({ ...env, BIND_ADDR: '100.100.100.1' }).publicUrl, 'http://100.100.100.1:38472');
});

test('the CI workflows of an app are listed and chosen through the API', async () => {
  const { browser, login, deps } = harness();
  const ana = browser();
  await ana('POST', '/setup', form(issueBootstrapToken(deps)!));
  await login(ana, 'ana');
  const project = (await (await ana('POST', '/projects', { slug: 'p', name: 'P' })).json()) as { id: string };
  const created = (await (await ana('POST', `/projects/${project.id}/apps`, { slug: 'web', repo: 'acme/web', components: [{ name: 'web', image: 'ghcr.io/acme/web' }] })).json()) as { id: string };
  assert.deepEqual(await (await ana('GET', `/apps/${created.id}/workflows`)).json(), [{ name: 'CI', path: '.github/workflows/ci.yml' }]);
  for (const path of ['ci.yml', '.github/workflows/../x.yml', '.github/workflows/ci.txt']) {
    assert.equal((await ana('PUT', `/apps/${created.id}/ci`, { workflows: [path] })).status, 422, path);
  }
  assert.equal((await ana('PUT', `/apps/${created.id}/ci`, { workflows: ['.github/workflows/ci.yml'] })).status, 204);
  assert.deepEqual(((await (await ana('GET', `/apps/${created.id}`)).json()) as { ciWorkflows: string[] }).ciWorkflows, ['.github/workflows/ci.yml']);
});

test('variables: secrets are never read back and changes do not overwrite each other', async () => {
  const { deps, browser, login } = harness();
  const token = issueBootstrapToken(deps)!;
  const owner = browser();
  await owner('POST', '/setup', form(token));
  await login(owner, 'ana');

  const project = await (await owner('POST', '/projects', { slug: 'osu', name: 'osu' })).json();
  const created = await owner('POST', `/projects/${project.id}/apps`, { slug: 'web', repo: 'acme/web', components: [{ name: 'api', image: 'ghcr.io/acme/api' }] });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const component = (await (await owner('GET', `/apps/${id}`)).json()).components[0];
  const path = `/components/${component.id}/prod/env`;

  let response = await owner('PATCH', path, { revision: 0, set: [{ key: 'JWT', value: 'ultra-secret', secret: true }, { key: 'LOG', value: 'info', secret: false }] });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.ok(!text.includes('ultra-secret') && text.includes('info'));
  assert.equal(deps.store.envVars(component.id, 'prod')[0]!.value, 'ultra-secret');

  // Stale revision, unmasking a secret and creating without a value: rejected.
  assert.equal((await owner('PATCH', path, { revision: 0, remove: ['LOG'] })).status, 409);
  assert.equal((await owner('PATCH', path, { revision: 1, set: [{ key: 'JWT', secret: false }] })).status, 422);
  assert.equal((await owner('PATCH', path, { revision: 1, set: [{ key: 'NEW', secret: false }] })).status, 422);
  // Turning a shared variable into a secret keeps its value.
  assert.equal((await owner('PATCH', path, { revision: 1, set: [{ key: 'LOG', secret: true }] })).status, 200);
  assert.equal(deps.store.envVars(component.id, 'prod')[1]!.value, 'info');
  // Each environment is independent.
  assert.deepEqual((await (await owner('GET', `/components/${component.id}/quality/env`)).json()).variables, []);

  await owner('POST', '/members', { login: 'bob', role: 'deployer', apps: [id] });
  await owner('POST', '/members', { login: 'eve', role: 'viewer', apps: [id] });
  const deployer = browser();
  const viewer = browser();
  await login(deployer, 'bob');
  await login(viewer, 'eve');
  assert.equal((await deployer('GET', path)).status, 200);
  assert.equal((await deployer('PATCH', path, { revision: 2, remove: ['LOG'] })).status, 403);
  assert.equal((await viewer('GET', path)).status, 403);

  assert.equal((await owner('DELETE', `/projects/${project.id}`)).status, 409);
  assert.equal((await owner('DELETE', `/apps/${id}`)).status, 204);
  assert.equal(deps.store.envVars(component.id, 'prod').length, 0);
});

test('a domain can only be used once', async () => {
  const { deps, browser, login } = harness();
  const token = issueBootstrapToken(deps)!;
  const owner = browser();
  await owner('POST', '/setup', form(token));
  await login(owner, 'ana');
  const project = await (await owner('POST', '/projects', { slug: 'p', name: 'P' })).json();
  const { id } = await (await owner('POST', `/projects/${project.id}/apps`, { slug: 'a', repo: 'acme/web', components: [{ name: 'web', image: 'ghcr.io/acme/web' }] })).json();
  const component = (await (await owner('GET', `/apps/${id}`)).json()).components[0];

  const refused = await owner('PUT', `/components/${component.id}/prod/config`, { domain: 'a.example.com', replicas: 2 });
  assert.equal(refused.status, 422);
  // The values travel apart from the English template, so the interface can translate it.
  assert.deepEqual((await refused.json()).error.detail, { text: '{host} does not belong to a domain enabled for {environment}.', params: { host: 'a.example.com', environment: 'prod' } });
  assert.equal((await owner('POST', '/domains', { name: 'example.com', environments: ['quality', 'prod'], tls: 'http' })).status, 201);
  assert.equal((await owner('PUT', `/components/${component.id}/prod/config`, { domain: 'a.example.com', replicas: 2 })).status, 200);
  assert.equal((await owner('PUT', `/components/${component.id}/prod/config`, { domain: 'a.example.com', replicas: 3 })).status, 200);
  assert.equal((await owner('PUT', `/components/${component.id}/quality/config`, { domain: 'a.example.com', replicas: 1 })).status, 409);
});

test('each member sees only their apps and environments are created as needed', async () => {
  const { deps, browser, login } = harness();
  const token = issueBootstrapToken(deps)!;
  const owner = browser();
  await owner('POST', '/setup', form(token));
  await login(owner, 'ana');
  const project = await (await owner('POST', '/projects', { slug: 'p', name: 'P' })).json();
  const make = async (slug: string) =>
    (await (await owner('POST', `/projects/${project.id}/apps`, { slug, repo: 'acme/web', components: [{ name: 'web', image: 'ghcr.io/acme/web' }] })).json()).id as string;
  const mine = await make('mine');
  const other = await make('foreign');
  const bob = await (await owner('POST', '/members', { login: 'bob', role: 'deployer', apps: [mine] })).json();
  const member = browser();
  await login(member, 'bob');

  assert.deepEqual((await (await member('GET', `/projects/${project.id}`)).json()).apps.map((a: { slug: string }) => a.slug), ['mine']);
  assert.equal((await member('GET', `/apps/${other}`)).status, 404);
  assert.equal((await member('GET', `/apps/${other}/prod/state`)).status, 404);
  assert.equal((await member('GET', `/apps/${mine}`)).status, 200);
  await owner('PATCH', `/members/${bob.id}`, { apps: [] });
  assert.equal((await member('GET', `/apps/${mine}`)).status, 404);
  assert.deepEqual(await (await member('GET', '/projects')).json(), []);

  const staging = await (await owner('POST', '/environments', { slug: 'staging', name: 'Staging', requiresConfirm: false, deployRole: 'admin' })).json();
  assert.ok((await (await owner('GET', `/apps/${mine}`)).json()).components[0].environments.staging);
  assert.equal((await owner('DELETE', `/environments/${staging.id}`)).status, 422);
  assert.equal((await owner('DELETE', `/environments/${staging.id}?confirm=staging`)).status, 204);
  assert.equal((await owner('GET', `/apps/${mine}/staging/state`)).status, 404);
});

test('API tokens: scope, expiry and what they can never do', async () => {
  const { deps, browser, login } = harness();
  const owner = browser();
  await owner('POST', '/setup', form(issueBootstrapToken(deps)!));
  await login(owner, 'ana');
  const create = async (scope: string, days = 0) => (await (await owner('POST', '/tokens', { name: scope, scope, days })).json()) as { value: string; token: { id: string } };
  const read = await create('read');
  const deploy = await create('deploy');
  const full = await create('full', 30);
  const app = createApp(deps, { publicUrl: ORIGIN });
  // Without cookie or origin: as another application would.
  const call = async (token: string, method: string, path: string, body?: object) =>
    (await app.request(`/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).status;

  assert.equal(await call(read.value, 'GET', '/projects'), 200);
  assert.equal(await call(read.value, 'POST', '/projects', { slug: 'no', name: 'No' }), 403);
  assert.equal(await call(deploy.value, 'POST', '/projects', { slug: 'no', name: 'No' }), 403);
  assert.equal(await call(full.value, 'POST', '/projects', { slug: 'yes', name: 'Yes' }), 201);
  for (const [method, path] of [['GET', '/members'], ['POST', '/tokens'], ['GET', '/tokens'], ['POST', '/nodes/join'], ['PUT', '/settings/registry']] as const) {
    assert.equal(await call(full.value, method, path, method === 'GET' ? undefined : {}), 403, `${method} ${path}`);
  }
  assert.equal(await call('dsn_made_up', 'GET', '/projects'), 401);

  assert.equal((await owner('DELETE', `/tokens/${read.token.id}`)).status, 204);
  assert.equal(await call(read.value, 'GET', '/projects'), 401);
  deps.now = () => new Date(Date.now() + 31 * 86_400_000);
  assert.equal(await call(full.value, 'GET', '/projects'), 401);
});

test('connecting an app to Blobgate creates its space and token, and disconnecting removes it', async () => {
  const { deps, infra, browser, login } = harness();
  const owner = browser();
  await owner('POST', '/setup', form(issueBootstrapToken(deps)!));
  await login(owner, 'ana');
  const project = (await (await owner('POST', '/projects', { slug: 'acme', name: 'Acme' })).json()) as { id: string };
  const service = async (input: object) => (await (await owner('POST', `/projects/${project.id}/services`, { environment: 'quality', ...input })).json()) as { id: string };
  const files = await service({ kind: 'blobgate', slug: 'files', version: '0.3.0', masterKey: 'x'.repeat(32) });
  const consumer = await service({ kind: 'redis', slug: 'web', version: '7-alpine' });
  const componentId = deps.store.components(consumer.id)[0]!.id;
  const access = `/apps/${files.id}/quality/blobgate`;

  assert.equal((await owner('PUT', access, { url: 'http://blob.test', token: `bga_${'wrong'.repeat(8)}` })).status, 502);
  assert.equal((await owner('PUT', access, { url: 'http://blob.test', token: `bga_valid${'x'.repeat(30)}` })).status, 204);
  const summary = await (await owner('GET', access)).text();
  assert.match(summary, /"OVH"/);
  assert.doesNotMatch(summary, /bga_/);

  const connected = await owner('POST', '/connections', { componentId, serviceAppId: files.id, environment: 'quality' });
  assert.equal(connected.status, 201);
  assert.equal(infra.spaces.length, 1);
  const env = connectionsFor(deps, componentId, 'quality').env;
  assert.equal(env.BLOBGATE_APP, infra.spaces[0]!.slug);
  assert.equal(env.BLOBGATE_TOKEN, 'bg_app-token');
  assert.match(env.BLOBGATE_API!, /:2563$/);

  const { uses } = (await (await owner('GET', `/apps/${consumer.id}/quality/connections`)).json()) as { uses: { id: string }[] };
  // With two connections to the same Blobgate, removing one does not leave the other without a token.
  await owner('POST', '/connections', { componentId, serviceAppId: files.id, environment: 'quality', variable: 'OTHER_URL' });
  assert.equal((await owner('DELETE', `/connections/${uses[0]!.id}`)).status, 204);
  assert.equal(infra.spaceUsers.length, 1);
  const second = (await (await owner('GET', `/apps/${consumer.id}/quality/connections`)).json()) as { uses: { id: string }[] };
  assert.equal((await owner('DELETE', `/connections/${second.uses[0]!.id}`)).status, 204);
  assert.equal(infra.spaceUsers.length, 0);
  assert.equal(infra.spaces.length, 1, 'the files stay');
});

test('resources: only what nobody uses is deleted, and a volume by typing its name', async () => {
  const { deps, browser, login } = harness();
  const owner = browser();
  await owner('POST', '/setup', form(issueBootstrapToken(deps)!));
  await login(owner, 'ana');
  const project = (await (await owner('POST', '/projects', { slug: 'acme', name: 'Acme' })).json()) as { id: string };
  await owner('POST', `/projects/${project.id}/services`, { environment: 'quality', kind: 'redis', slug: 'cache', version: '7-alpine' });
  const reserved = 'acme_cache_cache_quality_data';
  await deps.resources.createVolume(reserved);

  assert.equal((await owner('POST', '/resources/volumes', { name: 'new' })).status, 204);
  assert.equal((await owner('POST', '/resources/volumes', { name: 'darsena_x' })).status, 422);
  assert.equal((await owner('DELETE', '/resources/volumes/loose')).status, 422);
  assert.equal((await owner('DELETE', '/resources/volumes/busy?confirm=busy')).status, 409);
  assert.equal((await owner('DELETE', `/resources/volumes/${reserved}?confirm=${reserved}`)).status, 409);
  assert.equal((await owner('DELETE', '/resources/networks/n-proxy')).status, 409);
  assert.equal((await owner('DELETE', '/resources/volumes/loose?confirm=loose')).status, 204);
});

test('only a super admin changes the GitHub App, and only with credentials GitHub accepts', async () => {
  const { deps, browser, login } = harness();
  const owner = browser();
  const token = issueBootstrapToken(deps)!;
  await owner('POST', '/setup', { ...form(token), registryUser: 'ana', registryToken: 'ghcr' });
  await login(owner, 'ana');
  await owner('POST', '/members', { login: 'bob', role: 'admin' });
  const admin = browser();
  await login(admin, 'bob');
  const { token: _setup, ...next } = { ...form(token), clientSecret: 'new' };

  assert.equal((await admin('PUT', '/settings/github', next)).status, 403);
  assert.notEqual((await owner('PUT', '/settings/github', { ...next, clientSecret: 'wrong' })).status, 204);
  assert.equal(deps.store.githubApp()!.clientSecret, 'shh');
  assert.equal((await owner('PUT', '/settings/github', next)).status, 204);
  assert.equal(deps.store.githubApp()!.clientSecret, 'new');
  assert.deepEqual(deps.store.registryTokens().map((r) => [r.token, r.isDefault]), [['ghcr', true]]);
  assert.deepEqual(await (await owner('GET', '/settings/github')).json(), { org: 'acme', appId: 7, clientId: 'Iv1.test' });
});
