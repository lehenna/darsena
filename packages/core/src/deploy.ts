import { confirmAction, requireApp, requireEnvironment, requireRole } from './access.ts';
import { DomainError, splitCommand, type App, type Component, type Deployment, type Environment, type RegistryAuth, type ServiceSpec, type User } from './domain.ts';
import { certificateFor, domainFor } from './domains.ts';
import { connectionsFor, serviceAlias, serviceNetwork } from './links.ts';
import type { BuildRequest, Deps } from './ports.ts';

const TIMEOUT_MS = 10 * 60_000;
const MAX_FAILURES = 3;
const LOG_LIMIT = 500_000;
export const DEPLOYMENT_LABEL = 'darsena.deployment';

export function githubApp({ store }: Deps) {
  const value = store.githubApp();
  if (!value) throw new DomainError('not_initialized', 'Falta completar la configuración inicial.');
  return value;
}
export function registryAuth(deps: Deps): RegistryAuth | undefined {
  const { registryUser, registryToken } = githubApp(deps);
  return registryUser && registryToken ? { username: registryUser, password: registryToken } : undefined;
}

/** Docker limita los nombres de servicio a 63 caracteres. */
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
  if (!releaseTag && components.some((c) => c.source !== 'fixed')) throw new DomainError('invalid_config', 'Elige una release.');
  const gated = requireEnvironment(deps, environment).requireChecks && components.some((c) => c.source !== 'fixed');
  const needsCommit = gated || components.some((c) => c.source === 'build' || (c.source === 'release' && c.tagTemplate.includes('{commit}')));
  const commit = needsCommit ? await github.commitOf(appId, privateKey, app.repo, releaseTag!) : '';
  if (gated) {
    const checks = await github.checks(appId, privateKey, app.repo, commit);
    if (!checks.ok) throw new DomainError('invalid_config', `El CI de ${releaseTag} no está en verde: ${checks.detail}`);
  }
  // Nombres de componente que usan otras apps del proyecto: ahí el alias corto sería ambiguo.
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
    if (!digest && component.source !== 'build') throw new DomainError('image_missing', `La imagen ${component.image}:${tag} no está publicada.`);
    if (!digest) {
      if (!auth) throw new DomainError('invalid_config', 'Para construir imágenes falta el token de GHCR (Ajustes).');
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
    // Los datos no viajan entre servidores: sin elegir, se quedan donde estaban.
    let node = config.node;
    if (component.volumePath) {
      node ??= previous?.services.find((s) => s.componentId === component.id)?.node ?? (nodes.length === 1 ? nodes[0]!.hostname : undefined);
      if (!node) throw new DomainError('invalid_config', `Elige en qué servidor viven los datos de ${component.name} (pestaña Configuración).`);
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
      // Los Docker config no se editan: el nombre cambia con el contenido.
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

/** Una imagen construida depende del commit, del entorno y de sus variables de build. */
function imageTag(deps: Deps, app: App, component: Component, environment: Environment, release: string, commit: string, variables: { key: string; value: string; build: boolean }[]) {
  if (component.source === 'fixed') return component.fixedTag!;
  if (component.source === 'release') return component.tagTemplate.replaceAll('{tag}', release).replaceAll('{commit}', commit);
  const inputs = JSON.stringify([app.repo, commit, component.dockerfile, component.context, variables.filter((v) => v.build).map((v) => [v.key, v.value])]);
  const hash = deps.tokens.hash(inputs).replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase();
  return `${release.replace(/[^\w.-]/g, '-').slice(0, 80)}-${environment}-${hash}`;
}

/** Una línea con hora por paso; lo que ya es secreto llega tapado. */
function record({ store, now }: Deps, id: string, text: string) {
  const stamped = text.split('\n').filter(Boolean).map((line) => `${now().toISOString()} ${line}\n`).join('');
  store.setDeploymentLog(id, (store.deploymentLog(id) + stamped).slice(-LOG_LIMIT));
}

/** Junta la salida del build en líneas enteras y la guarda como mucho dos veces por segundo. */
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

/** Actualiza el estado de un despliegue en curso mirando lo que hace Docker. */
export async function refresh(deps: Deps, deployment: Deployment): Promise<Deployment> {
  if (deployment.status !== 'running') return deployment;
  const { store, docker, now } = deps;
  const statuses = await Promise.all(deployment.services.map((s) => docker.status(s.name, deployment.id)));

  let status: Deployment['status'] | undefined;
  let message: string | undefined;
  if (statuses.some((s) => s.updateState?.startsWith('rollback'))) {
    status = 'rolled_back';
    message = 'Las réplicas nuevas fallaron y Swarm volvió a la versión anterior.';
  } else if (statuses.some((s) => s.updateState === 'paused' || s.failures >= MAX_FAILURES)) {
    status = 'failed';
    message = 'Las réplicas nuevas no se mantienen en marcha. Revisa los logs.';
  } else if (statuses.every((s, i) => s.exists && s.current >= deployment.services[i]!.replicas)) {
    status = 'succeeded';
  } else if (now().getTime() - Date.parse(deployment.createdAt) > TIMEOUT_MS) {
    status = 'failed';
    message = 'No terminó en 10 minutos.';
  }
  const progress = deployment.services.map((s, i) => `==> ${s.component}: ${statuses[i]!.current}/${s.replicas} réplicas nuevas en marcha`);
  const known = store.deploymentLog(deployment.id);
  for (const line of progress) {
    // Solo cuando cambia respecto a lo último que se anotó de ese componente.
    const prefix = line.slice(0, line.indexOf(':') + 1);
    const last = known.split('\n').findLast((l) => l.includes(prefix));
    if (!last?.endsWith(line)) record(deps, deployment.id, line);
  }
  if (!status) return deployment;
  if (status === 'succeeded') record(deps, deployment.id, '==> Despliegue correcto.');
  else {
    record(deps, deployment.id, `ERROR ${message}`);
    // Lo que escribió cada servicio suele explicar el fallo.
    for (const service of deployment.services) {
      const output = await docker.logs(service.name, { lines: 30 }).catch(() => '');
      if (output) record(deps, deployment.id, `==> Últimas líneas de ${service.component}:\n${output.replace(/^\S+Z /gm, '')}`);
    }
  }
  const next = { ...deployment, status, message, finishedAt: now().toISOString() };
  store.saveDeployment(next);
  return next;
}

async function apply(deps: Deps, deployment: Deployment) {
  const auth = registryAuth(deps);
  // Dos servicios sobre los mismos datos los corrompen; un nombre mal escrito arrancaría vacío.
  const live = deps.store.deployments(deployment.appId, deployment.environment, 20).find((d) => d.status === 'succeeded');
  for (const { componentId, component, name, volume, node } of deployment.services) {
    if (!volume) continue;
    // Cambiar de servidor sin indicar un volumen arrancaría con los datos vacíos.
    const before = live?.services.find((s) => s.componentId === componentId)?.node;
    if (!volume.external && before && before !== node) {
      throw new DomainError('conflict', `Los datos de ${component} están en ${before}. Restaura una copia en ${node} e indica ese volumen.`);
    }
    if (!volume.external) continue;
    const { exists, users } = await deps.docker.volume(volume.name, node);
    if (!exists) throw new DomainError('conflict', `El volumen "${volume.name}" no existe en ${node ?? 'el servidor'}.`);
    const others = users.filter((user) => user !== name);
    if (others.length) throw new DomainError('conflict', `El volumen "${volume.name}" lo usa ${others.join(', ')}. Detén ese servicio antes.`);
  }
  record(deps, deployment.id, `==> Preparando la red ${deployment.services[0]!.network.name}`);
  await deps.docker.ensureNetwork(deployment.services[0]!.network.name);
  for (const service of deployment.services) {
    record(deps, deployment.id, `==> Aplicando ${service.component}: ${service.image.split('@')[0]}`);
    for (const network of service.networks ?? []) await deps.docker.ensureNetwork(network.name);
    await deps.docker.apply(service, auth);
  }
  record(deps, deployment.id, '==> Docker está descargando la imagen y arrancando las réplicas.');
}

const failure = (error: unknown) => (error instanceof DomainError ? error.message : 'Docker rechazó el despliegue.');

/** Los builds van de uno en uno para no quitarle CPU a las apps. */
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
      onLog(`==> Construyendo ${request.image}:${request.tag}\n`);
      await builder.build({ ...request, gitToken, auth, onLog });
      onLog(`\n==> Imagen publicada: ${request.image}:${request.tag}\n`);
      flush();
      const digest = await registry.digest(request.image, request.tag, auth);
      if (!digest) throw new DomainError('image_missing', 'El build terminó pero la imagen no aparece en GHCR.');
      for (const service of deployment.services.filter((s) => componentIds.includes(s.componentId))) {
        service.image = `${request.image}:${request.tag}@${digest}`;
      }
    }
    const running: Deployment = { ...deployment, status: 'running', createdAt: now().toISOString() };
    store.saveDeployment(running);
    flush();
    await apply(deps, running);
  } catch (error) {
    onLog(`\nERROR ${error instanceof Error ? error.message : 'El build falló.'}\n`);
    flush();
    store.saveDeployment({ ...deployment, status: 'failed', message: error instanceof DomainError ? error.message : 'El build falló. Revisa el registro.', finishedAt: now().toISOString() });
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
    if (busy === 'running' || busy === 'building') throw new DomainError('conflict', 'Ya hay un despliegue en curso en este entorno.');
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
      record(deps, id, `ERROR ${failure(error)}`);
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
  if (!deps.store.components(appId).length) throw new DomainError('invalid_config', 'La app no tiene componentes.');
  const { services, revisions, builds } = await plan(deps, app, project.slug, environment, input.releaseTag);
  return launch(deps, actor, { appId, environment, releaseTag: input.releaseTag ?? 'fija', services, envRevisions: revisions }, app.repo, builds);
}

