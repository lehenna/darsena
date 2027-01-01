import { requireRole } from './access.ts';
import { DomainError, type ServiceSpec, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export async function listNodes({ docker }: Deps, actor: User) {
  requireRole(actor, 'admin');
  return docker.nodes();
}

async function requireNode({ docker }: Deps, id: string) {
  const node = (await docker.nodes()).find((n) => n.id === id);
  if (!node) throw new DomainError('not_found', 'The server does not exist.');
  return node;
}

/** Draining moves its services without data to other servers; those with data stay stopped. */
export async function setNodeAvailability(deps: Deps, actor: User, id: string, availability: 'active' | 'drain') {
  requireRole(actor, 'super_admin');
  const node = await requireNode(deps, id);
  if (node.local && availability === 'drain') throw new DomainError('conflict', 'The panel runs on this server: it cannot be drained.');
  await deps.docker.setAvailability(id, availability);
  deps.store.audit(deps.now().toISOString(), actor.id, `node.${availability}`, node.hostname);
}

export async function removeNode(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'super_admin');
  const node = await requireNode(deps, id);
  if (node.local || node.ready) throw new DomainError('conflict', 'Only a server that no longer responds can be removed.');
  await deps.docker.removeNode(id);
  deps.store.audit(deps.now().toISOString(), actor.id, 'node.removed', node.hostname);
}

export async function joinCommand(deps: Deps, actor: User) {
  requireRole(actor, 'super_admin');
  const { token, address } = await deps.docker.joinToken();
  deps.store.audit(deps.now().toISOString(), actor.id, 'node.join_token', 'worker');
  return `docker swarm join --advertise-addr NEW_SERVER_TAILSCALE_IP --token ${token} ${address}`;
}

/**
 * Services without data, with a chosen server and failover, leave it while it does not respond
 * and come back as soon as it recovers.
 */
export async function reconcilePlacement(deps: Deps) {
  const { store, docker } = deps;
  const movable: ServiceSpec[] = [];
  for (const project of store.projects()) {
    for (const app of store.apps(project.id)) {
      for (const environment of store.environments()) {
        const [latest] = store.deployments(app.id, environment.slug, 1);
        if (latest?.status === 'succeeded') movable.push(...latest.services.filter((s) => s.node && s.failover && !s.volume));
      }
    }
  }
  if (!movable.length) return;
  const nodes = await docker.nodes();
  for (const service of movable) {
    const healthy = nodes.some((n) => n.hostname === service.node && n.ready && n.availability === 'active');
    await docker.place(service.name, healthy ? service.node : undefined);
  }
}

/** Cleans up unused images on the other servers; collectImages takes care of this one. */
export async function sweepNodes(deps: Deps) {
  const { store, docker } = deps;
  if ((await docker.nodes()).length < 2) return;
  const repositories = store.projects().flatMap((p) => store.apps(p.id)).flatMap((a) => store.components(a.id)).map((c) => c.image);
  if (repositories.length) await docker.sweep([...new Set(repositories)]);
}
