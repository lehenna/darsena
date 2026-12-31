import { requireRole } from './access.ts';
import { serviceName } from './deploy.ts';
import { DomainError, type User } from './domain.ts';
import type { Deps } from './ports.ts';
import { isImageUsed } from './retention.ts';

export type ResourceKind = 'volumes' | 'networks' | 'images';

/** Las redes de Docker y de la instalación: sin ellas nada funciona. */
const SYSTEM_NETWORKS = new Set(['bridge', 'host', 'none', 'ingress', 'docker_gwbridge', 'proxy_net']);
const isPanel = (name: string) => name.startsWith('darsena');

export interface Resource {
  id: string;
  name: string;
  /** Quién lo tiene montado o conectado ahora. */
  users: string[];
  /** Por qué no se puede borrar aunque nadie lo esté usando. */
  keptBy?: string;
}

/**
 * Lo que cada app configurada tendrá montado o conectado, aunque ahora esté
 * detenida: un volumen sin usar puede guardar sus datos.
 */
function reserved(deps: Deps) {
  const { store } = deps;
  const volumes = new Map<string, string>();
  const networks = new Map<string, string>();
  for (const project of store.projects()) {
    for (const app of store.apps(project.id)) {
      for (const { slug: environment } of store.environments()) {
        networks.set(`${project.slug}_${environment}`, `proyecto ${project.slug}`);
        for (const component of store.components(app.id)) {
          if (!component.volumePath) continue;
          const name = serviceName(deps, [project.slug, app.slug, component.name, environment]);
          volumes.set(store.config(component.id, environment).volumeName ?? `${name}_data`, `${project.slug}/${app.slug} (${environment})`);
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
  const kept = (name: string, map: Map<string, string>) => {
    if (isPanel(name)) return 'el panel';
    return SYSTEM_NETWORKS.has(name) ? 'Docker' : map.get(name);
  };
  return {
    volumes: foundVolumes.map((v) => ({ id: v.name, name: v.name, users: v.users, keptBy: kept(v.name, volumes) })),
    networks: foundNetworks.map((n) => ({ id: n.id, name: n.name, users: n.users, keptBy: kept(n.name, networks) })),
    images: images.map((i) => ({ id: i.id, name: i.refs[0] ?? i.id.slice(0, 19), users: isImageUsed(i, used) ? ['en uso'] : [] })),
  };
}

const NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,62}$/;

export async function createResource(deps: Deps, actor: User, kind: ResourceKind, name: string) {
  requireRole(actor, 'admin');
  if (kind === 'images') throw new DomainError('invalid_config', 'Las imágenes se construyen o se descargan al desplegar.');
  if (!NAME.test(name) || isPanel(name)) throw new DomainError('invalid_config', 'Usa letras, números, puntos y guiones. "darsena" está reservado.');
  const list = await (kind === 'volumes' ? deps.resources.volumes() : deps.resources.networks());
  if (list.some((r) => r.name === name)) throw new DomainError('conflict', `"${name}" ya existe.`);
  await (kind === 'volumes' ? deps.resources.createVolume(name) : deps.resources.createNetwork(name));
  deps.store.audit(deps.now().toISOString(), actor.id, `resource.created`, `${kind}: ${name}`);
}

/**
 * Solo borra lo que nadie usa ni tiene reservado. Un volumen son datos sin
 * vuelta atrás: además exige super_admin y escribir su nombre.
 */
export async function removeResource(deps: Deps, actor: User, kind: ResourceKind, id: string, confirm: string | undefined) {
  requireRole(actor, kind === 'volumes' ? 'super_admin' : 'admin');
  const resource = (await listResources(deps, actor))[kind].find((r) => r.id === id);
  if (!resource) throw new DomainError('not_found', 'Ya no existe.');
  if (resource.users.length) throw new DomainError('conflict', `Lo usa ${resource.users.join(', ')}. Detenlo antes.`);
  if (resource.keptBy) throw new DomainError('conflict', `Está reservado para ${resource.keptBy}.`);
  if (kind === 'volumes' && confirm !== resource.name) throw new DomainError('confirmation_required', `Escribe ${resource.name} para confirmar.`);

  const remove = { volumes: deps.resources.removeVolume, networks: deps.resources.removeNetwork, images: deps.docker.removeImage }[kind];
  if (!(await remove(id))) throw new DomainError('docker_error', 'Docker no permitió borrarlo: algo lo está usando.');
  deps.store.audit(deps.now().toISOString(), actor.id, 'resource.removed', `${kind}: ${resource.name}`);
}
