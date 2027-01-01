import { requireApp, requireEnvironment, requireRole } from './access.ts';
import { DomainError, type App, type Component, type Environment, type Requirement, type User } from './domain.ts';
import { connect, connectionsFor } from './links.ts';
import type { Deps } from './ports.ts';
import { SERVICES, serviceKind } from './services.ts';

/** Met by a connection, or by a variable someone set, e.g. for a database outside the panel. */
export function unmet(deps: Deps, component: Component, environment: Environment): Requirement[] {
  if (!component.requires?.length) return [];
  const own = [...deps.store.sharedVars(component.appId, environment), ...deps.store.envVars(component.id, environment)];
  const given = new Set([...own.map((v) => v.key), ...Object.keys(connectionsFor(deps, component.id, environment).env)]);
  return component.requires.filter((r) => !given.has(r.variable));
}

/** Only a service of the same project: a name like "db" must not reach another project's data. */
function existing(deps: Deps, app: App, { service, kind }: Requirement) {
  const found = deps.store.apps(app.projectId).find((a) => a.slug === service && serviceKind(a) === kind);
  return found && { app: found, component: deps.store.components(found.id)[0]! };
}

function pickVersion(versions: string[], tag: string) {
  if (versions.includes(tag)) return tag;
  return versions.find((v) => Number.parseInt(v) === Number.parseInt(tag)) ?? versions[0]!;
}

export function listRequirements(deps: Deps, actor: User, appId: string, environment: Environment) {
  const app = requireApp(deps, actor, appId);
  requireEnvironment(deps, environment);
  const components = deps.store.components(app.id);
  const declared = new Map(components.flatMap((c) => c.requires ?? []).map((r) => [r.service, r]));
  return [...declared.values()].map((requirement) => {
    const template = SERVICES[requirement.kind];
    const found = existing(deps, app, requirement);
    const using = components.filter((c) => c.requires?.some((r) => r.service === requirement.service));
    const ready = using.every((c) => !unmet(deps, c, environment).some((r) => r.service === requirement.service));
    const created = found && deps.store.envVars(found.component.id, environment).length > 0;
    const version = found?.component.fixedTag ?? pickVersion(template.versions, requirement.tag);
    const wanted = Number.parseInt(requirement.tag);
    return {
      service: requirement.service, kind: requirement.kind, label: template.label, version, projectId: app.projectId,
      components: using.map((c) => c.name),
      status: requirementStatus(ready, created),
      otherVersion: found && wanted && Number.parseInt(version) !== wanted ? version : undefined,
    };
  });
}

function requirementStatus(ready: boolean, created: unknown) {
  if (ready) return 'ready' as const;
  return created ? 'available' as const : 'missing' as const;
}

/** Connects every component that declares the service; they all share the app's account. */
export async function meetRequirement(deps: Deps, actor: User, appId: string, environment: Environment, service: string, account: 'own' | 'admin') {
  requireRole(actor, 'admin');
  const app = requireApp(deps, actor, appId);
  const pending = deps.store.components(app.id).flatMap((component) =>
    unmet(deps, component, environment).filter((r) => r.service === service).map((requirement) => ({ component, requirement })));
  for (const { component, requirement } of pending) {
    const found = existing(deps, app, requirement);
    if (!found) throw new DomainError('not_found', 'That service does not exist.');
    await connect(deps, actor, { componentId: component.id, environment, serviceAppId: found.app.id, variable: requirement.variable, account });
  }
}
