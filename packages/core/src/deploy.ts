import { confirmAction, requireApp, requireEnvironment, requireRole } from './access.ts';
import { DomainError, splitCommand, type App, type Component, type Deployment, type Environment, type RegistryAuth, type ServiceSpec, type User } from './domain.ts';
import { certificateFor, domainFor } from './domains.ts';
import { connectionsFor, serviceAlias, serviceNetwork } from './links.ts';
import { msg, render, type Message } from './message.ts';
import type { BuildRequest, Deps } from './ports.ts';

const TIMEOUT_MS = 10 * 60_000;
const MAX_FAILURES = 3;
const LOG_LIMIT = 500_000;
export const DEPLOYMENT_LABEL = 'darsena.deployment';

export function githubApp({ store }: Deps) {
  const value = store.githubApp();
  if (!value) throw new DomainError('not_initialized', 'The initial setup is not complete.');
  return value;
}
export function registryAuth(deps: Deps): RegistryAuth | undefined {
  const { registryUser, registryToken } = githubApp(deps);
  return registryUser && registryToken ? { username: registryUser, password: registryToken } : undefined;
}

/** Docker limits service names to 63 characters. */
export function serviceName(deps: Deps, parts: string[]) {
  const full = parts.join('_');
  return full.length <= 63 ? full : `${full.slice(0, 54)}_${deps.tokens.hash(full).slice(0, 8).toLowerCase()}`;
}

export async function listReleases(deps: Deps, actor: User, appId: string) {
  const app = requireApp(deps, actor, appId);
  const { appId: id, privateKey } = githubApp(deps);
  return deps.github.releases(id, privateKey, app.repo);
}

interface PendingBuild { componentIds: string[]; request: Omit<BuildRequest, 'gitToken' | 'auth' | 'onLog'> }

async function plan(deps: Deps, app: App, projectSlug: string, environment: Environment, releaseTag: string | undefined) {
  const { store, github, registry } = deps;
  const components = store.components(app.id);
  const { appId, privateKey } = githubApp(deps);
  const auth = registryAuth(deps);
  if (!releaseTag && components.some((c) => c.source !== 'fixed')) throw new DomainError('invalid_config', 'Choose a release.');
  const gated = requireEnvironment(deps, environment).requireChecks && components.some((c) => c.source !== 'fixed');
  const needsCommit = gated || components.some((c) => c.source === 'build' || (c.source === 'release' && c.tagTemplate.includes('{commit}')));
  const commit = needsCommit ? await github.commitOf(appId, privateKey, app.repo, releaseTag!) : '';
  if (gated) {
    const checks = await github.checks(appId, privateKey, app.repo, commit);
    if (!checks.ok) throw new DomainError('invalid_config', 'CI for {release} is not passing: {detail}', { release: releaseTag!, detail: checks.detail });
  }
  // Component names used by other apps of the project: there the short alias would be ambiguous.
  const taken = new Set(store.apps(app.projectId).filter((a) => a.id !== app.id).flatMap((a) => store.components(a.id).map((c) => c.name)));

  const nodes = await deps.docker.nodes();
  const previous = store.deployments(app.id, environment, 20).find((d) => d.status === 'succeeded');
  const revisions: Record<string, number> = {};
  const services: ServiceSpec[] = [];
  const builds: PendingBuild[] = [];
  for (const component of components) {
    const variables = store.envVars(component.id, environment);
    const config = store.config(component.id, environment);
    const tag = imageTag(deps, app, component, environment, releaseTag ?? '', commit, variables);
    const digest = await registry.digest(component.image, tag, auth);
    if (!digest && component.source !== 'build') throw new DomainError('image_missing', 'The image {image} is not published.', { image: `${component.image}:${tag}` });
    if (!digest) {
      if (!auth) throw new DomainError('invalid_config', 'Building images needs the GHCR token (Settings).');
      const same = builds.find((b) => b.request.image === component.image && b.request.tag === tag);
      if (same) same.componentIds.push(component.id);
      else builds.push({
        componentIds: [component.id],
        request: {
          image: component.image, tag, repo: app.repo, ref: commit, dockerfile: component.dockerfile, context: component.context,
          args: Object.fromEntries(variables.filter((v) => v.build).map((v) => [v.key, v.value])),
        },
      });
    }
    const name = serviceName(deps, [projectSlug, app.slug, component.name, environment]);
    // Data does not travel between servers: when unset, it stays where it was.
    let node = config.node;
    if (component.volumePath) {
      node ??= previous?.services.find((s) => s.componentId === component.id)?.node ?? (nodes.length === 1 ? nodes[0]!.hostname : undefined);
      if (!node) throw new DomainError('invalid_config', 'Choose which server holds the data of {component} (Configuration tab).', { component: component.name });
    }
    revisions[component.id] = config.revision;
    const linked = connectionsFor(deps, component.id, environment);
    const alias = serviceAlias(deps, app.id);
    services.push({
      name,
      componentId: component.id,
      component: component.name,
      image: digest ? `${component.image}:${tag}@${digest}` : `${component.image}:${tag}`,
      replicas: component.volumePath ? Math.min(config.replicas, 1) : config.replicas,
      env: { ...Object.fromEntries(variables.filter((v) => !v.build).map((v) => [v.key, v.value])), ...linked.env },
      networks: [...(alias ? [{ name: serviceNetwork(deps, app.id, environment), alias }] : []), ...linked.networks],
      network: { name: `${projectSlug}_${environment}`, alias: `${app.slug}-${component.name}`, shortAlias: taken.has(component.name) ? undefined : component.name },
      port: component.internalPort,
      domain: config.domain,
      certificate: config.domain ? certificateFor(store.domains(), config.domain, environment) : undefined,
      aliases: config.domain ? config.aliases : [],
      command: component.command ? splitCommand(component.command) : undefined,
      healthcheck: component.healthcheck,
      stopGraceSeconds: component.stopGraceSeconds,
      sharedNetwork: component.sharedNetwork,
      // Docker configs cannot be edited: the name changes with the content.
      files: component.files?.map((f) => ({ ...f, name: `${name.slice(0, 50)}_${deps.tokens.hash(f.path + f.content).replace(/[^a-z0-9]/gi, '').slice(0, 10)}` })),
      tailnetOnly: config.tailnetOnly,
      updateOrder: component.updateOrder,
      volume: component.volumePath
        ? { name: config.volumeName ?? `${name}_data`, path: component.volumePath, external: !!config.volumeName }
        : undefined,
      node,
      failover: !component.volumePath && config.failover,
      labels: { 'darsena.managed': 'true', 'darsena.app': app.id, 'darsena.environment': environment },
    });
  }
  return { services, revisions, builds };
}

