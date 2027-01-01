import { randomUUID } from 'node:crypto';
import { DEPLOYMENT_LABEL, DomainError, REVISION_LABEL, type Orchestrator, type ServiceSpec } from '@deploy/core';
import { authHeader, demux, dockerClient, query, type DockerTarget } from './client.ts';
import { traefikLabels } from './traefik.ts';

export { dockerCliBuilder, type DockerCli } from './builder.ts';
export { dockerRunner } from './runner.ts';
export { dockerResources } from './resources.ts';
export { demux, traefikLabels, type DockerTarget };

/** Network shared with Traefik and Blobgate. */
export const PUBLIC_NETWORK = 'proxy_net';

const SECOND = 1_000_000_000;

export function serviceBody(spec: ServiceSpec, configIds: Record<string, string> = {}) {
  const aliases = [...new Set([spec.network.alias, ...(spec.network.shortAlias ? [spec.network.shortAlias] : [])])];
  const health = spec.healthcheck;
  return {
    Name: spec.name,
    Labels: { ...spec.labels, ...traefikLabels(spec, PUBLIC_NETWORK) },
    TaskTemplate: {
      ContainerSpec: {
        Image: spec.image,
        Env: Object.entries(spec.env).map(([key, value]) => `${key}=${value}`),
        // The deployment label stays on the service only: on the container it would restart it on every deploy.
        Labels: Object.fromEntries(Object.entries(spec.labels).filter(([key]) => key !== DEPLOYMENT_LABEL)),
        ...(spec.command && { Args: spec.command }),
        ...(spec.hostname && { Hostname: spec.hostname }),
        ...(health && {
          Healthcheck: {
            Test: ['CMD-SHELL', health.command], Interval: health.intervalSeconds * SECOND, Timeout: 5 * SECOND,
            StartPeriod: health.startSeconds * SECOND, Retries: 3,
          },
        }),
        ...(spec.stopGraceSeconds !== undefined && { StopGracePeriod: spec.stopGraceSeconds * SECOND }),
        ...(spec.files?.length && {
          Configs: spec.files.map((f) => ({ ConfigName: f.name, ConfigID: configIds[f.name], File: { Name: f.path, UID: '0', GID: '0', Mode: 0o444 } })),
        }),
        ...(spec.volume && { Mounts: [{ Type: 'volume', Source: spec.volume.name, Target: spec.volume.path }] }),
      },
      // With no domain and nothing public, the service stays in its project's network only.
      Networks: [...(spec.domain || spec.sharedNetwork ? [{ Target: PUBLIC_NETWORK }] : []), { Target: spec.network.name, Aliases: aliases },
        ...(spec.networks ?? []).map((n) => ({ Target: n.name, ...(n.alias && { Aliases: [n.alias] }) }))],
      RestartPolicy: { Condition: 'any', Delay: 5_000_000_000 },
      Placement: { Constraints: pin(spec.node) },
    },
    Mode: { Replicated: { Replicas: spec.replicas } },
    UpdateConfig: { Parallelism: 1, Order: spec.updateOrder, FailureAction: 'rollback', Monitor: 15_000_000_000 },
    RollbackConfig: { Parallelism: 1, Order: spec.updateOrder },
  };
}

const JOB_IMAGE = 'docker:28-cli';
const pin = (node?: string) => (node ? [`node.hostname==${node}`] : []);

/** "repo:tag" or "repo@digest" → "repo". */
const repositoryOf = (ref: string) => ref.split('@')[0]!.replace(/:[^/:]*$/, '');

