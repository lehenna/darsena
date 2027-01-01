import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeReader } from '../src/index.ts';

const read = (text: string) => composeReader()(text, 'Org/App', 'deploy/darsena.compose.yml');

test('turns compose services into components', () => {
  const [api, worker, cdn] = read(`
x-server: &server
  build: { context: .., dockerfile: deploy/Dockerfile, target: server }
services:
  api:
    <<: *server
    command: ["sh", "-c", "bun migrate.ts && exec bun main.js"]
    expose: ["3000"]
    environment: { NODE_ENV: production, SECRET: "\${SECRET}" }
    deploy: { replicas: 2 }
    healthcheck: { test: ["CMD-SHELL", "echo $$HOSTNAME"], interval: 1m30s }
    x-darsena: { release_command: bun migrate.ts }
  worker:
    <<: *server
    hostname: worker-{{.Task.Slot}}
    x-darsena: { version_file: ../apps/worker/package.json, shared_network: true }
  cdn:
    image: nginx:1.27-alpine
    configs: [{ source: site, target: /etc/nginx/templates/default.conf.template }]
  local-db:
    image: postgres:16
    profiles: [dev]
configs:
  site: { file: ./cdn.conf.template }
`);
  assert.equal(api!.component.image, 'ghcr.io/org/app-server');
  assert.equal(api!.component.context, '.');
  assert.equal(api!.component.command, 'sh -c "bun migrate.ts && exec bun main.js"');
  assert.equal(api!.component.internalPort, 3000);
  assert.equal(api!.replicas, 2);
  assert.deepEqual(api!.component.defaults, { NODE_ENV: 'production' });
  assert.equal(api!.component.healthcheck!.command, 'echo $HOSTNAME');
  assert.equal(api!.component.healthcheck!.intervalSeconds, 90);
  assert.equal(worker!.component.hostname, 'worker-{{.Task.Slot}}');
  assert.equal(worker!.component.versionFile, 'apps/worker/package.json');
  assert.equal(cdn!.component.fixedTag, '1.27-alpine');
  assert.deepEqual(cdn!.files, [{ path: '/etc/nginx/templates/default.conf.template', source: 'deploy/cdn.conf.template' }]);
});

test('databases of a generic compose file are left to the panel', () => {
  const [web, worker] = read(`
services:
  web:
    build: .
    depends_on: [db, cache]
    environment: { DB: "postgres://u:p@db:5432/app", LEVEL: info }
    volumes: [".:/app"]
  worker:
    build: .
    environment: ["REDIS_URL=\${REDIS_URL}"]
  db: { image: "postgres:16-alpine", volumes: ["data:/var/lib/postgresql/data"] }
  cache: { image: redis:7 }
`);
  assert.deepEqual(web!.component.requires!.map((r) => [r.service, r.variable]), [['db', 'DB'], ['cache', 'REDIS_URL']]);
  assert.deepEqual(worker!.component.requires!.map((r) => [r.service, r.variable]), [['cache', 'REDIS_URL']]);
  assert.deepEqual(web!.component.defaults, { LEVEL: 'info' });
  assert.equal(web!.component.volumePath, undefined);
});

test('rejects what would reach the server or cannot be deployed', () => {
  assert.deepEqual(read('services: { a: { image: x, volumes: ["/etc:/host"] } }')[0]!.ignored, ['a: /etc']);
  assert.throws(() => read('services: { a: { } }'), /"build" or "image"/);
  assert.throws(() => read('services: { a: { build: ../../.. } }'), /Invalid relative path/);
  assert.throws(() => read('services: {}'), /no services/);
});