/** A built image depends on the commit, the environment and its build variables. */
function imageTag(deps: Deps, app: App, component: Component, environment: Environment, release: string, commit: string, variables: { key: string; value: string; build: boolean }[]) {
  if (component.source === 'fixed') return component.fixedTag!;
  if (component.source === 'release') return component.tagTemplate.replaceAll('{tag}', release).replaceAll('{commit}', commit);
  const inputs = JSON.stringify([app.repo, commit, component.dockerfile, component.context, variables.filter((v) => v.build).map((v) => [v.key, v.value])]);
  const hash = deps.tokens.hash(inputs).replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase();
  return `${release.replace(/[^\w.-]/g, '-').slice(0, 80)}-${environment}-${hash}`;
}

/** One timestamped line per step; secrets arrive already masked. */
function record({ store, now }: Deps, id: string, text: string) {
  const stamped = text.split('\n').filter(Boolean).map((line) => `${now().toISOString()} ${line}\n`).join('');
  store.setDeploymentLog(id, (store.deploymentLog(id) + stamped).slice(-LOG_LIMIT));
}

/** Gathers the build output into whole lines and saves it at most twice a second. */
function recorder(deps: Deps, id: string, secrets: () => string[]) {
  let partial = '';
  let waiting = '';
  let saved = 0;
  const flush = () => {
    if (waiting) record(deps, id, waiting);
    waiting = '';
    saved = Date.now();
  };
  const write = (text: string) => {
    const lines = (partial + text).split(/\r?\n/);
    partial = lines.pop()!;
    for (let line of lines) {
      for (const secret of secrets()) line = line.replaceAll(secret, '***');
      waiting += `${line}\n`;
    }
    if (Date.now() - saved > 500) flush();
  };
  return { write, flush };
}