export function dockerOrchestrator(target: DockerTarget): Orchestrator {
  const { raw, call, ok, failed } = dockerClient(target);

  async function service(name: string): Promise<any | undefined> {
    const response = await call('GET', `/services/${encodeURIComponent(name)}`);
    if (response.status === 404) return undefined;
    if (response.status >= 300) throw failed(response.body, response.status);
    return response.body;
  }

  /** Creates the missing Docker configs and returns their ids by name. */
  async function configIds(spec: ServiceSpec) {
    const ids: Record<string, string> = {};
    for (const file of spec.files ?? []) {
      const found: any[] = await ok('GET', `/configs?filters=${query({ name: [file.name] })}`);
      const exact = found.find((c) => c.Spec.Name === file.name);
      ids[file.name] = exact?.ID ?? (await ok('POST', '/configs/create', {
        Name: file.name, Data: Buffer.from(file.content).toString('base64'), Labels: { 'darsena.managed': 'true' },
      })).ID;
    }
    return ids;
  }

  const info = async () => (await ok('GET', '/info')).Swarm;

  /**
   * The API only sees volumes and images of the panel's node. For the others a Swarm job runs
   * the script there and is deleted when it finishes.
   */
  async function job(script: string, env: Record<string, string>, constraints: string[], everywhere = false) {
    const { ID } = await ok('POST', '/services/create', {
      Name: `darsena-job-${randomUUID().slice(0, 8)}`,
      Labels: { 'darsena.managed': 'true' },
      TaskTemplate: {
        ContainerSpec: {
          Image: JOB_IMAGE, Command: ['sh', '-c'], Args: [script],
          Env: Object.entries(env).map(([key, value]) => `${key}=${value}`),
          Mounts: [{ Type: 'bind', Source: '/var/run/docker.sock', Target: '/var/run/docker.sock' }],
        },
        RestartPolicy: { Condition: 'none' },
        Placement: { Constraints: constraints },
      },
      Mode: everywhere ? { GlobalJob: {} } : { ReplicatedJob: { MaxConcurrent: 1, TotalCompletions: 1 } },
    });
    try {
      for (let attempt = 0; attempt < 90; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const tasks: any[] = await ok('GET', `/tasks?filters=${query({ service: [ID] })}`);
        if (tasks.length && tasks.every((t) => ['complete', 'failed', 'rejected'].includes(t.Status.State))) {
          if (tasks.some((t) => t.Status.State !== 'complete')) throw new DomainError('docker_error', 'The check on the other server failed.');
          return demux((await raw('GET', `/services/${ID}/logs?stdout=1&stderr=1`)).data);
        }
      }
      throw new DomainError('docker_error', 'The other server did not answer in time.');
    } finally {
      await call('DELETE', `/services/${ID}`);
    }
  }

  async function nodes() {
    const [list, swarm] = await Promise.all([ok('GET', '/nodes') as Promise<any[]>, info()]);
    return list.map((n) => ({
      id: String(n.ID),
      hostname: String(n.Description.Hostname),
      address: String(n.Status.Addr),
      manager: n.Spec.Role === 'manager',
      ready: n.Status.State === 'ready',
      availability: n.Spec.Availability as 'active' | 'pause' | 'drain',
      cpus: n.Description.Resources.NanoCPUs / SECOND,
      memoryBytes: Number(n.Description.Resources.MemoryBytes),
      local: n.ID === swarm.NodeID,
    }));
  }

  return {
    nodes,

    async setAvailability(id, availability) {
      const node = await ok('GET', `/nodes/${encodeURIComponent(id)}`);
      await ok('POST', `/nodes/${node.ID}/update?version=${node.Version.Index}`, { ...node.Spec, Availability: availability });
    },

    async removeNode(id) {
      await ok('DELETE', `/nodes/${encodeURIComponent(id)}`);
    },

    async joinToken() {
      const [swarm, self] = await Promise.all([ok('GET', '/swarm'), info()]);
      return { token: String(swarm.JoinTokens.Worker), address: String(self.RemoteManagers[0].Addr) };
    },

    async place(name, node) {
      const wanted = pin(node);
      // Swarm changes the version while applying an update: read again and retry.
      for (let attempt = 1; ; attempt++) {
        const current = await service(name);
        if (!current) return;
        const spec = current.Spec;
        if ((spec.TaskTemplate.Placement?.Constraints ?? []).join() === wanted.join()) return;
        spec.TaskTemplate.Placement = { ...spec.TaskTemplate.Placement, Constraints: wanted };
        const response = await call('POST', `/services/${current.ID}/update?version=${current.Version.Index}&registryAuthFrom=spec`, spec);
        if (response.status < 300) return;
        if (attempt === 5 || !String(response.body?.message).includes('out of sequence')) throw failed(response.body, response.status);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    },

    async sweep(repositories) {
      const local = (await info()).NodeID;
      // Without "-f": an image in use is not deleted.
      await job(
        'docker container prune -f --filter label=darsena.managed=true --filter until=1h; for r in $REPOSITORIES; do docker images -q "$r" | sort -u | xargs -r docker rmi || true; done',
        { REPOSITORIES: repositories.join(' ') }, [`node.id!=${local}`], true,
      );
    },

    async volume(name, node) {
      const all = await nodes();
      const target = all.find((n) => n.hostname === node);
      if (!target || target.local) {
        const found = await call('GET', `/volumes/${encodeURIComponent(name)}`);
        if (found.status === 404) return { exists: false, users: [] };
        if (found.status >= 300) throw failed(found.body, found.status);
      } else {
        if (!target.ready) throw new DomainError('docker_error', '{server} does not respond.', { server: target.hostname });
        const output = await job('docker volume inspect "$VOLUME" >/dev/null 2>&1 && echo yes || echo no', { VOLUME: name }, pin(node));
        if (!output.includes('yes')) return { exists: false, users: [] };
      }
      const services: any[] = await ok('GET', '/services');
      const elsewhere = (s: any) => node && s.Spec.TaskTemplate.Placement?.Constraints?.some((c: string) => c.startsWith('node.hostname==') && c !== pin(node)[0]);
      const users = services
        .filter((s) => (s.Spec.Mode.Replicated?.Replicas ?? 0) > 0 && !elsewhere(s)
          && s.Spec.TaskTemplate.ContainerSpec.Mounts?.some((m: any) => m.Source === name))
        .map((s) => String(s.Spec.Name));
      if (!target || target.local) {
        const containers: any[] = await ok('GET', `/containers/json?filters=${query({ volume: [name], status: ['running'] })}`);
        users.push(...containers.filter((c) => !c.Labels?.['com.docker.swarm.service.name']).map((c) => String(c.Names[0]).slice(1)));
      }
      return { exists: true, users };
    },

    async ensureNetwork(name) {
      const found = await call('GET', `/networks/${encodeURIComponent(name)}`);
      if (found.status !== 404) return;
      await ok('POST', '/networks/create', {
        Name: name, Driver: 'overlay', Attachable: true, Labels: { 'darsena.managed': 'true' },
        // Between servers traffic goes over Tailscale (MTU 1280) minus the VXLAN header.
        Options: { 'com.docker.network.driver.mtu': '1230' },
      });
    },

    async apply(spec, auth) {
      const current = await service(spec.name);
      if (current && current.Spec.Labels?.['darsena.managed'] !== 'true') {
        throw new DomainError('conflict', 'There is already a service "{service}" that the panel did not create.', { service: spec.name });
      }
      const body = serviceBody(spec, await configIds(spec));
      // The GHCR credential is not sent to other registries.
      const credentials = authHeader(spec.image.startsWith('ghcr.io/') ? auth : undefined);
      if (!current) return void (await ok('POST', '/services/create', body, credentials));
      const next = body as ReturnType<typeof serviceBody> & { TaskTemplate: { ForceUpdate?: number } };
      next.TaskTemplate.ForceUpdate = current.Spec.TaskTemplate.ForceUpdate ?? 0;
      await ok('POST', `/services/${current.ID}/update?version=${current.Version.Index}`, next, credentials);
    },

    async status(name, revision, since) {
      const current = await service(name);
      if (!current) return { exists: false, desired: 0, running: 0, current: 0, failures: 0 };
      const tasks: any[] = await ok('GET', `/tasks?filters=${query({ service: [current.Spec.Name] })}`);
      const mine = (task: any) => task.Spec.ContainerSpec.Labels?.[REVISION_LABEL] === revision;
      // What happened before this deployment says nothing about it.
      const recent = (at?: string) => !!at && Date.parse(at) >= Date.parse(since);
      const running = tasks.filter((t) => t.Status.State === 'running' && t.DesiredState === 'running');
      return {
        exists: true,
        desired: current.Spec.Mode.Replicated?.Replicas ?? 0,
        running: running.length,
        current: running.filter(mine).length,
        failures: tasks.filter((t) => mine(t) && recent(t.CreatedAt) && ['failed', 'rejected'].includes(t.Status.State)).length,
        updateState: recent(current.UpdateStatus?.StartedAt) ? current.UpdateStatus.State : undefined,
      };
    },

    async restart(name) {
      const current = await service(name);
      if (!current) throw new DomainError('not_found', 'The service does not exist.');
      const spec = current.Spec;
      spec.TaskTemplate.ForceUpdate = (spec.TaskTemplate.ForceUpdate ?? 0) + 1;
      // Without a registry header, Swarm reuses the credentials of the current spec.
      await ok('POST', `/services/${current.ID}/update?version=${current.Version.Index}&registryAuthFrom=spec`, spec);
    },

    async logs(name, { lines, since }) {
      const range = since ? `since=${Math.floor(Date.parse(since) / 1000)}` : `tail=${lines}`;
      const response = await raw('GET', `/services/${encodeURIComponent(name)}/logs?stdout=1&stderr=1&timestamps=1&${range}`);
      if (response.status >= 300) throw new DomainError('docker_error', "Docker could not read the service's logs.");
      return demux(response.data);
    },

    async removeServices(label) {
      const filter = 'app' in label ? `darsena.app=${label.app}` : `darsena.environment=${label.environment}`;
      const services: any[] = await ok('GET', `/services?filters=${query({ label: [filter] })}`);
      for (const item of services) await ok('DELETE', `/services/${item.ID}`);
    },

    async images() {
      const images: any[] = await ok('GET', '/images/json?digests=true');
      return images.map((image) => {
        const refs = [...(image.RepoTags ?? []), ...(image.RepoDigests ?? [])].filter((ref: string) => !ref.startsWith('<none>'));
        return { id: String(image.Id), repository: refs.length ? repositoryOf(refs[0]) : '', refs };
      });
    },

    async usedImages() {
      const [services, containers] = await Promise.all([ok('GET', '/services'), ok('GET', '/containers/json?all=true')]);
      return [
        ...(services as any[]).map((s) => String(s.Spec.TaskTemplate.ContainerSpec.Image)),
        ...(containers as any[]).flatMap((c) => [String(c.Image), String(c.ImageID)]),
      ];
    },

    async removeImage(id) {
      // Without "force": if something uses it, Docker answers with a conflict and it stays.
      return (await call('DELETE', `/images/${encodeURIComponent(id)}`)).status < 300;
    },

    async pruneContainers(finishedBefore) {
      const list: any[] = await ok('GET', `/containers/json?all=true&filters=${query({ label: ['darsena.managed=true'], status: ['exited'] })}`);
      let removed = 0;
      for (const { Id } of list) {
        const detail = await call('GET', `/containers/${Id}/json`);
        if (detail.status >= 300 || Date.parse(detail.body.State.FinishedAt) > finishedBefore.getTime()) continue;
        if ((await call('DELETE', `/containers/${Id}?v=true`)).status < 300) removed++;
      }
      return removed;
    },
  };
}
