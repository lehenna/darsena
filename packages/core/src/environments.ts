import { requireRole } from './access.ts';
import { DomainError, type EnvironmentDef, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export const listEnvironments = ({ store }: Deps) => store.environments();

export function saveEnvironment(deps: Deps, actor: User, input: Omit<EnvironmentDef, 'id'>, id?: string): EnvironmentDef {
  requireRole(actor, 'admin');
  const { store, tokens, now } = deps;
  return store.transaction(() => {
    const all = store.environments();
    const current = all.find((e) => e.id === id);
    if (id && !current) throw new DomainError('not_found', 'The environment does not exist.');
    // The identifier is part of the names in Docker: it does not change.
    const environment = { ...input, id: id ?? tokens.id(), slug: current?.slug ?? input.slug };
    if (all.some((e) => e.slug === environment.slug && e.id !== environment.id)) throw new DomainError('conflict', 'That environment already exists.');
    store.saveEnvironment(environment);
    store.audit(now().toISOString(), actor.id, 'environment.saved', environment.slug);
    return environment;
  });
}

/** Stops its services and deletes its configuration. Data volumes are kept. */
export async function deleteEnvironment(deps: Deps, actor: User, id: string, confirm: string | undefined) {
  requireRole(actor, 'admin');
  const { store, docker, now } = deps;
  const environment = store.environments().find((e) => e.id === id);
  if (!environment) throw new DomainError('not_found', 'The environment does not exist.');
  if (confirm !== environment.slug) throw new DomainError('confirmation_required', 'Type {phrase} to confirm.', { phrase: environment.slug });
  if (store.environments().length === 1) throw new DomainError('conflict', 'At least one environment must remain.');
  await docker.removeServices({ environment: environment.slug });
  store.transaction(() => {
    for (const domain of store.domains()) {
      if (domain.environments.includes(environment.slug)) {
        store.saveDomain({ ...domain, environments: domain.environments.filter((e) => e !== environment.slug) });
      }
    }
    store.deleteEnvironment(id);
    store.audit(now().toISOString(), actor.id, 'environment.deleted', environment.slug);
  });
}