/** Updates the state of a deployment in progress by looking at what Docker is doing. */
export async function refresh(deps: Deps, deployment: Deployment): Promise<Deployment> {
  if (deployment.status !== 'running') return deployment;
  const { store, docker, now } = deps;
  const statuses = await Promise.all(deployment.services.map((s) => docker.status(s.name, deployment.id)));

  let status: Deployment['status'] | undefined;
  let message: Message | undefined;
  if (statuses.some((s) => s.updateState?.startsWith('rollback'))) {
    status = 'rolled_back';
    message = msg('The new replicas failed and Swarm went back to the previous version.');
  } else if (statuses.some((s) => s.updateState === 'paused' || s.failures >= MAX_FAILURES)) {
    status = 'failed';
    message = msg('The new replicas do not stay up. Check the logs.');
  } else if (statuses.every((s, i) => s.exists && s.current >= deployment.services[i]!.replicas)) {
    status = 'succeeded';
  } else if (now().getTime() - Date.parse(deployment.createdAt) > TIMEOUT_MS) {
    status = 'failed';
    message = msg('It did not finish in 10 minutes.');
  }
  const progress = deployment.services.map((s, i) => `==> ${s.component}: ${statuses[i]!.current}/${s.replicas} new replicas running`);
  const known = store.deploymentLog(deployment.id);
  for (const line of progress) {
    // Only when it differs from the last thing recorded for that component.
    const prefix = line.slice(0, line.indexOf(':') + 1);
    const last = known.split('\n').findLast((l) => l.includes(prefix));
    if (!last?.endsWith(line)) record(deps, deployment.id, line);
  }
  if (!status) return deployment;
  if (status === 'succeeded') record(deps, deployment.id, '==> Deployment succeeded.');
  else {
    record(deps, deployment.id, `ERROR ${render(message!)}`);
    // What each service wrote usually explains the failure.
    for (const service of deployment.services) {
      const output = await docker.logs(service.name, { lines: 30 }).catch(() => '');
      if (output) record(deps, deployment.id, `==> Last lines of ${service.component}:\n${output.replace(/^\S+Z /gm, '')}`);
    }
  }
  const next = { ...deployment, status, message, finishedAt: now().toISOString() };
  store.saveDeployment(next);
  return next;
}

async function apply(deps: Deps, deployment: Deployment) {
  const auth = registryAuth(deps);
  // Two services over the same data corrupt it; a mistyped name would start empty.
  const live = deps.store.deployments(deployment.appId, deployment.environment, 20).find((d) => d.status === 'succeeded');
  for (const { componentId, component, name, volume, node } of deployment.services) {
    if (!volume) continue;
    // Changing servers without naming a volume would start with empty data.
    const before = live?.services.find((s) => s.componentId === componentId)?.node;
    if (!volume.external && before && before !== node) {
      throw new DomainError('conflict', 'The data of {component} is on {before}. Restore a copy on {node} and name that volume.', { component, before, node: node! });
    }
    if (!volume.external) continue;
    const { exists, users } = await deps.docker.volume(volume.name, node);
    if (!exists) throw new DomainError('conflict', 'The volume "{volume}" does not exist on {node}.', { volume: volume.name, node: node ?? msg('the server', {}) });
    const others = users.filter((user) => user !== name);
    if (others.length) throw new DomainError('conflict', 'The volume "{volume}" is used by {users}. Stop that service first.', { volume: volume.name, users: others.join(', ') });
  }
  record(deps, deployment.id, `==> Preparing the network ${deployment.services[0]!.network.name}`);
  await deps.docker.ensureNetwork(deployment.services[0]!.network.name);
  for (const service of deployment.services) {
    record(deps, deployment.id, `==> Applying ${service.component}: ${service.image.split('@')[0]}`);
    for (const network of service.networks ?? []) await deps.docker.ensureNetwork(network.name);
    await deps.docker.apply(service, auth);
  }
  record(deps, deployment.id, '==> Docker is pulling the image and starting the replicas.');
}

const failure = (error: unknown) => (error instanceof DomainError ? error.detail : msg('Docker rejected the deployment.'));

/** Builds run one at a time so they do not take CPU from the apps. */
let queue: Promise<unknown> = Promise.resolve();

