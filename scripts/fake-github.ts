// Fake GitHub for local development. The account that "signs in" is FAKE_LOGIN.
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_PORT ?? 38999);
const login = process.env.FAKE_LOGIN ?? 'dev-owner';
const idOf = (name: string) => [...name.toLowerCase()].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1_000_000_000, 7);

createServer((req, res) => {
  const url = new URL(req.url!, 'http://localhost');
  const json = (body: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (url.pathname === '/app') return json({ owner: { login: 'acme' }, client_id: 'Iv1.local', slug: 'darsena-local' });
  if (url.pathname === '/app/installations') return json([{ id: 1 }]);
  if (url.pathname === '/app/installations/1/access_tokens') return json({ token: 'local-installation' });
  if (url.pathname === '/installation/repositories') {
    return json({ repositories: ['acme/landing', 'acme/ui', 'acme/tournaments'].map((full_name) => ({ full_name, private: true })) });
  }
  if (url.pathname.endsWith('/installation')) return json({ id: 1 });
  if (url.pathname.endsWith('/actions/workflows')) {
    return json({ workflows: [['CI', 'ci'], ['Desktop apps', 'desktop'], ['Lint', 'lint']].map(([name, file]) => ({ name, path: `.github/workflows/${file}.yml`, state: 'active' })) });
  }
  if (url.pathname.endsWith('/releases')) {
    return json(['v0.3.0', 'v0.2.0'].map((tag_name) => ({ tag_name, name: tag_name, published_at: '2026-12-01T00:00:00Z', draft: false, prerelease: false })));
  }
  if (url.pathname.endsWith('/contents/Dockerfile')) return res.writeHead(200).end('FROM node:26-slim\nEXPOSE 3000\n');
  if (url.pathname.endsWith('/contents/docker-compose.yml')) return res.writeHead(200).end('services:\n  db:\n    image: postgres:16-alpine\n  cache:\n    image: redis:7-alpine\n');
  if (url.pathname.endsWith('/contents/darsena.compose.yml')) {
    return res.writeHead(200).end(`services:
  api:
    build: { context: ., target: api }
    expose: ["3000"]
    environment: { NODE_ENV: production }
    deploy: { replicas: 2 }
    x-darsena: { release_command: bun migrate.ts }
  worker:
    build: { context: ., target: worker }
    hostname: worker-{{.Task.Slot}}
    depends_on: [db]
  db:
    image: postgres:16-alpine
`);
  }
  if (url.pathname.includes('/commits/')) return json({ sha: 'a'.repeat(40) });
  if (url.pathname === '/login/oauth/authorize') {
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'local-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    return res.writeHead(302, { location: back.href }).end();
  }
  if (url.pathname === '/login/oauth/access_token') return json({ access_token: 'local-token' });
  if (url.pathname === '/user') return json({ id: idOf(login), login, name: 'Test Person', type: 'User' });
  if (url.pathname.startsWith('/users/')) {
    const name = decodeURIComponent(url.pathname.slice(7));
    return json({ id: idOf(name), login: name, type: 'User' });
  }
  res.writeHead(404).end('{}');
}).listen(port, '127.0.0.1', () => console.log(`Fake GitHub at http://127.0.0.1:${port}`));
