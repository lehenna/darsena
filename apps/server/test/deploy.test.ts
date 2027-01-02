import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { composeReader } from '@deploy/adapter-compose';
import { secretBox, tokens } from '@deploy/adapter-crypto';
import { sqliteStore } from '@deploy/adapter-db';
import { demux, serviceBody } from '../../../packages/adapter-docker/src/index.ts';
import {
  collectImages, createApp, createProject, deleteDomain, deploy, environmentState, listJobs, patchEnv, rollback, saveDomain, listDomains, createService, connect, disconnect, deploymentLog, serviceLogs, listConnections, overview, deleteApp, reconcilePlacement, setNodeAvailability, joinCommand, saveJob,
  createComposeApp, setCiWorkflows, renewCertificates, importData, assignRegistry, deleteRegistry, listRegistries, registryAuth, registryChoice, saveRegistry, listRequirements, meetRequirement, patchSharedEnv, tick, updateConfig, panelBackupSettings, restoreRun, runNow, savePanelBackup, startPanelBackup, type Deps, type NewComponent, type User,
} from '@deploy/core';
import { fakeInfra } from '@deploy/adapter-memory';
import { certificateFiles } from '../src/certificates.ts';
import { pack, unpack } from '../src/backup.ts';

const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const component = (over: Partial<NewComponent> = {}): NewComponent => ({
  name: 'api', image: 'ghcr.io/o/api', internalPort: 3001, source: 'release', tagTemplate: 'sha-{commit}',
  dockerfile: 'Dockerfile', context: '.', updateOrder: 'start-first', ...over,
});

function setup(over: Partial<NewComponent> = {}) {
  const infra = fakeInfra();
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const deps: Deps = {
    compose: composeReader(),
    store: sqliteStore(':memory:', secretBox(randomBytes(32))),
    tokens,
    now: () => new Date((clock += 1000)),
    registry: infra.registry,
    docker: infra.docker,
    builder: infra.builder,
    runner: infra.runner,
    panelSnapshot: () => new Uint8Array([1]),
    blobgate: infra.blobgate,
    resources: infra.resources,
    certificates: infra.certificates,
    issuer: infra.issuer,
    github: { commitOf: async () => 'abc123', cloneToken: async () => 'clone-secret' } as unknown as Deps['github'],
  };
  deps.store.saveInstallation({ org: 'o', appId: 1, clientId: 'c', clientSecret: 's', privateKey: pem, registryUser: 'u', registryToken: 'ghcr-secret' });
  const admin: User = { id: 'u', githubId: 1, login: 'ana', role: 'admin', active: true, createdAt: '' };
  deps.store.insertUser(admin);
  const project = createProject(deps, admin, { slug: 'osu', name: 'osu' });
  const app = createApp(deps, admin, project.id, { slug: 'web', repo: 'o/web', components: [component(over)] });
  const made = deps.store.components(app.id)[0]!;
  const env = (value: string, revision: number, build = false, environment = 'quality') =>
    patchEnv(deps, admin, made.id, environment, { revision, set: [{ key: 'K', value, secret: !build, build }], remove: [] });
  const advance = (ms: number) => (clock += ms);
  return { deps, infra, admin, app, component: made, env, advance };
}