async function buildAndApply(deps: Deps, deployment: Deployment, repo: string, builds: PendingBuild[]) {
  const { store, builder, registry, github, now } = deps;
  const { appId, privateKey } = githubApp(deps);
  const auth = registryAuth(deps)!;
  let secrets = [auth.password];
  const { write: onLog, flush } = recorder(deps, deployment.id, () => secrets);
  try {
    for (const { componentIds, request } of builds) {
      const gitToken = await github.cloneToken(appId, privateKey, repo);
      secrets = [auth.password, gitToken];
      onLog(`==> Building ${request.image}:${request.tag}\n`);
      await builder.build({ ...request, gitToken, auth, onLog });
      onLog(`\n==> Image published: ${request.image}:${request.tag}\n`);
      flush();
      const digest = await registry.digest(request.image, request.tag, auth);
      if (!digest) throw new DomainError('image_missing', 'The build finished but the image does not show up in GHCR.');
      for (const service of deployment.services.filter((s) => componentIds.includes(s.componentId))) {
        service.image = `${request.image}:${request.tag}@${digest}`;
      }
    }
    const running: Deployment = { ...deployment, status: 'running', createdAt: now().toISOString() };
    store.saveDeployment(running);
    flush();
    await apply(deps, running);
  } catch (error) {
    onLog(`\nERROR ${error instanceof Error ? error.message : 'The build failed.'}\n`);
    flush();
    store.saveDeployment({ ...deployment, status: 'failed', message: error instanceof DomainError ? error.detail : msg('The build failed. Check the log.'), finishedAt: now().toISOString() });
  }
}

type Draft = Pick<Deployment, 'appId' | 'environment' | 'releaseTag' | 'services' | 'envRevisions' | 'rollbackOf'>;

async function launch(deps: Deps, actor: User, draft: Draft, repo: string, builds: PendingBuild[]) {
  const { store, tokens, now } = deps;
  const [latest] = store.deployments(draft.appId, draft.environment, 1);
  if (latest) await refresh(deps, latest);

  const id = tokens.id();
  const deployment: Deployment = {
    ...draft,
    id,
    status: builds.length ? 'building' : 'running',
    createdBy: actor.login,
    createdAt: now().toISOString(),
    services: draft.services.map((s) => ({ ...s, labels: { ...s.labels, [DEPLOYMENT_LABEL]: id } })),
  };
  store.transaction(() => {
    const busy = store.deployments(draft.appId, draft.environment, 1)[0]?.status;
    if (busy === 'running' || busy === 'building') throw new DomainError('conflict', 'There is already a deployment in progress in this environment.');
    store.insertDeployment(deployment);
    store.audit(deployment.createdAt, actor.id, draft.rollbackOf ? 'deployment.rollback' : 'deployment.created', `${draft.appId}:${draft.environment}:${draft.releaseTag}`);
  });

  let done: Promise<unknown> = Promise.resolve();
  if (builds.length) {
    done = queue = queue.then(() => buildAndApply(deps, deployment, repo, builds)).catch((error) => console.error(error));
  } else {
    try {
      await apply(deps, deployment);
    } catch (error) {
      record(deps, id, `ERROR ${render(failure(error))}`);
      store.saveDeployment({ ...deployment, status: 'failed', message: failure(error), finishedAt: now().toISOString() });
      throw error;
    }
  }
  return { id, done };
}

function requireDeploy(deps: Deps, actor: User, appId: string, environment: Environment) {
  const app = requireApp(deps, actor, appId);
  requireRole(actor, requireEnvironment(deps, environment).deployRole);
  return app;
}

export async function deploy(deps: Deps, actor: User, appId: string, environment: Environment, input: { releaseTag?: string; confirm?: string }) {
  const app = requireDeploy(deps, actor, appId, environment);
  confirmAction(deps, appId, environment, input.confirm);
  const project = deps.store.project(app.projectId)!;
  if (!deps.store.components(appId).length) throw new DomainError('invalid_config', 'The app has no components.');
  const { services, revisions, builds } = await plan(deps, app, project.slug, environment, input.releaseTag);
  return launch(deps, actor, { appId, environment, releaseTag: input.releaseTag ?? 'fixed', services, envRevisions: revisions }, app.repo, builds);
}

/** Applies again the image, variables and configuration of an earlier deployment. */
export async function rollback(deps: Deps, actor: User, deploymentId: string, confirm?: string) {
  const target = deps.store.deployment(deploymentId);
  if (!target) throw new DomainError('not_found', 'The deployment does not exist.');
  const app = requireDeploy(deps, actor, target.appId, target.environment);
  if (target.status !== 'succeeded') throw new DomainError('conflict', 'You can only return to a successful deployment.');
  confirmAction(deps, target.appId, target.environment, confirm);
  const { appId, environment, releaseTag, services, envRevisions } = target;
  return launch(deps, actor, { appId, environment, releaseTag, services, envRevisions, rollbackOf: target.id }, app.repo, []);
}

