# Rules for working on Dársena

Dársena is a self-hosted deployment panel for Docker Swarm. These rules apply to every change, by a person or an agent.
Read [docs/development.md](docs/development.md) to build and test.

## Code

### SOLID, always

- **Single responsibility:** one reason to change per file and package. One file per screen or screen section.
- **Open/closed:** add a feature by adding code, not by growing a list or a `switch`. A new database is an entry in `SERVICES`.
- **Liskov substitution:** anything behind a port is replaceable, including by a test double.
- **Interface segregation:** the consumer declares the smallest interface it needs.
- **Dependency inversion:** `packages/core` depends on nothing; adapters implement its ports; only `apps/server/src/compose.ts` wires them.

### Layout

| Folder | What goes there |
| --- | --- |
| `packages/core` | Domain, use cases and ports. No I/O. |
| `packages/adapter-*` | SQLite, Docker, GitHub, Compose files and cryptography. `adapter-memory` stands in for them in tests and the demo. |
| `packages/contracts` | What crosses the network: Zod schemas and their types. |
| `packages/ui` | The only place that imports the UI library (`scripts/check-ui-boundary.ts` checks it). |
| `apps/server` | HTTP API and scheduled work. |
| `apps/web` | The panel. |
| `apps/demo` | The panel and the real server running in the browser, with simulated infrastructure. |
| `site` | Website published on GitHub Pages, with its own dependencies. |
| `deploy`, `install.sh` | Swarm stacks and the installer. |

### Reuse, never duplicate

Search before writing. If it almost fits, generalize it. A second copy is a bug.

### Early returns and negated guards

Check what is wrong first, return, and leave the main path unindented. No `else` after `return`, no nested `if` when two
guards do, no chained ternaries. In React, return loading, error and empty states before the content.

### Simple and decoupled

The most direct solution, with clean names and short functions. Abstract at the boundaries (database, Docker, GitHub,
third-party libraries) behind small interfaces declared by their consumer; a change in one piece stays in that piece.
No abstraction without a current use.

### Language

Everything is written in English: identifiers, comments, documentation, the installer, logs, errors and interface
texts. Other languages exist only as i18n translations of the English text (Sillar's `translate` and `addMessages`),
never written into the code or screens. Comments explain why, not what.

## Theme

- **Concept:** a harbor where your apps dock. **Motif:** a wave under titles. **Palette:** harbor navy, violet and turquoise.
- The logo (`apps/web/public/logo.svg`) and the illustration (`packages/ui/src/harbor.svg`) are single files shared by the panel, the website and the README.
- The theme never changes the wording of errors, confirmations or security messages.

## UI and UX

Follow the [Sillar UI rules](https://github.com/lehenna/sillarui/blob/main/docs/ui-rules.md), and:

- Harbor names (Port, Docks, Fleet...) live in `glossary.ts` and `docs/glossary.md`, and always appear with the usual
  technical term. Do not rename words Docker users already know, such as app, volume, deploy or logs.
- Simple first. Advanced options go behind a collapsible, a tab or a dialog.
- Help for beginners next to the thing it explains, with a link to official documentation.
- State is shown with chips; color never carries meaning alone.
- Nobody's role is shown in the header: it is only visible where members are managed.

## Security

- Secrets are stored encrypted and never returned by the API.
- The panel listens only on a Tailscale address.
- Nothing destructive happens without an explicit confirmation.
- Volumes are never deleted automatically. A person can delete one only if nothing uses or reserves it, as super_admin, typing its name; a token never can.

## Commits

`type(scope): short description`, imperative, lowercase, in English: `feat`, `add`, `fix`, `refactor`, `delete`,
`docs`, `test`, `chore`.

- One logical change per commit.
- A new version is committed as `chore(release): new version <version>`.
- Never rewrite `main` or a published tag without the owner asking.
- **No `Co-Authored-By` lines and no session or tool links.**
- Author and committer are the person who owns the change, never a tool or an agent.

## Before committing

```sh
pnpm check                 # types, UI boundary, tests and build
sh deploy/test-install.sh  # installer, with a simulated Docker
```