test('deploys by digest, flags pending changes and rolls back with the variables of that time', async () => {
  const { deps, infra, admin, app, component, env } = setup();
  env('value-one', 0);
  const zone = saveDomain(deps, admin, { name: 'example.com', environments: ['quality'], tls: 'custom', certificate: 'CERT', privateKey: 'PRIVATE-BYTES' });
  assert.throws(() => updateConfig(deps, admin, component.id, 'prod', { domain: 'a.example.com', replicas: 1, tailnetOnly: false }), /enabled for prod/);
  updateConfig(deps, admin, component.id, 'quality', { domain: 'a.example.com', replicas: 2, tailnetOnly: true });
  const first = await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' });
  const spec = infra.services.get('osu_web_api_quality')!;
  assert.equal(spec.image, 'ghcr.io/o/api:sha-abc123@sha256:sha-abc123');
  assert.equal(spec.env.K, 'value-one');
  assert.deepEqual(spec.certificate, { mode: 'custom', base: 'example.com' });
  assert.throws(() => deleteDomain(deps, admin, zone.id), /is in use/);

  let state = await environmentState(deps, admin, app.id, 'quality');
  assert.equal(state.deployments[0]!.status, 'succeeded');
  assert.equal(state.components[0]!.pending, false);
  assert.ok(!JSON.stringify(state).includes('value-one'), 'the history does not expose variables');

  env('value-two', 1);
  state = await environmentState(deps, admin, app.id, 'quality');
  assert.equal(state.components[0]!.pending, true);
  await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v2' });
  assert.equal(infra.services.get(spec.name)!.env.K, 'value-two');
  await environmentState(deps, admin, app.id, 'quality');

  const back = await rollback(deps, admin, first.id);
  assert.equal(deps.store.deployment(back.id)!.rollbackOf, first.id);
  assert.equal(infra.services.get(spec.name)!.env.K, 'value-one');
});

test('protected environments ask for confirmation, deployments do not overlap and failures show', async () => {
  const { deps, infra, admin, app, advance } = setup();
  await assert.rejects(deploy(deps, admin, app.id, 'prod', { releaseTag: 'v1' }), /osu\/web/);
  await assert.rejects(deploy(deps, { ...admin, role: 'viewer' }, app.id, 'quality', { releaseTag: 'v1' }), /does not exist|role/);

  infra.state.healthy = false;
  await deploy(deps, admin, app.id, 'prod', { releaseTag: 'v1', confirm: 'osu/web' });
  await assert.rejects(deploy(deps, admin, app.id, 'prod', { releaseTag: 'v2', confirm: 'osu/web' }), /in progress/);
  advance(11 * 60_000);
  assert.equal((await environmentState(deps, admin, app.id, 'prod')).deployments[0]!.status, 'failed');
});

test('the panel builds once per environment and variables, without leaking tokens to the log', async () => {
  const { deps, infra, admin, app, env } = setup({ source: 'build' });
  env('https://api.quality', 0, true);
  const first = await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' });
  assert.equal(deps.store.deployment(first.id)!.status, 'building');
  await first.done;
  assert.equal(infra.builds.length, 1);
  assert.deepEqual(infra.builds[0]!.args, { K: 'https://api.quality' });
  const spec = infra.services.get('osu_web_api_quality')!;
  assert.match(spec.image, /:v1-quality-[a-z0-9]{10}@sha256:/);
  assert.equal(spec.env.K, undefined, 'build variables do not reach the container');
  const log = deps.store.deploymentLog(first.id);
  assert.ok(log.includes('***') && !log.includes('-secret'));

  await environmentState(deps, admin, app.id, 'quality');
  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;
  assert.equal(infra.builds.length, 1, 'the published image is reused');
});

