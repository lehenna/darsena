import { canSee, isAdmin, requireApp, requireComponent, requireEnvironment, requireRole } from './access.ts';
import { DomainError, type App, type Component, type Environment, type User } from './domain.ts';
import { certificateFor } from './domains.ts';
import type { Deps } from './ports.ts';

export type NewComponent = Omit<Component, 'id' | 'appId'>;
export interface EnvChange {
  revision: number;
  set: { key: string; value?: string; secret: boolean; build: boolean }[];
  remove: string[];
}

function found<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new DomainError('not_found', `${what} no existe.`);
  return value;
}
const audit = ({ store, now }: Deps, actor: User, action: string, target: string) => store.audit(now().toISOString(), actor.id, action, target);

export const listProjects = (deps: Deps, actor: User) =>
  deps.store.projects().filter((p) => isAdmin(actor) || deps.store.apps(p.id).some((a) => canSee(deps, actor, a.id)));

export function getProject(deps: Deps, actor: User, id: string) {
  const project = deps.store.project(id);
  const apps = deps.store.apps(id).filter((a) => canSee(deps, actor, a.id));
  if (!project || (!isAdmin(actor) && !apps.length)) throw new DomainError('not_found', 'El proyecto no existe.');
  return { ...project, apps };
}

/** Lista plana para repartir accesos. */
export function listApps(deps: Deps, actor: User) {
  requireRole(actor, 'admin');
  return deps.store.projects().flatMap((p) => deps.store.apps(p.id).map((a) => ({ id: a.id, name: `${p.slug}/${a.slug}` })));
}

export function createProject(deps: Deps, actor: User, input: { slug: string; name: string }) {
  requireRole(actor, 'admin');
  return deps.store.transaction(() => {
    if (deps.store.projects().some((p) => p.slug === input.slug)) throw new DomainError('conflict', 'Ya existe un proyecto con ese identificador.');
    const project = { id: deps.tokens.id(), ...input };
    deps.store.insertProject(project);
    audit(deps, actor, 'project.created', project.slug);
    return project;
  });
}

export function deleteProject(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const project = found(deps.store.project(id), 'El proyecto');
    if (deps.store.apps(id).length) throw new DomainError('conflict', 'Borra primero las apps del proyecto.');
    deps.store.deleteProject(id);
    audit(deps, actor, 'project.deleted', project.slug);
  });
}

/** Con datos persistentes solo puede haber una instancia a la vez. */
function normalize(input: NewComponent): NewComponent {
  if (input.source === 'fixed' && !input.fixedTag) throw new DomainError('invalid_config', 'Indica la etiqueta fija de la imagen.');
  if (input.source === 'build' && !input.image.startsWith('ghcr.io/')) {
    throw new DomainError('invalid_config', 'Las imágenes que construye el panel se publican en ghcr.io.');
  }
  return { ...input, updateOrder: input.volumePath ? 'stop-first' : input.updateOrder };
}

function insertComponents({ store, tokens }: Deps, appId: string, components: NewComponent[]) {
  for (const input of components) {
    if (store.components(appId).some((c) => c.name === input.name)) throw new DomainError('conflict', `Ya hay un componente "${input.name}".`);
    store.insertComponent({ ...normalize(input), id: tokens.id(), appId });
  }
}

export function createApp(deps: Deps, actor: User, projectId: string, input: { slug: string; repo: string; components: NewComponent[] }): App {
  requireRole(actor, 'admin');
  return deps.store.transaction(() => {
    found(deps.store.project(projectId), 'El proyecto');
    if (deps.store.apps(projectId).some((a) => a.slug === input.slug)) throw new DomainError('conflict', 'Ya existe una app con ese identificador.');
    const app = { id: deps.tokens.id(), projectId, slug: input.slug, repo: input.repo };
    deps.store.insertApp(app);
    insertComponents(deps, app.id, input.components);
    audit(deps, actor, 'app.created', app.slug);
    return app;
  });
}

export function addComponent(deps: Deps, actor: User, appId: string, input: NewComponent) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const app = found(deps.store.app(appId), 'La app');
    insertComponents(deps, appId, [input]);
    audit(deps, actor, 'component.added', `${app.slug}/${input.name}`);
  });
}

/** El nombre no cambia: forma parte del servicio y de su volumen. */
export function updateComponent(deps: Deps, actor: User, componentId: string, input: NewComponent) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const current = found(deps.store.component(componentId), 'El componente');
    deps.store.updateComponent({ ...normalize(input), name: current.name, id: current.id, appId: current.appId });
    audit(deps, actor, 'component.updated', current.name);
  });
}

