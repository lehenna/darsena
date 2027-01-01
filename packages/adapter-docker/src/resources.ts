import type { Resources } from '@deploy/core';
import { dockerClient, type DockerTarget } from './client.ts';

const serviceName = (service: any) => String(service.Spec.Name);
const containerName = (container: any) => String(container.Names?.[0] ?? container.Id).replace(/^\//, '');

/** This server's volumes and networks, with who has them mounted or connected. */
export function dockerResources(target: DockerTarget): Resources {
  const { call, ok } = dockerClient(target);
  const holders = async () => Promise.all([ok('GET', '/services'), ok('GET', '/containers/json?all=true')]) as Promise<[any[], any[]]>;
  const unique = (names: string[]) => [...new Set(names)];
  const removed = async (path: string) => (await call('DELETE', path)).status < 300;

  return {
    async volumes() {
      const [[services, containers], list] = await Promise.all([holders(), ok('GET', '/volumes')]);
      return ((list as any).Volumes ?? []).map((volume: any) => ({
        name: String(volume.Name),
        users: unique([
          ...services.filter((s) => s.Spec.TaskTemplate.ContainerSpec.Mounts?.some((m: any) => m.Source === volume.Name)).map(serviceName),
          ...containers.filter((c) => c.Mounts?.some((m: any) => m.Name === volume.Name)).map(containerName),
        ]),
      }));
    },

    async createVolume(name) {
      await ok('POST', '/volumes/create', { Name: name, Labels: { 'darsena.managed': 'true' } });
    },
    // Without "force": if something mounts it, Docker answers with a conflict.
    removeVolume: (name) => removed(`/volumes/${encodeURIComponent(name)}`),

    async networks() {
      const [[services, containers], list] = await Promise.all([holders(), ok('GET', '/networks')]);
      return (list as any[]).map((network) => {
        const matches = (ref: unknown) => ref === network.Id || ref === network.Name;
        return {
          id: String(network.Id),
          name: String(network.Name),
          users: unique([
            ...services.filter((s) => s.Spec.TaskTemplate.Networks?.some((n: any) => matches(n.Target))).map(serviceName),
            ...containers.filter((c) => Object.keys(c.NetworkSettings?.Networks ?? {}).some(matches)).map(containerName),
          ]),
        };
      });
    },

    async createNetwork(name) {
      await ok('POST', '/networks/create', { Name: name, Driver: 'overlay', Attachable: true, Labels: { 'darsena.managed': 'true' } });
    },
    removeNetwork: (id) => removed(`/networks/${encodeURIComponent(id)}`),
  };
}
