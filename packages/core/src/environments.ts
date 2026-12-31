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
    if (id && !current) throw new DomainError('not_found', 'El entorno no existe.');
    // El identificador forma parte de los nombres en Docker: no cambia.
    const environment = { ...input, id: id ?? tokens.id(), slug: current?.slug ?? input.slug };
    if (all.some((e) => e.slug === environment.slug && e.id !== environment.id)) throw new DomainError('conflict', 'Ya existe ese entorno.');
    store.saveEnvironment(environment);
    store.audit(now().toISOString(), actor.id, 'environment.saved', environment.slug);
    return environment;
  });
}

/** Detiene sus servicios y borra su configuración. Los volúmenes de datos se conservan. */
export async function deleteEnvironment(deps: Deps, actor: User, id: string, confirm: string | undefined) {
  requireRole(actor, 'admin');
  const { store, docker, now } = deps;
  const environment = store.environments().find((e) => e.id === id);
  if (!environment) throw new DomainError('not_found', 'El entorno no existe.');
  if (confirm !== environment.slug) throw new DomainError('confirmation_required', `Escribe ${environment.slug} para confirmar.`);
  if (store.environments().length === 1) throw new DomainError('conflict', 'Tiene que quedar al menos un entorno.');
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
