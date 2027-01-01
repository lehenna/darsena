# Apps described by a compose file

Instead of filling in each component, a repository can describe them in a compose file and you pick **Add → From a
repository → In a compose file of the repository**. A plain `compose.yaml` or `docker-compose.yml` that builds something
is enough; `darsena.compose.yml`, if present, is preferred. Every deployment reads the file again at the release's
commit, so changing services needs no change in the panel.

The repository says how it is built and run. The panel keeps what depends on where it runs: domains, variables and
secrets, replicas you change, and databases.

## Databases

A service with an official `postgres`, `mysql`, `mariadb`, `mongo` or `redis` image, without `build`, is not run as part
of the app. Under **Connections** you connect it to the project's service with the same name, or create that service.
All the components share the app's user and database. The connection arrives in the variable that pointed at the service
in the file (`...@db:5432`); without one, in `DATABASE_URL`, `REDIS_URL` or `MONGODB_URL`. A deployment stops while one
is missing, unless you set that variable yourself (for a database outside the panel). A variable holding only a host
name, such as `DB_HOST: db`, is not rewritten: read the connection from a single URL.

```yaml
x-server: &server
  build: { context: ., target: server }

services:
  api:
    <<: *server
    command: node api.js
    expose: ["3000"]
    environment: { NODE_ENV: production }
    deploy: { replicas: 2 }
    x-darsena:
      release_command: node migrate.js
  bot:
    <<: *server
    command: node bot.js
    hostname: bot-{{.Task.Slot}}
    stop_grace_period: 3m
    x-darsena:
      version_file: apps/bot/package.json
```

## What is read

| Key | Meaning |
|---|---|
| `build` (`context`, `dockerfile`, `target`, `args`) | Built on the server, once per environment. |
| `image` | Without `build`, a fixed image. With `build`, the name to push; by default `ghcr.io/<repository>-<stage or service>`. |
| `command`, `healthcheck`, `hostname`, `stop_grace_period` | As in Compose. |
| `expose` or `ports` | The first container port is what a domain points to. Nothing is opened on the server. |
| `volumes` | One named volume. Folders, as used in development, are not mounted; the deployment steps say so. |
| `configs` with `file` | A file of the repository mounted in the container (up to 32 KB). |
| `environment` | Only fixed values. A variable of the panel with the same name wins. |
| `deploy.replicas`, `deploy.update_config.order` | Replicas are taken when the component is created; later you set them in the panel. |
| `profiles` | The service is ignored, so local development can share the file. |

`x-darsena` holds what Compose cannot say: `release_command` (runs once with the new image before the services change;
if it fails, nothing changes), `version_file` (the service gets a new image only when that file's `version` changes),
`port`, `shared_network` (other apps of the environment can reach it) and `ignore`.

A service removed from the file stays in the panel until you delete it there; the deployment steps warn about it.

## Build secrets

A variable marked both *secret* and *used when building* is not a build argument: it is mounted with the variable's name
as its id while a step asks for it, and stays out of the image. Use it for tokens of private package registries:

```dockerfile
RUN --mount=type=secret,id=NPM_TOKEN,env=NPM_TOKEN pnpm install --frozen-lockfile
```

If the compose file names the secret differently, declare it as Compose does; the panel reads the variable named in
`environment`:

```yaml
services:
  web:
    build: { context: ., secrets: [npm] }
secrets:
  npm: { environment: NPM_TOKEN }
```

## Variables

Under **Variables**, set what every component needs once in *Shared by every component*. Variables marked for the build
are passed to the Dockerfile as build arguments, so each environment gets its own image.
