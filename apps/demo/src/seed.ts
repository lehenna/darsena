// Sample data, created through the same API the panel uses.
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
    token, org: 'harbor', appId: 7, clientId: 'Iv1.demo', clientSecret: 'demo',
    privateKey: 'sample key', registryUser: 'harbor', registryToken: 'demo',
  });
  session = signIn(token);
  await send('POST', '/members', { login: 'deckhand', role: 'viewer' });

  const project = await send<{ id: string }>('POST', '/projects', { slug: 'commerce', name: 'Commerce' });
  const environment = 'quality';
  const service = (input: object) => send<{ id: string }>('POST', `/projects/${project.id}/services`, { environment, node: 'one', ...input });
  const database = await service({ kind: 'postgres', slug: 'data', version: '17-alpine' });
  const cache = await service({ kind: 'redis', slug: 'cache', version: '7-alpine' });
  const files = await service({ kind: 'blobgate', slug: 'files', version: '0.3.0', masterKey: 'x'.repeat(32) });

  const shop = await send<{ id: string }>('POST', `/projects/${project.id}/apps`, {
    slug: 'shop', repo: 'harbor/shop', components: [{ name: 'web', image: 'ghcr.io/harbor/shop', internalPort: 3000 }],
  });
  const [component] = (await send<{ components: { id: string }[] }>('GET', `/apps/${shop.id}`)).components;
  await send('PATCH', `/components/${component!.id}/${environment}/env`, {
    revision: 0, set: [{ key: 'LOG_LEVEL', value: 'info', secret: false }, { key: 'PAYMENTS_KEY', value: 'sample', secret: true }],
  });

  const deploy = (appId: string, body: object = {}) => send<{ id: string }>('POST', `/apps/${appId}/${environment}/deployments`, body);
  // The deployment moves on in the background: poll until it ends.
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
  await send('PUT', `/apps/${files.id}/${environment}/blobgate`, { url: 'http://files.demo', token: `bga_${'demo'.repeat(8)}` });
  for (const item of [database, cache, files]) await send('POST', '/connections', { componentId: component!.id, serviceAppId: item.id, environment });
  await deploy(shop.id, { releaseTag: 'v1.4.0' });
  await settle(shop.id);

  await send('POST', `/projects/${project.id}/apps`, {
    slug: 'blog', repo: 'harbor/blog', components: [{ name: 'web', image: 'ghcr.io/harbor/blog', internalPort: 3000 }],
  });
}
