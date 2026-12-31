import { DomainError, type BlobgateGateway, type Resources } from '@deploy/core';
import { DEPLOYMENT_LABEL, type Builder, type Certificates, type ClusterNode, type BuildRequest, type LocalImage, type Orchestrator, type Registry, type Runner, type ServiceSpec, type TaskRequest } from '@deploy/core';

/** Docker, registro y Blobgate en memoria, para las pruebas y la demo. Quien los usa puede mover su estado. */
export function fakeInfra() {
  const services = new Map<string, ServiceSpec>();
  const state = { healthy: true, failures: 0, restarts: [] as string[], images: [] as LocalImage[], removed: [] as string[], volumes: {} as Record<string, { exists: boolean; users: string[] }> };
  const cluster: ClusterNode[] = [{ id: 'n1', hostname: 'uno', address: '100.0.0.1', manager: true, ready: true, availability: 'active', cpus: 4, memoryBytes: 8e9, local: true }];
  const placed = new Map<string, string | undefined>();
  const docker: Orchestrator = {
    nodes: async () => cluster,
    setAvailability: async (id, availability) => void (cluster.find((n) => n.id === id)!.availability = availability),
    removeNode: async () => {},
    joinToken: async () => ({ token: 'SWMTKN', address: '100.0.0.1:2377' }),
    place: async (name, node) => void placed.set(name, node),
    sweep: async () => {},
    ensureNetwork: async () => {},
    volume: async (name) => state.volumes[name] ?? { exists: false, users: [] },
    apply: async (spec) => void services.set(spec.name, spec),
    async status(name, deploymentId) {
      const spec = services.get(name);
      if (!spec) return { exists: false, desired: 0, running: 0, current: 0, failures: 0 };
      const mine = spec.labels[DEPLOYMENT_LABEL] === deploymentId && state.healthy;
      return { exists: true, desired: spec.replicas, running: state.healthy ? spec.replicas : 0, current: mine ? spec.replicas : 0, failures: state.failures };
    },
    restart: async (name) => void state.restarts.push(name),
    logs: async (name) => `log de ${name}`,
    removeServices: async (label) => {
      const [key, value] = 'app' in label ? ['darsena.app', label.app] : ['darsena.environment', label.environment];
      for (const [name, spec] of services) if (spec.labels[key!] === value) services.delete(name);
    },
    images: async () => state.images,
    usedImages: async () => [...services.values()].map((s) => s.image),
    removeImage: async (id) => (state.removed.push(id), true),
    pruneContainers: async () => 0,
  };
  const built = new Set<string>();
  const builds: BuildRequest[] = [];
  // Las etiquetas que genera el build acaban en un hash: no existen hasta construirlas.
  const registry: Registry = {
    digest: async (_image, tag) => (tag === 'no-existe' || (/-[a-z0-9]{10}$/i.test(tag) && !built.has(tag)) ? undefined : `sha256:${tag}`),
  };
  const builder: Builder = {
    async build(request) {
      builds.push(request);
      request.onLog(`token ${request.gitToken} clave ${request.auth.password}\n`);
      built.add(request.tag);
    },
  };
  const tasks: (TaskRequest | { removed: string })[] = [];
  const runner: Runner = {
    command: async (request) => (tasks.push(request), { ok: true, log: 'hecho' }),
    backup: async (request) => (tasks.push(request), { ok: true, log: `subido con ${request.upload.token}`, bytes: 10 }),
    http: async () => ({ ok: true, log: '200' }),
    restore: async (request) => (tasks.push(request), { ok: true, log: 'restaurado' }),
    upload: async (url) => (tasks.push({ removed: `subida ${url}` }), { ok: true, log: '' }),
    removeObject: async (url) => (tasks.push({ removed: url }), { ok: true, log: '' }),
  };
  const published: string[] = [];
  const certificates: Certificates = {
    inspect: () => ({ names: ['example.com', '*.example.com'], expiresAt: '2041-01-01T00:00:00.000Z' }),
    publish: (list) => void published.splice(0, published.length, ...list.map((c) => c.name)),
  };
  const spaces: { slug: string; name: string; active: boolean }[] = [];
  const spaceUsers: { id: number; username: string; apiOnly: boolean }[] = [];
  const blobgate: BlobgateGateway = {
    async call<T>(access: { url: string; token: string }, method: string, path: string, body?: object) {
      if (!access.token.startsWith('bga_valido')) throw new DomainError('blobgate_error', 'Blobgate: The token is not valid or has expired.');
      const input = body as { slug: string; username: string };
      const reply = (value: unknown) => value as T;
      const lists: Record<string, unknown> = { '/buckets': [{ id: 1, name: 'OVH' }], '/apps': spaces };
      if (method === 'GET') return reply(lists[path] ?? spaceUsers);
      if (method === 'DELETE') return reply(void spaceUsers.splice(spaceUsers.findIndex((u) => path === `/users/${u.id}`), 1));
      if (path === '/apps') return reply(void spaces.push({ slug: input.slug, name: input.slug, active: true }));
      if (path === '/users') {
        const user = { id: spaceUsers.length + 2, username: input.username, apiOnly: true };
        spaceUsers.push(user);
        return reply({ id: user.id });
      }
      return reply(path.endsWith('/tokens') ? { token: 'bg_token-de-la-app' } : undefined);
    },
  };
  const volumes = [{ name: 'suelto', users: [] as string[] }, { name: 'ocupado', users: ['web'] }];
  const networks = [{ id: 'n-proxy', name: 'proxy_net', users: [] as string[] }];
  const drop = <T>(list: T[], match: (item: T) => boolean) => list.splice(list.findIndex(match), 1).length === 1;
  const resources: Resources = {
    volumes: async () => volumes,
    createVolume: async (name) => void volumes.push({ name, users: [] }),
    removeVolume: async (name) => drop(volumes, (v) => v.name === name),
    networks: async () => networks,
    createNetwork: async (name) => void networks.push({ id: `n-${name}`, name, users: [] }),
    removeNetwork: async (id) => drop(networks, (n) => n.id === id),
  };
  return { resources, blobgate, spaces, spaceUsers, cluster, placed, certificates, published, docker, registry, builder, builds, runner, tasks, services, state };
}
