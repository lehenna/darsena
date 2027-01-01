import { confirmAction, requireComponent, requireEnvironment, requireRole } from './access.ts';
import { DomainError, type Environment, type User } from './domain.ts';
import { NOT_DEPLOYED, sidecar } from './jobs.ts';
import type { Deps } from './ports.ts';
import { SERVICES, serviceKind } from './services.ts';

/** Loads into a database a dump made elsewhere. It always asks for "project/app". */
export async function importData(deps: Deps, actor: User, appId: string, environment: Environment, file: Uint8Array, confirm?: string) {
  requireRole(actor, 'admin');
  requireEnvironment(deps, environment);
  const app = deps.store.app(appId);
  const kind = app && serviceKind(app);
  const command = kind && SERVICES[kind].import;
  if (!app || !command) throw new DomainError('invalid_config', 'A backup file can only be loaded into a database.');
  const phrase = `${deps.store.project(app.projectId)!.slug}/${app.slug}`;
  if (confirm !== phrase) throw new DomainError('confirmation_required', 'Type {phrase} to confirm.', { phrase });
  confirmAction(deps, appId, environment, confirm);
  if (!file.length) throw new DomainError('value_required', 'Choose the backup file.');
  const component = deps.store.components(appId)[0]!;
  requireComponent(deps, actor, component.id);
  const target = sidecar(deps, component.id, environment);
  if (!target) throw new DomainError('conflict', NOT_DEPLOYED);
  deps.store.audit(deps.now().toISOString(), actor.id, 'data.imported', `${phrase}:${environment}`);
  const { ok, log } = await deps.runner.restore({ ...target.base, command, file });
  return { ok, log: log.slice(-8000) };
}
