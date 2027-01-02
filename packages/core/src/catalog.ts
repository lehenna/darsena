import { canSee, isAdmin, requireApp, requireComponent, requireEnvironment, requireRole } from './access.ts';
import { DomainError, type App, type Component, type Environment, type EnvVar, type User } from './domain.ts';
import { addFromCompose, readCompose } from './manifest.ts';
import { githubApp } from './deploy.ts';
import { certificateFor } from './domains.ts';
import { msg } from './message.ts';
import type { Deps } from './ports.ts';

export type NewComponent = Omit<Component, 'id' | 'appId'>;
export interface EnvChange {
  revision: number;
  set: { key: string; value?: string; secret: boolean; build: boolean }[];
  remove: string[];
}

function found<T>(value: T | undefined, missing: string): T {
  if (value === undefined) throw new DomainError('not_found', missing);
  return value;
}
const audit = ({ store, now }: Deps, actor: User, action: string, target: string) => store.audit(now().toISOString(), actor.id, action, target);

export const listProjects = (deps: Deps, actor: User) =>
  deps.store.projects().filter((p) => isAdmin(actor) || deps.store.apps(p.id).some((a) => canSee(deps, actor, a.id)));

export function getProject(deps: Deps, actor: User, id: string) {
  const project = deps.store.project(id);
  const apps = deps.store.apps(id).filter((a) => canSee(deps, actor, a.id));
  if (!project || (!isAdmin(actor) && !apps.length)) throw new DomainError('not_found', 'The project does not exist.');
  return { ...project, apps };
}

/** Flat list, to hand out access. */
export function listApps(deps: Deps, actor: User) {
  requireRole(actor, 'admin');
  return deps.store.projects().flatMap((p) => deps.store.apps(p.id).map((a) => ({ id: a.id, name: `${p.slug}/${a.slug}` })));
}

export function createProject(deps: Deps, actor: User, input: { slug: string; name: string }) {
  requireRole(actor, 'admin');
  return deps.store.transaction(() => {
    if (deps.store.projects().some((p) => p.slug === input.slug)) throw new DomainError('conflict', 'A project with that identifier already exists.');
    const project = { id: deps.tokens.id(), ...input };
    deps.store.insertProject(project);
    audit(deps, actor, 'project.created', project.slug);
    return project;
  });
}

export function deleteProject(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const project = found(deps.store.project(id), msg('The project does not exist.'));
    if (deps.store.apps(id).length) throw new DomainError('conflict', "Delete the project's apps first.");
    deps.store.deleteProject(id);
    audit(deps, actor, 'project.deleted', project.slug);
  });
}

/** With persistent data only one instance can run at a time. */
function normalize(input: NewComponent): NewComponent {
  if (input.source === 'fixed' && !input.fixedTag) throw new DomainError('invalid_config', "Enter the image's fixed tag.");
  if (input.source === 'build' && !input.image.startsWith('ghcr.io/')) {
    throw new DomainError('invalid_config', 'Images built by the panel are published to ghcr.io.');
  }
  return { ...input, updateOrder: input.volumePath ? 'stop-first' : input.updateOrder };
}

function insertComponents({ store, tokens }: Deps, appId: string, components: NewComponent[]) {
  for (const input of components) {
    if (store.components(appId).some((c) => c.name === input.name)) throw new DomainError('conflict', 'There is already a component "{name}".', { name: input.name });
    store.insertComponent({ ...normalize(input), id: tokens.id(), appId });
  }
}

export function createApp(deps: Deps, actor: User, projectId: string, input: { slug: string; repo: string; composeFile?: string; components: NewComponent[] }, nested = false): App {
  requireRole(actor, 'admin');
  const create = () => {
    found(deps.store.project(projectId), msg('The project does not exist.'));
    if (deps.store.apps(projectId).some((a) => a.slug === input.slug)) throw new DomainError('conflict', 'An app with that identifier already exists.');
    const app = { id: deps.tokens.id(), projectId, slug: input.slug, repo: input.repo, composeFile: input.composeFile, ciWorkflows: [] };
    deps.store.insertApp(app);
    insertComponents(deps, app.id, input.components);
    audit(deps, actor, 'app.created', app.slug);
    return app;
  };
  // Transactions do not nest: inside another one, this is already part of it.
  return nested ? create() : deps.store.transaction(create);
}

/** An app whose components are described by a compose file of its repository. */
export async function createComposeApp(deps: Deps, actor: User, projectId: string, input: { slug: string; repo: string; composeFile: string }): Promise<App> {
  requireRole(actor, 'admin');
  const found = await readCompose(deps, input.repo, input.composeFile);
  return deps.store.transaction(() => {
    const app = createApp(deps, actor, projectId, { ...input, components: [] }, true);
    for (const item of found) addFromCompose(deps, app.id, { ...item, component: normalize(item.component) });
    return app;
  });
}

export function addComponent(deps: Deps, actor: User, appId: string, input: NewComponent) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const app = found(deps.store.app(appId), msg('The app does not exist.'));
    insertComponents(deps, appId, [input]);
    audit(deps, actor, 'component.added', `${app.slug}/${input.name}`);
  });
}

/** The name does not change: it is part of the service and of its volume. */
export function updateComponent(deps: Deps, actor: User, componentId: string, input: NewComponent) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const current = found(deps.store.component(componentId), msg('The component does not exist.'));
    deps.store.updateComponent({ ...normalize(input), name: current.name, id: current.id, appId: current.appId });
    audit(deps, actor, 'component.updated', current.name);
  });
}

