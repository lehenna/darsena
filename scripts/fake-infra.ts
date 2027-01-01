// Fake Docker and GHCR: just enough to see a deployment locally. Nothing runs.
import { createServer, type IncomingMessage } from 'node:http';

const port = Number(process.env.DOCKER_PORT ?? 38998);
const services = new Map<string, { ID: string; Version: { Index: number }; Spec: any }>();

const built = new Set<string>();
const drained = new Set<string>();
const frame = (text: string) => {
  const header = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]);
  header.writeUInt32BE(Buffer.byteLength(text), 4);
  return Buffer.concat([header, Buffer.from(text)]);
};

const read = async (req: IncomingMessage) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  return text ? JSON.parse(text) : undefined;
};

// A long fixed log, to check that scrolling up loads earlier lines.
const SAMPLE = ['INFO request served', '{"level":"debug","msg":"database connection opened"}', '{"level":40,"msg":"slow query: 1200 ms"}', 'ERROR could not send the email', 'GET /health 200'];
const history = Array.from({ length: 1500 }, (_, i) => `${new Date(Date.now() - (1500 - i) * 1000).toISOString()} ${SAMPLE[i % 7] ?? 'GET /health 200'} (line ${i + 1})`);

const volumes = new Set(['old-copy', 'darsena_data']);
const networks = new Set(['bridge', 'proxy_net', 'unused']);
createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost');
  const path = url.pathname;
  const send = (status: number, body: object = {}) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const body = await read(req);

  // Registry
  if (path === '/token') return send(200, { token: 'local' });
  if (path === '/_built') return send(200, { ok: built.add(url.searchParams.get('tag')!).size });
  if (path.startsWith('/v2/')) {
    const tag = decodeURIComponent(path.split('/').at(-1)!);
    // Build tags end in a hash: they do not exist until built.
    if (/-[a-z0-9]{10}$/i.test(tag) && !built.has(tag)) return res.writeHead(404).end();
    return res.writeHead(200, { 'docker-content-digest': `sha256:${'a'.repeat(64)}` }).end();
  }

  if (path === '/configs') return send(200, []);
  if (path === '/configs/create') return send(201, { ID: 'cfg' });
  if (path === '/containers/task/archive') return send(200, {});

  // One-off containers (crons and backups)
  if (path === '/volumes/create') volumes.add(body.Name ?? 'task');
  if (path === '/volumes/create' || path === '/containers/create') return send(201, { Id: 'task' });
  if (req.method === 'DELETE' && path.startsWith('/volumes/')) volumes.delete(decodeURIComponent(path.slice(9)));
  if (path.startsWith('/volumes/') || path === '/containers/task') return send(204);
  if (path === '/containers/task/start') return send(204);
  if (path === '/containers/task/wait') return send(200, { StatusCode: 0 });
  if (path === '/containers/task/logs') return res.writeHead(200).end(frame('simulated output\nbytes=1048576\n'));
  if (path.endsWith('/logs')) {
    const since = Number(url.searchParams.get('since') ?? 0) * 1000;
    const tail = Number(url.searchParams.get('tail') ?? 0);
    const lines = history.filter((line) => Date.parse(line.split(' ')[0]!) >= since);
    return res.writeHead(200).end(frame(`${(tail ? lines.slice(-tail) : lines).join('\n')}\n`));
  }

  // Docker: two servers to see the Servers screen.
  const node = (ID: string, Hostname: string, Addr: string, Role: string) => ({
    ID, Version: { Index: 1 }, Spec: { Role, Availability: drained.has(ID) ? 'drain' : 'active' },
    Description: { Hostname, Resources: { NanoCPUs: 4e9, MemoryBytes: 8 * 2 ** 30 } }, Status: { State: 'ready', Addr },
  });
  const nodes = () => [node('n1', 'primary', '100.0.0.1', 'manager'), node('n2', 'secondary', '100.0.0.2', 'worker')];
  if (path === '/info') return send(200, { Swarm: { NodeID: 'n1', RemoteManagers: [{ Addr: '100.0.0.1:2377' }] } });
  if (path === '/swarm') return send(200, { JoinTokens: { Worker: 'SWMTKN-simulated' } });
  if (path === '/nodes') return send(200, nodes());
  const one = /^\/nodes\/(n\d)(\/update)?$/.exec(path);
  if (one) {
    if (one[2]) drained[body.Availability === 'drain' ? 'add' : 'delete'](one[1]!);
    return send(200, nodes().find((n) => n.ID === one[1]));
  }
  if (path === '/volumes') return send(200, { Volumes: [...volumes].map((Name) => ({ Name })) });
  if (path === '/networks') return send(200, [...networks].map((Name) => ({ Id: Name, Name })));
  if (path === '/networks/create') return send(201, { Id: (networks.add(body.Name), body.Name) });
  if (path.startsWith('/networks/')) return send(req.method === 'DELETE' && !networks.delete(path.slice(10)) ? 404 : 200);
  if (path === '/services/create') {
    services.set(body.Name, { ID: body.Name, Version: { Index: 1 }, Spec: body });
    return send(201, { ID: body.Name });
  }
  if (path === '/services') return send(200, [...services.values()]);
  const match = /^\/services\/([^/]+)(\/update)?$/.exec(path);
  if (match) {
    const service = services.get(decodeURIComponent(match[1]!));
    if (!service) return send(404, { message: 'no such service' });
    if (req.method === 'DELETE') services.delete(service.ID);
    if (match[2]) Object.assign(service, { Spec: body, Version: { Index: service.Version.Index + 1 } });
    return send(200, service);
  }
  if (path === '/tasks') {
    const [name] = JSON.parse(url.searchParams.get('filters')!).service;
    const spec = services.get(name)?.Spec;
    return send(200, Array.from({ length: spec?.Mode.Replicated?.Replicas ?? 0 }, () => ({
      Spec: spec.TaskTemplate, Status: { State: 'running' }, DesiredState: 'running',
    })));
  }
  if (path === '/images/json' || path === '/containers/json') return send(200, []);
  send(404, { message: 'not simulated' });
}).listen(port, '127.0.0.1', () => console.log(`Fake Docker at http://127.0.0.1:${port}`));
