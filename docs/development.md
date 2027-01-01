# Development

Node 26 and pnpm 12.

```sh
pnpm install
pnpm dev      # http://localhost:5173 with a simulated GitHub and Docker
pnpm check    # types, UI boundary, tests and build
sh deploy/test-install.sh
```

With `pnpm dev`, the setup wizard asks for the setup token printed in the terminal; any client secret works, the
organization is `acme` and the client id `Iv1.local`.

`deploy/test-docker.sh` runs the installer against a real Docker and Swarm. It changes the machine, so it only runs in CI.

## Languages

The code writes every text once, in English, through `t()` or `msg()`; errors of the server carry the English template
and its values. Spanish lives in `apps/web/src/locales/es.ts`, and `apps/web/test/i18n.test.ts` fails when a text has no
translation or a translation is no longer used.

## Website and demo

The demo is not a copy of the panel: `apps/demo` runs the same server in the browser, with SQLite compiled to
WebAssembly and `adapter-memory` instead of Docker. A new feature shows up in it by itself; add example data in
`apps/demo/src/seed.ts` when it needs some.

```sh
pnpm --filter @deploy/demo dev        # http://localhost:5174
pnpm --dir site install && pnpm --dir site build
```

The website is published by the *Website* workflow on every push to `main`. Its screenshots are in `site/src/assets`
and are taken from the demo.

## Releasing

Change `VERSION` (and the `version` of each `package.json`), commit as `chore(release): new version X.Y.Z` and push to
`main`. The *Release* workflow tests, publishes `ghcr.io/lehenna/darsena` for amd64 and arm64 and creates the tag and the
GitHub release. After the first one, make the package public in its settings so the installer can download it.