test('a secret build variable reaches the build as a secret and changing it rebuilds', async () => {
  const { deps, infra, admin, app, component } = setup({ source: 'build', buildSecrets: { npm_token: 'NPM_TOKEN' } });
  const send = async () => (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;
  await assert.rejects(send(), /needs the build variable/);
  const put = (value: string, revision: number) =>
    patchEnv(deps, admin, component.id, 'quality', { revision, set: [{ key: 'NPM_TOKEN', value, secret: true, build: true }], remove: [] });
  put('first-token', 0);
  await send();
  assert.deepEqual(infra.builds[0]!.args, {});
  assert.deepEqual(infra.builds[0]!.secrets, { NPM_TOKEN: 'first-token', npm_token: 'first-token' });
  assert.equal(infra.services.get('osu_web_api_quality')!.env.NPM_TOKEN, undefined);
  await environmentState(deps, admin, app.id, 'quality');
  put('second-token', 1);
  await send();
  assert.equal(infra.builds.length, 2);
});

test('a domain over DNS asks for a wildcard certificate, retries later and hides its token', async () => {
  const { deps, infra, admin } = setup();
  const save = () => saveDomain(deps, admin, { name: 'private.example.com', environments: ['quality'], tls: 'dns', dnsToken: 'dns-secret' });
  deps.issuer = { issue: async () => { throw new Error('denied for dns-secret'); } };
  assert.ok(!JSON.stringify(save()).includes('dns-secret'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(listDomains(deps).find((d) => d.name === 'private.example.com')!.certificateError, 'denied for ***');

  deps.issuer = infra.issuer;
  await renewCertificates(deps);
  assert.equal(infra.issued.length, 0, 'a failure is not retried at once');
  const id = listDomains(deps).find((d) => d.name === 'private.example.com')!.id;
  saveDomain(deps, admin, { name: 'private.example.com', environments: ['quality'], tls: 'dns' }, id);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(infra.issued, [['private.example.com', '*.private.example.com']]);
  assert.ok(infra.published.includes('private.example.com'));
});

test('a database with a volume is backed up and the copies expire', async () => {
  const { deps, infra, admin, app, component: db, advance } = setup({
    image: 'postgres', source: 'fixed', fixedTag: '18-alpine', volumePath: '/var/lib/postgresql', internalPort: undefined,
  });
  assert.throws(() => updateConfig(deps, admin, db.id, 'quality', { replicas: 2, tailnetOnly: false }), /single replica/);
  await deploy(deps, admin, app.id, 'quality', {});
  const spec = infra.services.get('osu_web_api_quality')!;
  assert.equal(spec.updateOrder, 'stop-first');
  assert.equal(spec.volume!.name, 'osu_web_api_quality_data');
  await environmentState(deps, admin, app.id, 'quality');

  saveJob(deps, admin, db.id, 'quality', {
    name: 'daily', enabled: true, schedule: { kind: 'every', amount: 1, unit: 'hours' },
    task: { type: 'backup', preset: 'postgres', s3: { url: 'http://blobgate:2563', app: 'bk', token: 'tok-secret', prefix: 'db' }, retention: { kind: 'for', amount: 90, unit: 'minutes' } },
  });
  const list = () => listJobs(deps, admin, db.id, 'quality')[0]!;
  assert.ok(!JSON.stringify(list()).includes('tok-secret'));

  const step = async (ms: number) => {
    advance(ms);
    await tick(deps);
  };
  await step(61 * 60_000);
  assert.equal(list().runs[0]!.status, 'succeeded');
  assert.match(list().runs[0]!.objectPath!, /^db\/osu_web_api_quality\/.*\.tar$/);
  assert.ok(!list().runs[0]!.log.includes('tok-secret'));
  await step(61 * 60_000);
  await step(61 * 60_000);
  const removed = infra.tasks.filter((t) => 'removed' in t);
  assert.equal(removed.length, 1, 'the expired one is deleted and the most recent stays');
  assert.equal(list().runs.filter((r) => !r.deletedAt).length, 2);
});

test('deletes only its own images unused for an hour', async () => {
  const { deps, infra, admin, app, advance } = setup();
  await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' });
  infra.state.images = [
    { id: 'live', repository: 'ghcr.io/o/api', refs: ['ghcr.io/o/api@sha256:sha-abc123'] },
    { id: 'stale', repository: 'ghcr.io/o/api', refs: ['ghcr.io/o/api@sha256:other'] },
    { id: 'foreign', repository: 'ghcr.io/lehenna/blobgate', refs: ['ghcr.io/lehenna/blobgate:0.2.0'] },
  ];
  const since = new Map<string, number>();
  assert.deepEqual(await collectImages(deps, since), []);
  advance(61 * 60_000);
  await collectImages(deps, since);
  assert.deepEqual(infra.state.removed, ['stale']);
});

test('what is asked of Docker: Traefik, public network, volume and log frames', () => {
  const base = { name: 'p_a_c_prod', componentId: 'c', component: 'c', image: 'i', replicas: 1, env: {}, network: { name: 'p_prod', alias: 'a-c' }, updateOrder: 'stop-first' as const, labels: {} };
  const labels = (over: object) => serviceBody({ ...base, tailnetOnly: false, ...over }).Labels as Record<string, string>;
  const open = labels({ domain: 'x.dev', port: 80 });
  assert.equal(open['traefik.http.routers.p_a_c_prod.rule'], 'Host(`x.dev`)');
  assert.ok(!Object.keys(open).some((k) => k.includes('middlewares')));
  assert.match(labels({ domain: 'x.dev', port: 80, tailnetOnly: true })['traefik.http.middlewares.p_a_c_prod-tailnet.ipallowlist.sourcerange']!, /100\.64/);
  const own = labels({ domain: 'api.x.dev', port: 80, certificate: { mode: 'custom', base: 'x.dev' } });
  assert.equal(own['traefik.http.routers.p_a_c_prod.tls'], 'true');
  assert.equal(own['traefik.http.routers.p_a_c_prod.tls.certresolver'], undefined);
  assert.equal(labels({})['traefik.enable'], 'false');

  const internal = serviceBody({ ...base, tailnetOnly: false, volume: { name: 'v', path: '/data' } }).TaskTemplate;
  assert.deepEqual(internal.Networks, [{ Target: 'p_prod', Aliases: ['a-c'] }]);
  assert.deepEqual(internal.ContainerSpec.Mounts, [{ Type: 'volume', Source: 'v', Target: '/data' }]);
  const frame = Buffer.concat([Buffer.from([1, 0, 0, 0, 0, 0, 0, 3]), Buffer.from('hey')]);
  assert.equal(demux(frame), 'hey');
});

test('reproduces a real service: command, healthcheck, files, aliases, www and existing volume', async () => {
  const { deps, infra, admin, app, component } = setup({
    source: 'fixed', fixedTag: '16', image: 'postgres', volumePath: '/var/lib/postgresql/data', command: 'bun run "a b.js"',
    healthcheck: { command: 'pg_isready', intervalSeconds: 5, startSeconds: 60 }, stopGraceSeconds: 60, sharedNetwork: true,
    files: [{ path: '/etc/app.conf', content: 'x=1' }],
  });
  saveDomain(deps, admin, { name: 'example.com', environments: ['quality'], tls: 'custom', certificate: 'CERT', privateKey: 'PRIVATE-BYTES' });
  updateConfig(deps, admin, component.id, 'quality', { domain: 'example.com', aliases: ['www.example.com'], volumeName: 'old', replicas: 1, tailnetOnly: false });
  await assert.rejects(deploy(deps, admin, app.id, 'quality', {}), /does not exist on one/);
  infra.state.volumes.old = { exists: true, users: ['other_postgres'] };
  // The previous attempt was left as failed and does not block.
  await assert.rejects(deploy(deps, admin, app.id, 'quality', {}), /other_postgres/);
  infra.state.volumes.old = { exists: true, users: [] };
  await deploy(deps, admin, app.id, 'quality', {});

  const spec = infra.services.get('osu_web_api_quality')!;
  const body = serviceBody(spec, { [spec.files![0]!.name]: 'cfg1' });
  const container = body.TaskTemplate.ContainerSpec as any;
  assert.deepEqual(container.Args, ['bun', 'run', 'a b.js']);
  assert.equal(container.Healthcheck.Interval, 5_000_000_000);
  assert.equal(container.Configs[0].ConfigID, 'cfg1');
  assert.equal(container.Mounts[0].Source, 'old');
  assert.deepEqual(body.TaskTemplate.Networks.at(-1), { Target: 'osu_quality', Aliases: ['web-api', 'api'] });
  assert.match((body.Labels as any)['traefik.http.routers.osu_web_api_quality.rule'], /Host\(`example.com`\) \|\| Host\(`www.example.com`\)/);
});

test('restoring asks for confirmation and does not count as a copy; the panel is backed up and recovered', async () => {
  const { deps, infra, admin, app, component } = setup({ source: 'fixed', fixedTag: '16', image: 'postgres', volumePath: '/data' });
  await deploy(deps, admin, app.id, 'quality', {});
  await environmentState(deps, admin, app.id, 'quality');
  const job = saveJob(deps, admin, component.id, 'quality', {
    name: 'db', enabled: true, schedule: { kind: 'every', amount: 1, unit: 'hours' },
    task: { type: 'backup', preset: 'postgres', s3: { url: 'http://blobgate:2563', app: 'b', token: 't', prefix: '' }, retention: { kind: 'forever' } },
  });
  await runNow(deps, admin, job.id).done;
  const copy = deps.store.jobRuns(job.id, 1)[0]!;
  assert.throws(() => restoreRun(deps, admin, job.id, copy.id, 'no'), /osu\/web/);
  await restoreRun(deps, admin, job.id, copy.id, 'osu/web').done;
  assert.ok(infra.tasks.some((t) => 'command' in t && t.command.includes('pg_restore')));
  assert.equal(deps.store.jobRuns(job.id, 1)[0]!.objectPath, undefined);

  const owner: User = { ...admin, role: 'super_admin' };
  savePanelBackup(deps, owner, { url: 'http://blobgate:2563', app: 'panel', prefix: '', token: 'tk', passphrase: 'one long sentence', time: '03:00' });
  await startPanelBackup(deps, owner).done;
  assert.equal(deps.store.panelBackup()!.copies.length, 1);
  assert.ok(!JSON.stringify(panelBackupSettings(deps, owner)).match(/tk|sentence/));

  const files = unpack(pack({ 'master.key': Buffer.from('bytes') }, 'phrase'), 'phrase');
  assert.equal(files['master.key']!.toString(), 'bytes');
  assert.throws(() => unpack(pack({}, 'phrase'), 'other'));
});

test('environments that require CI reject a red commit', async () => {
  const { deps, admin, app } = setup();
  const quality = deps.store.environments().find((e) => e.slug === 'quality')!;
  deps.store.saveEnvironment({ ...quality, requireChecks: true });
  let ok = false;
  deps.github.checks = async () => ({ ok, detail: 'test (failure)' });
  await assert.rejects(deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' }), /test \(failure\)/);
  ok = true;
  await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' });
});

test('CI is judged by the workflows the app chose, which persist', async () => {
  const { deps, admin, app } = setup();
  const quality = deps.store.environments().find((e) => e.slug === 'quality')!;
  deps.store.saveEnvironment({ ...quality, requireChecks: true });
  const asked: string[][] = [];
  deps.github.checks = async (_id, _key, _repo, _sha, workflows) => (asked.push(workflows), { ok: true, detail: '' });
  assert.deepEqual(deps.store.app(app.id)!.ciWorkflows, [], 'automatic by default');
  assert.throws(() => setCiWorkflows(deps, { ...admin, role: 'deployer' }, app.id, []), /role/);
  setCiWorkflows(deps, admin, app.id, ['.github/workflows/ci.yml']);
  assert.deepEqual(deps.store.app(app.id)!.ciWorkflows, ['.github/workflows/ci.yml']);
  await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' });
  assert.deepEqual(asked, [['.github/workflows/ci.yml']]);
});

test('an own certificate is published to disk, without exposing the key, and must cover the names', () => {
  const { deps, infra, admin, component } = setup();
  const zone = saveDomain(deps, admin, { name: 'example.com', environments: ['quality'], tls: 'custom', certificate: 'CERT', privateKey: 'PRIVATE-BYTES' });
  assert.deepEqual(infra.published, ['example.com']);
  assert.ok(!JSON.stringify([zone, listDomains(deps)]).includes('PRIVATE-BYTES'));
  assert.throws(() => updateConfig(deps, admin, component.id, 'quality', { domain: 'a.b.example.com', replicas: 1, tailnetOnly: false }), /does not cover/);
  deleteDomain(deps, admin, zone.id);
  assert.deepEqual(infra.published, []);

  const directory = mkdtempSync(join(tmpdir(), 'certs-'));
  const files = certificateFiles(directory, '/certs');
  files.publish([{ name: 'a.com', certificate: 'c', privateKey: 'k' }]);
  assert.match(readFileSync(join(directory, 'certificates.yml'), 'utf8'), /\/certs\/a\.com\.key/);
  files.publish([]);
  assert.deepEqual(readdirSync(directory), ['certificates.yml']);
  assert.throws(() => files.inspect('no', 'no', new Date()), /PEM/);
});

test('data stays on its server and services without data fail over and come back', async () => {
  const { deps, infra, admin, app, component } = setup();
  const second = { ...infra.cluster[0]!, id: 'n2', hostname: 'two', local: false };
  infra.cluster.push(second);
  updateConfig(deps, admin, component.id, 'quality', { replicas: 1, tailnetOnly: false, node: 'two', failover: true });
  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;
  const [spec] = [...infra.services.values()];
  assert.equal(spec!.node, 'two');
  await environmentState(deps, admin, app.id, 'quality');

  second.ready = false;
  await reconcilePlacement(deps);
  assert.equal(infra.placed.get(spec!.name), undefined);
  second.ready = true;
  await reconcilePlacement(deps);
  assert.equal(infra.placed.get(spec!.name), 'two');

  await assert.rejects(setNodeAvailability(deps, admin, 'n2', 'drain'), /role/);
  const owner = { ...admin, role: 'super_admin' as const };
  await assert.rejects(setNodeAvailability(deps, owner, 'n1', 'drain'), /panel/);
  assert.match(await joinCommand(deps, owner), /SWMTKN/);
});

test('connections create one user per app, add the service network and protect what is in use', async () => {
  const { deps, infra, admin, app, component } = setup();
  const service = createService(deps, admin, app.projectId, { kind: 'postgres', slug: 'data', version: '17-alpine', environment: 'quality' });
  await assert.rejects(connect(deps, admin, { componentId: component.id, environment: 'quality', serviceAppId: service.id }), /Deploy .* first/);
  await (await deploy(deps, admin, service.id, 'quality', {})).done;
  await connect(deps, admin, { componentId: component.id, environment: 'quality', serviceAppId: service.id });
  const provision = infra.tasks.at(-1) as { env: Record<string, string>; command: string };
  assert.match(provision.command, /create role/);
  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;

  const spec = [...infra.services.values()].find((s) => s.componentId === component.id)!;
  const db = [...infra.services.values()].find((s) => s.component === 'db')!;
  assert.ok(spec.env.DATABASE_URL!.startsWith(`postgres://${provision.env.NEW_USER}:`));
  assert.ok(!spec.env.DATABASE_URL!.includes(db.env.POSTGRES_PASSWORD!));
  assert.equal(spec.networks![0]!.name, db.networks![0]!.name);
  assert.equal(db.networks![0]!.alias, 'osu-data');

  const view = listConnections(deps, admin, service.id, 'quality');
  assert.equal(view.usedBy.length, 1);
  assert.ok(!JSON.stringify(view).includes(provision.env.NEW_PASSWORD!));
  await assert.rejects(deleteApp(deps, admin, service.id), /It is used by/);
  const cards = (await overview(deps, admin, 'quality'))[0]!.apps;
  assert.equal(cards.find((c) => c.id === service.id)!.backup, 'missing');
  assert.equal(cards.find((c) => c.id === app.id)!.uses[0]!.appId, service.id);

  disconnect(deps, admin, view.usedBy[0]!.id);
  assert.equal((await environmentState(deps, admin, app.id, 'quality')).components[0]!.pending, true);
  assert.throws(() => createService(deps, admin, app.projectId, { kind: 'redis', slug: 'r', version: '7-alpine', environment: 'quality', volumeName: 'old' }), /password/);
});

test('each deployment writes down its steps and logs are asked for by count or since a time', async () => {
  const { deps, infra, admin, app, component } = setup();
  const { id, done } = await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' });
  await done;
  const { log, status } = await deploymentLog(deps, admin, id);
  assert.equal(status, 'succeeded');
  assert.match(log, /==> Preparing the network/);
  assert.match(log, /new replicas running/);
  assert.match(log, /==> Deployment succeeded/);
  assert.equal((await deploymentLog(deps, admin, id)).log, log);

  const ranges: object[] = [];
  infra.docker.logs = async (_name, range) => (ranges.push(range), '');
  await serviceLogs(deps, admin, app.id, 'quality', component.id);
  await serviceLogs(deps, admin, app.id, 'quality', component.id, { lines: 9e9 });
  await serviceLogs(deps, admin, app.id, 'quality', component.id, { since: '2026-12-31T10:00:00.000Z' });
  assert.deepEqual(ranges, [{ lines: 300 }, { lines: 100_000 }, { since: '2026-12-31T10:00:00.000Z' }]);
});

test('an app described by its repository: only what changed restarts, and preparation runs first', async () => {
  const { deps, infra, admin } = setup();
  const files: Record<string, string> = {
    'darsena.compose.yml': `
services:
  api:
    build: { context: ., target: api }
    environment: { NODE_ENV: production, NAME: repo }
    x-darsena: { release_command: bun migrate.ts }
  bot:
    build: { context: ., target: bot }
    hostname: bot-{{.Task.Slot}}
    x-darsena: { version_file: bot/package.json }
`,
    'bot/package.json': '{ "version": "1.0.0" }',
  };
  let commit = 'first';
  deps.github = { commitOf: async () => commit, cloneToken: async () => 'clone-secret', file: async (_id: number, _key: string, _repo: string, path: string) => files[path] } as unknown as Deps['github'];
  const project = createProject(deps, admin, { slug: 'shop', name: 'shop' });
  const app = await createComposeApp(deps, admin, project.id, { slug: 'app', repo: 'o/shop', composeFile: 'darsena.compose.yml' });
  patchSharedEnv(deps, admin, app.id, 'quality', { revision: 0, set: [{ key: 'NAME', value: 'shared', secret: true, build: false }], remove: [] });
  const send = async (releaseTag: string) => {
    await (await deploy(deps, admin, app.id, 'quality', { releaseTag })).done;
    return (await environmentState(deps, admin, app.id, 'quality')).deployments[0]!;
  };

  assert.equal((await send('v1')).status, 'succeeded');
  const api = infra.services.get('shop_app_api_quality')!;
  const bot = infra.services.get('shop_app_bot_quality')!;
  assert.equal(api.env.NODE_ENV, 'production');
  assert.equal(api.env.NAME, 'shared');
  assert.equal(bot.hostname, 'bot-{{.Task.Slot}}');
  assert.equal(infra.tasks.length, 1, 'the pre-deploy command ran once');
  assert.deepEqual(infra.builds.map((b) => b.target), ['api', 'bot']);

  commit = 'second';
  assert.equal((await send('v2')).status, 'succeeded');
  assert.equal(infra.builds.length, 3, 'the bot keeps its image while its version does not change');
  const revision = (name: string) => infra.services.get(name)!.labels['darsena.revision'];
  assert.equal(revision(bot.name), bot.labels['darsena.revision']);
  assert.notEqual(revision(api.name), api.labels['darsena.revision']);
  assert.ok(!('darsena.deployment' in JSON.parse(JSON.stringify(serviceBody(api).TaskTemplate.ContainerSpec.Labels))));

  files['bot/package.json'] = '{ "version": "1.1.0" }';
  await send('v3');
  assert.notEqual(revision(bot.name), bot.labels['darsena.revision']);
});

test('a failing copy or pre-deploy command leaves the services as they were', async () => {
  const { deps, infra, admin, app, component } = setup({ releaseCommand: 'migrate' });
  deps.runner = { ...infra.runner, command: async () => ({ ok: false, log: 'boom' }) };
  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;
  assert.equal(deps.store.deployments(app.id, 'quality', 1)[0]!.status, 'failed');
  assert.equal(infra.services.size, 0);

  deps.runner = infra.runner;
  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;
  assert.equal(infra.services.size, 1);
  saveJob(deps, admin, component.id, 'quality', {
    name: 'copy', enabled: true, schedule: { kind: 'daily', time: '03:00' },
    task: { type: 'backup', beforeDeploy: true, preset: 'postgres', s3: { url: 'http://b', app: 'a', token: 't', prefix: '' }, retention: { kind: 'forever' } },
  });
  deps.runner = { ...infra.runner, backup: async () => ({ ok: false, log: 'no space' }) };
  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v2' })).done;
  assert.match(deps.store.deploymentLog(deps.store.deployments(app.id, 'quality', 1)[0]!.id), /The backup "copy" failed/);
});

test('a dump is loaded into a database only after typing its name', async () => {
  const { deps, infra, admin } = setup();
  const project = createProject(deps, admin, { slug: 'data', name: 'data' });
  const service = createService(deps, admin, project.id, { kind: 'postgres', slug: 'db', version: '16-alpine', environment: 'quality' });
  const file = new Uint8Array([1, 2]);
  await assert.rejects(importData(deps, admin, service.id, 'quality', file, 'data/db'), /no successful deployment/);
  await deploy(deps, admin, service.id, 'quality', {});
  await environmentState(deps, admin, service.id, 'quality');
  await assert.rejects(importData(deps, admin, service.id, 'quality', file), /data\/db/);
  assert.equal((await importData(deps, admin, service.id, 'quality', file, 'data/db')).ok, true);
  assert.deepEqual((infra.tasks.at(-1) as unknown as { file: Uint8Array }).file, file);
});

test('a database of the compose file is connected to the project service of that name, once for the app', async () => {
  const { deps, infra, admin } = setup();
  const compose = 'services:\n  api:\n    build: .\n    depends_on: [db]\n  worker:\n    build: .\n    depends_on: [db]\n  db:\n    image: postgres:16-alpine\n';
  deps.github = { commitOf: async () => 'abc', cloneToken: async () => 'clone-secret', file: async () => compose } as unknown as Deps['github'];
  const project = createProject(deps, admin, { slug: 'shop', name: 'shop' });
  const other = createProject(deps, admin, { slug: 'other', name: 'other' });
  createService(deps, admin, other.id, { kind: 'postgres', slug: 'db', version: '16-alpine', environment: 'quality' });
  const app = await createComposeApp(deps, admin, project.id, { slug: 'app', repo: 'o/shop', composeFile: 'compose.yaml' });
  const status = () => listRequirements(deps, admin, app.id, 'quality')[0]!;

  assert.equal(status().status, 'missing', 'the service of another project does not count');
  await assert.rejects(deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' }), /Connect db first/);

  const db = createService(deps, admin, project.id, { kind: 'postgres', slug: 'db', version: '16-alpine', environment: 'quality' });
  await deploy(deps, admin, db.id, 'quality', {});
  assert.equal(status().status, 'available');
  await meetRequirement(deps, admin, app.id, 'quality', 'db', 'own');
  assert.equal(status().status, 'ready');
  const [first, second] = deps.store.links();
  assert.deepEqual(first!.account, second!.account);

  await (await deploy(deps, admin, app.id, 'quality', { releaseTag: 'v1' })).done;
  assert.match(infra.services.get('shop_app_api_quality')!.env.DATABASE_URL!, /^postgres:\/\//);
});

test('an app takes its images with its own token, its project one or the default one', async () => {
  const { deps, admin, app } = setup({ source: 'build' });
  const owner = { ...admin, role: 'super_admin' as const };
  const add = (name: string, token: string) => saveRegistry(deps, owner, { name, user: name, token, isDefault: false });
  const used = () => registryAuth(deps, app.id)?.username;
  const projectId = deps.store.app(app.id)!.projectId;
  for (const existing of deps.store.registryTokens()) deps.store.deleteRegistryToken(existing.id);
  assert.equal(used(), undefined);

  await assert.rejects(add('bad', 'rejected'), /rejected that user and token/);
  const main = await add('main', 'one');
  const project = await add('project', 'two');
  const own = await add('own', 'three');
  assert.equal(main.isDefault, true);
  assert.ok(!JSON.stringify(listRegistries(deps, owner)).includes('three'));
  assert.equal(used(), 'main');
  assignRegistry(deps, owner, 'project', projectId, project.id);
  assert.equal(used(), 'project');
  assert.equal(registryChoice(deps, owner, 'app', app.id).inherited!.name, 'project');
  assignRegistry(deps, owner, 'app', app.id, own.id);
  assert.equal(used(), 'own');
  deleteRegistry(deps, owner, own.id);
  assert.equal(used(), 'project');
  deleteRegistry(deps, owner, main.id);
  assignRegistry(deps, owner, 'project', projectId, undefined);
  assert.equal(used(), 'project', 'another token becomes the default');
});
