# Rules for working on Dársena

Dársena is a self-hosted deployment panel for Docker Swarm. These rules apply to every change, by a person or an agent.
Read [docs/development.md](docs/development.md) to build and test.

Read [docs/standards.md](docs/standards.md) (shared base: code, architecture, design, experience, git and how
Claude's agents work) and [docs/map.md](docs/map.md) (where things are). This file holds what is particular to this
project and **wins over the base**.

## Code

### Design

- One file per screen or screen section. A new database is an entry in `SERVICES`.
- `packages/core` depends on nothing; adapters implement its ports; only `apps/server/src/compose.ts` wires them.
- Abstract at the database, Docker, GitHub and third-party libraries.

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
- Sounds are on at medium volume by default; the sound menu in the header changes the volume or turns them off.
- Nobody's role is shown in the header: it is only visible where members are managed.

## Security

- Secrets are stored encrypted and never returned by the API.
- The panel listens only on a Tailscale address.
- Nothing destructive happens without an explicit confirmation.
- Volumes are never deleted automatically. A person can delete one only if nothing uses or reserves it, as super_admin, typing its name; a token never can.

## Differences from the base

- Spanish exists only as i18n translations of the English text (Sillar's `translate` and `addMessages`).
- A changed `VERSION` on `main` publishes a release.

## Before committing

```sh
node scripts/check-standards.mjs   # shared rules: commits, versions, language, styling, lint
pnpm check                 # types, UI boundary, tests and build
sh deploy/test-install.sh  # installer, with a simulated Docker
```
