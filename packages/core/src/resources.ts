import { requireRole } from './access.ts';
import { serviceName } from './deploy.ts';
import { DomainError, type User } from './domain.ts';
import { msg, type Message } from './message.ts';
import type { Deps } from './ports.ts';
import { isImageUsed } from './retention.ts';

export type ResourceKind = 'volumes' | 'networks' | 'images';

/** Docker's and the installation's networks: nothing works without them. */
const SYSTEM_NETWORKS = new Set(['bridge', 'host', 'none', 'ingress', 'docker_gwbridge', 'proxy_net']);
const isPanel = (name: string) => name.startsWith('darsena');

export interface Resource {
  id: string;
  name: string;
  /** Who has it mounted or connected now. */
  users: string[];
  /** An image that some service or container runs. */
  inUse?: boolean;
  /** Why it cannot be deleted even if nobody is using it. */
  keptBy?: Message;
}

/**
 * What each configured app will have mounted or connected, even if it is stopped
 * now: an unused volume may hold its data.
 */
function reserved(deps: Deps) {
  const { store } = deps;
  const volumes = new Map<string, Message>();
  const networks = new Map<string, Message>();
  for (const project of store.projects()) {
    for (const app of store.apps(project.id)) {
      for (const { slug: environment } of store.environments()) {
        networks.set(`${project.slug}_${environment}`, msg('project {project}', { project: project.slug }));
        for (const component of store.components(app.id)) {
          if (!component.volumePath) continue;
          const name = serviceName(deps, [project.slug, app.slug, component.name, environment]);
          volumes.set(store.config(component.id, environment).volumeName ?? `${name}_data`, msg('{app} ({environment})', { app: `${project.slug}/${app.slug}`, environment }));
        }
      }
    }
  }
  return { volumes, networks };
}

export async function listResources(deps: Deps, actor: User): Promise<Record<ResourceKind, Resource[]>> {
  requireRole(actor, 'admin');
  const { volumes, networks } = reserved(deps);
  const [foundVolumes, foundNetworks, images, used] = await Promise.all([
    deps.resources.volumes(), deps.resources.networks(), deps.docker.images(), deps.docker.usedImages(),
  ]);
  const kept = (name: string, map: Map<string, Message>) => {
    if (isPanel(name)) return msg('the panel', {});
    return SYSTEM_NETWORKS.has(name) ? 'Docker' : map.get(name);
  };
  return {
    volumes: foundVolumes.map((v) => ({ id: v.name, name: v.name, users: v.users, keptBy: kept(v.name, volumes) })),
    networks: foundNetworks.map((n) => ({ id: n.id, name: n.name, users: n.users, keptBy: kept(n.name, networks) })),
    images: images.map((i) => ({ id: i.id, name: i.refs[0] ?? i.id.slice(0, 19), users: [], inUse: isImageUsed(i, used) })),
  };
}

const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,62}$/;

export async function createResource(deps: Deps, actor: User, kind: ResourceKind, name: string) {
  requireRole(actor, 'admin');
  if (kind === 'images') throw new DomainError('invalid_config', 'Images are built or pulled when deploying.');
  if (!NAME.test(name) || isPanel(name)) throw new DomainError('invalid_config', 'Use letters, numbers, dots and hyphens. "darsena" is reserved.');
  const list = await (kind === 'volumes' ? deps.resources.volumes() : deps.resources.networks());
  if (list.some((r) => r.name === name)) throw new DomainError('conflict', '"{name}" already exists.', { name });
  await (kind === 'volumes' ? deps.resources.createVolume(name) : deps.resources.createNetwork(name));
  deps.store.audit(deps.now().toISOString(), actor.id, `resource.created`, `${kind}: ${name}`);
}

/**
 * Only deletes what nobody uses or reserves. A volume is data with no way back:
 * it also requires super_admin and typing its name.
 */
export async function removeResource(deps: Deps, actor: User, kind: ResourceKind, id: string, confirm: string | undefined) {
  requireRole(actor, kind === 'volumes' ? 'super_admin' : 'admin');
  const resource = (await listResources(deps, actor))[kind].find((r) => r.id === id);
  if (!resource) throw new DomainError('not_found', 'It no longer exists.');
  if (resource.inUse) throw new DomainError('conflict', 'An image in use cannot be deleted.');
  if (resource.users.length) throw new DomainError('conflict', 'It is used by {users}. Stop it first.', { users: resource.users.join(', ') });
  if (resource.keptBy) throw new DomainError('conflict', 'It is reserved for {owner}.', { owner: resource.keptBy });
  if (kind === 'volumes' && confirm !== resource.name) throw new DomainError('confirmation_required', 'Type {phrase} to confirm.', { phrase: resource.name });

  const remove = { volumes: deps.resources.removeVolume, networks: deps.resources.removeNetwork, images: deps.docker.removeImage }[kind];
  if (!(await remove(id))) throw new DomainError('docker_error', 'Docker did not allow deleting it: something is using it.');
  deps.store.audit(deps.now().toISOString(), actor.id, 'resource.removed', `${kind}: ${resource.name}`);
}
