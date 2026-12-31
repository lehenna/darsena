# Development

Node 26 and pnpm 12.

```sh
pnpm install
pnpm dev      # http://localhost:5173 with a simulated GitHub and Docker
pnpm check    # types, UI boundary, tests and build
sh deploy/test-install.sh
```

With `pnpm dev`, the setup wizard asks for the start token printed in the terminal; any client secret works, the
organization is `acme` and the client id `Iv1.local`.

`deploy/test-docker.sh` runs the installer against a real Docker and Swarm. It changes the machine, so it only runs in CI.

## Releasing

Change `VERSION` (and the `version` of each `package.json`), commit as `chore(release): new version X.Y.Z` and push to
`main`. The *Release* workflow tests, publishes `ghcr.io/lehenna/darsena` for amd64 and arm64 and creates the tag and the
GitHub release. After the first one, make the package public in its settings so the installer can download it.