export function getApp(deps: Deps, actor: User, id: string) {
  const app = requireApp(deps, actor, id);
  const environments = deps.store.environments();
  const components = deps.store.components(id).map((component) => ({
    ...component,
    environments: Object.fromEntries(environments.map((e) => [e.slug, deps.store.config(component.id, e.slug)])),
  }));
  return { ...app, project: deps.store.project(app.projectId)!, components };
}

export function updateConfig(deps: Deps, actor: User, componentId: string, environment: Environment, input: { domain?: string; aliases?: string[]; volumeName?: string; replicas: number; tailnetOnly: boolean; node?: string; failover?: boolean }) {
  requireRole(actor, 'admin');
  return deps.store.transaction(() => {
    const component = found(deps.store.component(componentId), 'El componente');
    requireEnvironment(deps, environment);
    if (component.volumePath && input.replicas > 1) throw new DomainError('invalid_config', 'Un componente con datos admite una sola réplica.');
    const aliases = [...new Set(input.aliases ?? [])].filter((a) => a !== input.domain);
    if (aliases.length && !input.domain) throw new DomainError('invalid_config', 'Elige primero el dominio principal.');
    const hosts = input.domain ? [input.domain, ...aliases] : [];
    const modes = new Set(hosts.map((host) => certificateFor(deps.store.domains(), host, environment).mode));
    if (modes.size > 1) throw new DomainError('invalid_config', 'Todos los nombres tienen que usar el mismo tipo de certificado.');
    for (const host of hosts) {
      const owner = deps.store.domainOwner(host);
      if (owner && (owner.componentId !== componentId || owner.environment !== environment)) {
        throw new DomainError('conflict', `${host} ya lo usa otro componente o entorno.`);
      }
    }
    if (input.volumeName && !component.volumePath) throw new DomainError('invalid_config', 'El componente no tiene datos persistentes.');
    const config = {
      ...deps.store.config(componentId, environment),
      domain: input.domain, aliases, volumeName: input.volumeName, replicas: input.replicas, tailnetOnly: input.tailnetOnly,
      node: input.node, failover: input.failover ?? true,
    };
    deps.store.saveConfig(componentId, environment, config);
    audit(deps, actor, 'config.updated', `${component.name}:${environment}`);
    return config;
  });
}

/** Las secretas salen sin valor: no hay forma de leerlas desde fuera. */
export function getEnv(deps: Deps, actor: User, componentId: string, environment: Environment) {
  requireComponent(deps, actor, componentId, 'deployer');
  requireEnvironment(deps, environment);
  return {
    revision: deps.store.config(componentId, environment).revision,
    variables: deps.store.envVars(componentId, environment).map(({ value, ...v }) => ({ ...v, ...(v.secret ? {} : { value }) })),
  };
}

export function patchEnv(deps: Deps, actor: User, componentId: string, environment: Environment, change: EnvChange) {
  requireRole(actor, 'admin');
  const { store, now } = deps;
  store.transaction(() => {
    const component = found(store.component(componentId), 'El componente');
    requireEnvironment(deps, environment);
    const config = store.config(componentId, environment);
    if (config.revision !== change.revision) throw new DomainError('conflict', 'Alguien cambió las variables. Recarga y vuelve a intentarlo.');
    const current = new Map(store.envVars(componentId, environment).map((v) => [v.key, v]));

    for (const { key, value, secret, build } of change.set) {
      const before = current.get(key);
      // Sin valor nuevo solo se puede conservar el que hay, y nunca para destapar un secreto.
      if (value === undefined && (!before || (before.secret && !secret))) {
        throw new DomainError('value_required', `Escribe el valor de ${key}.`);
      }
      // Un argumento de build queda escrito en la imagen: no puede ser secreto.
      if (build && secret) throw new DomainError('invalid_config', `${key}: una variable de build no puede ser secreta.`);
      store.putEnvVar(componentId, environment, { key, value: value ?? before!.value, secret, build, updatedAt: now().toISOString() });
    }
    for (const key of change.remove) store.deleteEnvVar(componentId, environment, key);

    store.saveConfig(componentId, environment, { ...config, revision: config.revision + 1 });
    const keys = [...change.set.map((v) => v.key), ...change.remove.map((k) => `-${k}`)];
    audit(deps, actor, 'env.updated', `${component.name}:${environment}:${keys.join(',')}`);
  });
  return getEnv(deps, actor, componentId, environment);
}
