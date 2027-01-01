import { atLeast, DomainError, type Environment, type Role, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export const isAdmin = (actor: User) => atLeast(actor.role, 'admin');

export function requireRole(actor: User, minimum: Role) {
  if (!atLeast(actor.role, minimum)) throw new DomainError('forbidden', 'Your role does not allow this action.');
}

/** Admins see everything; everyone else, only the apps assigned to them. */
export const canSee = ({ store }: Deps, actor: User, appId: string) => isAdmin(actor) || store.grants(actor.id).includes(appId);

/** Someone else's app answers the same as one that does not exist. */
export function requireApp(deps: Deps, actor: User, appId: string, minimum: Role = 'viewer') {
  const app = deps.store.app(appId);
  if (!app || !canSee(deps, actor, appId)) throw new DomainError('not_found', 'The app does not exist.');
  requireRole(actor, minimum);
  return app;
}

export function requireComponent(deps: Deps, actor: User, componentId: string, minimum: Role = 'viewer') {
  const component = deps.store.component(componentId);
  if (!component) throw new DomainError('not_found', 'The component does not exist.');
  return { component, app: requireApp(deps, actor, component.appId, minimum) };
}

export function requireEnvironment({ store }: Deps, slug: Environment) {
  const environment = store.environments().find((e) => e.slug === slug);
  if (!environment) throw new DomainError('not_found', 'The environment "{slug}" does not exist.', { slug });
  return environment;
}

/** Protected environments require typing "project/app"; the server checks it. */
export function confirmAction(deps: Deps, appId: string, environment: Environment, confirm: string | undefined) {
  if (!requireEnvironment(deps, environment).requiresConfirm) return;
  const app = deps.store.app(appId)!;
  const phrase = `${deps.store.project(app.projectId)!.slug}/${app.slug}`;
  if (confirm !== phrase) throw new DomainError('confirmation_required', 'Type {phrase} to confirm.', { phrase });
}