/** Workflows of the repository to choose the CI from. */
export async function listWorkflows(deps: Deps, actor: User, appId: string) {
  requireRole(actor, 'admin');
  const app = found(deps.store.app(appId), msg('The app does not exist.'));
  const { appId: id, privateKey } = githubApp(deps);
  return deps.github.workflows(id, privateKey, app.repo);
}

export function setCiWorkflows(deps: Deps, actor: User, appId: string, workflows: string[]) {
  requireRole(actor, 'admin');
  deps.store.transaction(() => {
    const app = found(deps.store.app(appId), msg('The app does not exist.'));
    deps.store.setCiWorkflows(appId, workflows);
    audit(deps, actor, 'app.ci_updated', `${app.slug}:${workflows.join(',') || 'automatic'}`);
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
    const component = found(deps.store.component(componentId), msg('The component does not exist.'));
    requireEnvironment(deps, environment);
    if (component.volumePath && input.replicas > 1) throw new DomainError('invalid_config', 'A component with data allows a single replica.');
    const aliases = [...new Set(input.aliases ?? [])].filter((a) => a !== input.domain);
    if (aliases.length && !input.domain) throw new DomainError('invalid_config', 'Choose the main domain first.');
    const hosts = input.domain ? [input.domain, ...aliases] : [];
    const modes = new Set(hosts.map((host) => certificateFor(deps.store.domains(), host, environment).mode));
    if (modes.size > 1) throw new DomainError('invalid_config', 'All the names must use the same kind of certificate.');
    for (const host of hosts) {
      const owner = deps.store.domainOwner(host);
      if (owner && (owner.componentId !== componentId || owner.environment !== environment)) {
        throw new DomainError('conflict', '{host} is already used by another component or environment.', { host });
      }
    }
    if (input.volumeName && !component.volumePath) throw new DomainError('invalid_config', 'The component has no persistent data.');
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

/** Secrets come out without a value: there is no way to read them from outside. */
export function getEnv(deps: Deps, actor: User, componentId: string, environment: Environment) {
  requireComponent(deps, actor, componentId, 'deployer');
  requireEnvironment(deps, environment);
  return {
    revision: deps.store.config(componentId, environment).revision,
    variables: deps.store.envVars(componentId, environment).map(({ value, ...v }) => ({ ...v, ...(v.secret ? {} : { value }) })),
  };
}

/** Validates the changes against what is saved and writes them. */
function applyChange({ now }: Deps, change: EnvChange, saved: EnvVar[], put: (variable: EnvVar) => void, remove: (key: string) => void) {
  const current = new Map(saved.map((v) => [v.key, v]));
  for (const { key, value, secret, build } of change.set) {
    const before = current.get(key);
    // Without a new value only the current one can be kept, and never to uncover a secret.
    if (value === undefined && (!before || (before.secret && !secret))) {
      throw new DomainError('value_required', 'Enter the value of {key}.', { key });
    }
    put({ key, value: value ?? before!.value, secret, build, updatedAt: now().toISOString() });
  }
  for (const key of change.remove) remove(key);
  return [...change.set.map((v) => v.key), ...change.remove.map((k) => `-${k}`)].join(',');
}


/** Marks the component as waiting to be deployed. */
function bump({ store }: Deps, componentId: string, environment: Environment) {
  const config = store.config(componentId, environment);
  store.saveConfig(componentId, environment, { ...config, revision: config.revision + 1 });
}

export function patchEnv(deps: Deps, actor: User, componentId: string, environment: Environment, change: EnvChange) {
  requireRole(actor, 'admin');
  const { store } = deps;
  store.transaction(() => {
    const component = found(store.component(componentId), msg('The component does not exist.'));
    requireEnvironment(deps, environment);
    if (store.config(componentId, environment).revision !== change.revision) throw new DomainError('conflict', 'Someone else changed the variables. Reload and try again.');
    const keys = applyChange(deps, change, store.envVars(componentId, environment),
      (v) => store.putEnvVar(componentId, environment, v), (key) => store.deleteEnvVar(componentId, environment, key));
    bump(deps, componentId, environment);
    audit(deps, actor, 'env.updated', `${component.name}:${environment}:${keys}`);
  });
  return getEnv(deps, actor, componentId, environment);
}

/** Changes with every write: nobody overwrites what they have not seen. */
const sharedRevision = (variables: EnvVar[]) => variables.reduce((sum, v) => sum + Date.parse(v.updatedAt) % 1_000_000_007, variables.length);

export function getSharedEnv(deps: Deps, actor: User, appId: string, environment: Environment) {
  requireApp(deps, actor, appId, 'deployer');
  requireEnvironment(deps, environment);
  const variables = deps.store.sharedVars(appId, environment);
  return {
    revision: sharedRevision(variables),
    variables: variables.map(({ value, ...v }) => ({ ...v, ...(v.secret ? {} : { value }) })),
  };
}

export function patchSharedEnv(deps: Deps, actor: User, appId: string, environment: Environment, change: EnvChange) {
  requireRole(actor, 'admin');
  const { store } = deps;
  store.transaction(() => {
    const app = found(store.app(appId), msg('The app does not exist.'));
    requireEnvironment(deps, environment);
    const saved = store.sharedVars(appId, environment);
    if (sharedRevision(saved) !== change.revision) throw new DomainError('conflict', 'Someone else changed the variables. Reload and try again.');
    const keys = applyChange(deps, change, saved,
      (v) => store.putSharedVar(appId, environment, v), (key) => store.deleteSharedVar(appId, environment, key));
    for (const component of store.components(appId)) bump(deps, component.id, environment);
    audit(deps, actor, 'env.updated', `${app.slug}:${environment}:${keys}`);
  });
  return getSharedEnv(deps, actor, appId, environment);
}
