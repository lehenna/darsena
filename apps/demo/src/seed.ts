// Datos de ejemplo, creados por la misma API que usa el panel.
import { issueBootstrapToken, type Deps } from '@deploy/core';
import { request, type Server } from './network.ts';

export async function seed(server: Server, deps: Deps, signIn: (claim: string) => string) {
  let session = '';
  async function send<T>(method: string, path: string, body?: object): Promise<T> {
    const response = await server.fetch(request(method, `/api/v1${path}`, session, body && JSON.stringify(body)));
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const token = issueBootstrapToken(deps)!;
  await send('POST', '/setup', {
    token, org: 'muelle', appId: 7, clientId: 'Iv1.demo', clientSecret: 'demo',
    privateKey: 'clave de ejemplo', registryUser: 'muelle', registryToken: 'demo',
  });
  session = signIn(token);
  await send('POST', '/members', { login: 'grumete', role: 'viewer' });

  const project = await send<{ id: string }>('POST', '/projects', { slug: 'comercio', name: 'Comercio' });
  const environment = 'quality';
  const service = (input: object) => send<{ id: string }>('POST', `/projects/${project.id}/services`, { environment, node: 'uno', ...input });
  const database = await service({ kind: 'postgres', slug: 'datos', version: '17-alpine' });
  const cache = await service({ kind: 'redis', slug: 'cache', version: '7-alpine' });
  const files = await service({ kind: 'blobgate', slug: 'archivos', version: '0.3.0', masterKey: 'x'.repeat(32) });

  const shop = await send<{ id: string }>('POST', `/projects/${project.id}/apps`, {
    slug: 'tienda', repo: 'muelle/tienda', components: [{ name: 'web', image: 'ghcr.io/muelle/tienda', internalPort: 3000 }],
  });
  const [component] = (await send<{ components: { id: string }[] }>('GET', `/apps/${shop.id}`)).components;
  await send('PATCH', `/components/${component!.id}/${environment}/env`, {
    revision: 0, set: [{ key: 'LOG_LEVEL', value: 'info', secret: false }, { key: 'PAYMENTS_KEY', value: 'ejemplo', secret: true }],
  });

  const deploy = (appId: string, body: object = {}) => send<{ id: string }>('POST', `/apps/${appId}/${environment}/deployments`, body);
  // El despliegue avanza en segundo plano: se consulta hasta que termina.
  async function settle(appId: string) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const state = await send<{ deployments?: { status: string }[] }>('GET', `/apps/${appId}/${environment}/state`);
      if (state.deployments?.[0]?.status === 'succeeded') return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  for (const item of [database, cache, files]) {
    await deploy(item.id);
    await settle(item.id);
  }
  await send('PUT', `/apps/${files.id}/${environment}/blobgate`, { url: 'http://archivos.demo', token: `bga_${'demo'.repeat(8)}` });
  for (const item of [database, cache, files]) await send('POST', '/connections', { componentId: component!.id, serviceAppId: item.id, environment });
  await deploy(shop.id, { releaseTag: 'v1.4.0' });
  await settle(shop.id);

  await send('POST', `/projects/${project.id}/apps`, {
    slug: 'blog', repo: 'muelle/blog', components: [{ name: 'web', image: 'ghcr.io/muelle/blog', internalPort: 3000 }],
  });
}
