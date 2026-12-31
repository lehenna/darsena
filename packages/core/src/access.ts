import { atLeast, DomainError, type Environment, type Role, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export const isAdmin = (actor: User) => atLeast(actor.role, 'admin');

export function requireRole(actor: User, minimum: Role) {
  if (!atLeast(actor.role, minimum)) throw new DomainError('forbidden', 'Tu rol no permite esta acción.');
}

/** Admin ve todo; el resto, solo las apps que le asignaron. */
export const canSee = ({ store }: Deps, actor: User, appId: string) => isAdmin(actor) || store.grants(actor.id).includes(appId);

/** Una app ajena responde igual que una inexistente. */
export function requireApp(deps: Deps, actor: User, appId: string, minimum: Role = 'viewer') {
  const app = deps.store.app(appId);
  if (!app || !canSee(deps, actor, appId)) throw new DomainError('not_found', 'La app no existe.');
  requireRole(actor, minimum);
  return app;
}

export function requireComponent(deps: Deps, actor: User, componentId: string, minimum: Role = 'viewer') {
  const component = deps.store.component(componentId);
  if (!component) throw new DomainError('not_found', 'El componente no existe.');
  return { component, app: requireApp(deps, actor, component.appId, minimum) };
}

export function requireEnvironment({ store }: Deps, slug: Environment) {
  const environment = store.environments().find((e) => e.slug === slug);
  if (!environment) throw new DomainError('not_found', `El entorno "${slug}" no existe.`);
  return environment;
}

/** En los entornos protegidos hay que escribir "proyecto/app"; lo comprueba el servidor. */
export function confirmAction(deps: Deps, appId: string, environment: Environment, confirm: string | undefined) {
  if (!requireEnvironment(deps, environment).requiresConfirm) return;
  const app = deps.store.app(appId)!;
  const phrase = `${deps.store.project(app.projectId)!.slug}/${app.slug}`;
  if (confirm !== phrase) throw new DomainError('confirmation_required', `Escribe ${phrase} para confirmar.`);
}