/** Vuelve a aplicar imagen, variables y configuración de un despliegue anterior. */
export async function rollback(deps: Deps, actor: User, deploymentId: string, confirm?: string) {
  const target = deps.store.deployment(deploymentId);
  if (!target) throw new DomainError('not_found', 'El despliegue no existe.');
  const app = requireDeploy(deps, actor, target.appId, target.environment);
  if (target.status !== 'succeeded') throw new DomainError('conflict', 'Solo se puede volver a un despliegue correcto.');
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
    // El spec lleva las variables: nunca sale del servidor.
    deployments: history.map(({ services, envRevisions, appId: _app, environment: _env, ...summary }) => ({
      ...summary,
      images: services.map((s) => s.image),
    })),
  };
}

export async function deploymentLog(deps: Deps, actor: User, deploymentId: string) {
  const deployment = deps.store.deployment(deploymentId);
  if (!deployment) throw new DomainError('not_found', 'El despliegue no existe.');
  requireApp(deps, actor, deployment.appId, 'deployer');
  // Mirar el registro también avanza el estado: así los pasos salen en vivo.
  const { status } = await refresh(deps, deployment);
  return { log: deps.store.deploymentLog(deploymentId), status };
}

function deployedService(deps: Deps, appId: string, environment: Environment, componentId: string) {
  const service = deps.store.deployments(appId, environment, 20)
    .flatMap((d) => d.services).find((s) => s.componentId === componentId);
  if (!service) throw new DomainError('not_found', 'Ese componente todavía no está desplegado aquí.');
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

/** Borrar una app detiene sus servicios; los volúmenes de datos se quedan. */
export async function deleteApp(deps: Deps, actor: User, appId: string, confirm?: string) {
  const app = requireApp(deps, actor, appId, 'admin');
  const { store, docker, now } = deps;
  const users = store.links().filter((l) => l.serviceAppId === appId).flatMap((l) => {
    const component = store.component(l.componentId);
    const other = component && store.app(component.appId);
    return other ? [other.slug] : [];
  });
  if (users.length) throw new DomainError('conflict', `Lo usan: ${[...new Set(users)].join(', ')}. Desconéctalos antes de borrarlo.`);
  const deployed = store.environments().filter((e) => store.deployments(appId, e.slug, 1).length);
  for (const e of deployed.filter((d) => d.requiresConfirm)) confirmAction(deps, appId, e.slug, confirm);
  if (deployed.length) await docker.removeServices({ app: appId });
  store.transaction(() => {
    store.deleteApp(appId);
    store.audit(now().toISOString(), actor.id, 'app.deleted', app.slug);
  });
}
