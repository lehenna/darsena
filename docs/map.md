# Map

Where things are. Rules: [AGENTS.md](../AGENTS.md) and [standards.md](standards.md).

Self-hosted deployment panel for Docker Swarm. TypeScript run directly by Node, pnpm workspaces, Hono API, React and
Vite panel, SQLite, Zod contracts, Astro website.

## Tree

```text
apps/
  server/src/            app.ts (routes), compose.ts (only wiring), main.ts, cli.ts
  web/src/               panel: App.tsx, api.ts, features/ (screens), locales/es.ts
  demo/src/              panel and real server in the browser, simulated infrastructure
packages/
  core/src/              domain, use cases, ports.ts, services.ts (SERVICES). No I/O
  adapter-*/src/         acme, compose, crypto, db (migrations.ts), docker, github
  adapter-memory/src/    stand-in for tests and demo
  contracts/src/         Zod schemas that cross the network
  ui/src/                only place that imports Sillar UI
scripts/                 dev.ts, fake-*.ts, check-ui-boundary.ts
deploy/                  Swarm stacks and installer tests
install.sh               installer
site/                    website (own dependencies)
docs/                    development, installation, operations, compose, api, glossary
VERSION                  release version
```

## I want to… → touch

| Change | Touch |
|---|---|
| API route | `apps/server/src/app.ts`, `packages/contracts/src/`, use case in `packages/core/src/`, `docs/api.md` |
| Use case or port | `packages/core/src/`, `packages/core/src/ports.ts`, wire in `apps/server/src/compose.ts` |
| Adapter | `packages/adapter-<name>/`, double in `packages/adapter-memory/`, wire in `compose.ts` |
| Panel screen | `apps/web/src/features/`, `apps/web/src/App.tsx`, `apps/web/src/locales/es.ts` |
| New database or service | one entry in `SERVICES` (`packages/core/src/services.ts`) |
| Harbor name | `apps/web/src/features/glossary.ts`, `docs/glossary.md` (a test compares them) |
| Demo | `apps/demo/src/` |
| Installer | `install.sh`, `deploy/test-install.sh` |
| Website | `site/src/` |
| Release | `VERSION` |

## Commands

```sh
pnpm install
pnpm dev                     # local panel with fake GitHub and Docker
pnpm check                   # types, UI boundary, tests, builds (the gate)
sh deploy/test-install.sh    # installer with a simulated Docker
pnpm --dir site build
```

## Gotchas

- `scripts/check-ui-boundary.ts` fails if Sillar UI is imported outside `packages/ui`.
- A changed `VERSION` on `main` publishes the image, tag and release; a push to `main` also deploys the website.
- `deploy/test-docker.sh` uses a real Docker and changes the machine: CI only.

## Standards and releases

`scripts/check-standards.mjs` (configured in `scripts/standards.json`) enforces [standards.md](standards.md): run by
`.github/workflows/standards.yml` and the `.githooks/commit-msg` hook. Publishing: [releasing.md](releasing.md).
