import { requireRole } from './access.ts';
import { DomainError, type ServiceSpec, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export async function listNodes({ docker }: Deps, actor: User) {
  requireRole(actor, 'admin');
  return docker.nodes();
}

async function requireNode({ docker }: Deps, id: string) {
  const node = (await docker.nodes()).find((n) => n.id === id);
  if (!node) throw new DomainError('not_found', 'El servidor no existe.');
  return node;
}

/** Vaciar mueve sus servicios sin datos a otros servidores; los que tienen datos se quedan parados. */
export async function setNodeAvailability(deps: Deps, actor: User, id: string, availability: 'active' | 'drain') {
  requireRole(actor, 'super_admin');
  const node = await requireNode(deps, id);
  if (node.local && availability === 'drain') throw new DomainError('conflict', 'En este servidor corre el panel: no se puede vaciar.');
  await deps.docker.setAvailability(id, availability);
  deps.store.audit(deps.now().toISOString(), actor.id, `node.${availability}`, node.hostname);
}

export async function removeNode(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'super_admin');
  const node = await requireNode(deps, id);
  if (node.local || node.ready) throw new DomainError('conflict', 'Solo se puede quitar un servidor que ya no responde.');
  await deps.docker.removeNode(id);
  deps.store.audit(deps.now().toISOString(), actor.id, 'node.removed', node.hostname);
}

export async function joinCommand(deps: Deps, actor: User) {
  requireRole(actor, 'super_admin');
  const { token, address } = await deps.docker.joinToken();
  deps.store.audit(deps.now().toISOString(), actor.id, 'node.join_token', 'worker');
  return `docker swarm join --advertise-addr IP_TAILSCALE_DEL_NUEVO --token ${token} ${address}`;
}

/**
 * Los servicios sin datos con servidor elegido y conmutación salen de él mientras no responda,
 * y vuelven en cuanto se recupera.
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

/** Limpia las imágenes sin uso de los demás servidores; la de este la hace collectImages. */
export async function sweepNodes(deps: Deps) {
  const { store, docker } = deps;
  if ((await docker.nodes()).length < 2) return;
  const repositories = store.projects().flatMap((p) => store.apps(p.id)).flatMap((a) => store.components(a.id)).map((c) => c.image);
  if (repositories.length) await docker.sweep([...new Set(repositories)]);
}
