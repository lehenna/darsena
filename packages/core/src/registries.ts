import { requireRole } from './access.ts';
import { DomainError, type RegistryAuth, type RegistryToken, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export type RegistryOwner = 'project' | 'app';

const credentials = (found: RegistryToken | undefined): RegistryAuth | undefined => found && { username: found.user, password: found.token };
const publicToken = ({ token: _, ...rest }: RegistryToken) => rest;

/** The token an app's images are pulled and published with: its own, its project's or the default one. */
export function registryAuth({ store }: Deps, appId: string): RegistryAuth | undefined {
  const app = store.app(appId);
  const chosen = store.assignedRegistry('app', appId) ?? (app && store.assignedRegistry('project', app.projectId));
  const tokens = store.registryTokens();
  return credentials(tokens.find((t) => t.id === chosen) ?? tokens.find((t) => t.isDefault));
}

/** Which projects and apps use each token explicitly. */
function usedBy({ store }: Deps, id: string) {
  return store.projects().flatMap((project) => [
    ...(store.assignedRegistry('project', project.id) === id ? [project.slug] : []),
    ...store.apps(project.id).filter((a) => store.assignedRegistry('app', a.id) === id).map((a) => `${project.slug}/${a.slug}`),
  ]);
}

export function listRegistries(deps: Deps, actor: User) {
  requireRole(actor, 'admin');
  return deps.store.registryTokens().map((token) => ({ ...publicToken(token), usedBy: usedBy(deps, token.id) }));
}

export interface RegistryInput { name: string; user: string; token?: string; isDefault: boolean }

export async function saveRegistry(deps: Deps, actor: User, input: RegistryInput, id?: string) {
  requireRole(actor, 'super_admin');
  const { store, registry, tokens, now } = deps;
  const current = store.registryTokens().find((t) => t.id === id);
  if (id && !current) throw new DomainError('not_found', 'The token does not exist.');
  const token = input.token || current?.token;
  if (!token) throw new DomainError('value_required', 'Paste the token.');
  if (!(await registry.check({ username: input.user, password: token }))) {
    throw new DomainError('invalid_config', 'GHCR rejected that user and token.');
  }
  return store.transaction(() => {
    const all = store.registryTokens();
    if (all.some((t) => t.name === input.name && t.id !== id)) throw new DomainError('conflict', 'There is already a token with that name.');
    // There is always exactly one default: the first one, until another is marked.
    const isDefault = input.isDefault || !all.some((t) => t.isDefault && t.id !== id);
    if (isDefault) for (const other of all.filter((t) => t.isDefault && t.id !== id)) store.saveRegistryToken({ ...other, isDefault: false });
    const saved = { id: id ?? tokens.id(), name: input.name, user: input.user, token, isDefault };
    store.saveRegistryToken(saved);
    store.audit(now().toISOString(), actor.id, 'settings.registry', input.name);
    return publicToken(saved);
  });
}

export function deleteRegistry(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'super_admin');
  const { store, now } = deps;
  store.transaction(() => {
    const found = store.registryTokens().find((t) => t.id === id);
    if (!found) throw new DomainError('not_found', 'The token does not exist.');
    store.deleteRegistryToken(id);
    const next = found.isDefault && store.registryTokens()[0];
    if (next) store.saveRegistryToken({ ...next, isDefault: true });
    store.audit(now().toISOString(), actor.id, 'settings.registry', `-${found.name}`);
  });
}

function requireOwner({ store }: Deps, kind: RegistryOwner, id: string) {
  const found = kind === 'app' ? store.app(id) : store.project(id);
  if (!found) throw new DomainError('not_found', kind === 'app' ? 'The app does not exist.' : 'The project does not exist.');
  return found;
}

/** What a project or an app can choose from, and what it gets when it chooses nothing. */
export function registryChoice(deps: Deps, actor: User, kind: RegistryOwner, id: string) {
  requireRole(actor, 'admin');
  const owner = requireOwner(deps, kind, id);
  const { store } = deps;
  const all = store.registryTokens();
  const fromProject = 'projectId' in owner ? store.assignedRegistry('project', owner.projectId) : undefined;
  const inherited = all.find((t) => t.id === fromProject) ?? all.find((t) => t.isDefault);
  return {
    assigned: store.assignedRegistry(kind, id),
    inherited: inherited && publicToken(inherited),
    options: all.map(publicToken),
  };
}

export function assignRegistry(deps: Deps, actor: User, kind: RegistryOwner, id: string, registryId: string | undefined) {
  requireRole(actor, 'admin');
  requireOwner(deps, kind, id);
  const { store, now } = deps;
  if (registryId && !store.registryTokens().some((t) => t.id === registryId)) throw new DomainError('not_found', 'The token does not exist.');
  store.assignRegistry(kind, id, registryId);
  store.audit(now().toISOString(), actor.id, 'settings.registry', `${kind}:${id}`);
}