export async function environmentState(deps: Deps, actor: User, appId: string, environment: Environment) {
  requireApp(deps, actor, appId);
  requireEnvironment(deps, environment);
  const { store, docker } = deps;
  const history = store.deployments(appId, environment, 20);
  if (history[0]) history[0] = await refresh(deps, history[0]);
  const live = history.find((d) => d.status === 'succeeded');

  const components = await Promise.all(store.components(appId).map(async (component) => {
    const service = history[0]?.services.find((s) => s.componentId === component.id);
    const status = service ? await docker.status(service.name, history[0]!.id) : undefined;
    const applied = live?.services.find((s) => s.componentId === component.id);
    const config = store.config(component.id, environment);
    const pending = !!live && (!applied || live.envRevisions[component.id] !== config.revision
      || (!component.volumePath && applied.replicas !== config.replicas)
      || (applied.aliases ?? []).join() !== (config.domain ? config.aliases : []).join()
      || (!!component.volumePath && !!config.volumeName && applied.volume?.name !== config.volumeName)
      || (!!config.node && applied.node !== config.node)
      || (!component.volumePath && (applied.node !== config.node || (!!config.node && applied.failover !== config.failover)))
      || applied.domain !== config.domain || applied.tailnetOnly !== config.tailnetOnly
      || applied.certificate?.mode !== (config.domain ? domainFor(store.domains(), config.domain)?.tls : undefined));
    return { componentId: component.id, running: status?.running ?? 0, desired: status?.desired ?? 0, pending };
  }));

  return {
    liveRelease: live?.releaseTag,
    components,
    // The spec carries the variables: it never leaves the server.
    deployments: history.map(({ services, envRevisions, appId: _app, environment: _env, ...summary }) => ({
      ...summary,
      images: services.map((s) => s.image),
    })),
  };
}

export async function deploymentLog(deps: Deps, actor: User, deploymentId: string) {
  const deployment = deps.store.deployment(deploymentId);
  if (!deployment) throw new DomainError('not_found', 'The deployment does not exist.');
  requireApp(deps, actor, deployment.appId, 'deployer');
  // Reading the log also advances the state: that is how the steps show up live.
  const { status } = await refresh(deps, deployment);
  return { log: deps.store.deploymentLog(deploymentId), status };
}

function deployedService(deps: Deps, appId: string, environment: Environment, componentId: string) {
  const service = deps.store.deployments(appId, environment, 20)
    .flatMap((d) => d.services).find((s) => s.componentId === componentId);
  if (!service) throw new DomainError('not_found', 'That component has not been deployed here yet.');
  return service;
}

const MAX_LINES = 100_000;
export async function serviceLogs(deps: Deps, actor: User, appId: string, environment: Environment, componentId: string, range: { lines?: number; since?: string } = {}) {
  requireApp(deps, actor, appId, 'deployer');
  const { name } = deployedService(deps, appId, environment, componentId);
  if (range.since && !Number.isNaN(Date.parse(range.since))) return deps.docker.logs(name, { since: range.since });
  return deps.docker.logs(name, { lines: Math.min(Math.max(Math.trunc(range.lines || 300), 1), MAX_LINES) });
}

export async function restartComponent(deps: Deps, actor: User, appId: string, environment: Environment, componentId: string, confirm?: string) {
  requireDeploy(deps, actor, appId, environment);
  confirmAction(deps, appId, environment, confirm);
  const service = deployedService(deps, appId, environment, componentId);
  await deps.docker.restart(service.name);
  deps.store.audit(deps.now().toISOString(), actor.id, 'service.restarted', service.name);
}

/** Deleting an app stops its services; data volumes stay. */
export async function deleteApp(deps: Deps, actor: User, appId: string, confirm?: string) {
  const app = requireApp(deps, actor, appId, 'admin');
  const { store, docker, now } = deps;
  const users = store.links().filter((l) => l.serviceAppId === appId).flatMap((l) => {
    const component = store.component(l.componentId);
    const other = component && store.app(component.appId);
    return other ? [other.slug] : [];
  });
  if (users.length) throw new DomainError('conflict', 'It is used by: {users}. Disconnect them before deleting it.', { users: [...new Set(users)].join(', ') });
  const deployed = store.environments().filter((e) => store.deployments(appId, e.slug, 1).length);
  for (const e of deployed.filter((d) => d.requiresConfirm)) confirmAction(deps, appId, e.slug, confirm);
  if (deployed.length) await docker.removeServices({ app: appId });
  store.transaction(() => {
    store.deleteApp(appId);
    store.audit(now().toISOString(), actor.id, 'app.deleted', app.slug);
  });
}
