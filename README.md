<h1><img src="apps/web/public/logo.svg" alt="" width="36"> Dársena</h1>

A self-hosted panel to deploy your apps on Docker Swarm from GitHub releases, over Tailscale.

**[Website](https://darsena.lehenna.com/)** · **[Try the demo](https://darsena.lehenna.com/demo/)** (simulated, runs in your browser)

- A map per environment: what runs, its state and who uses what.
- Apps from a repository; PostgreSQL, MySQL, MariaDB, MongoDB, Redis and Blobgate ready to use.
- Each connected app gets its own database user, its own network and its connection variable.
- Variables and secrets per environment, custom domains, scheduled jobs and backups, colored live logs.
- GitHub sign-in with an allowlist and roles, audit log, several servers.
- Volumes, networks and images with who uses them, and an [API](docs/api.md) with scoped tokens.

The interface is in English and Spanish. It follows the browser's language, and a switch in the header changes it.

## Install

On a Linux server with [Docker](https://docs.docker.com/engine/install/) and [Tailscale](https://tailscale.com/kb/1017/install):

```sh
sh -c "$(curl -fsSL https://raw.githubusercontent.com/lehenna/darsena/main/install.sh)"
```

The installer asks a few questions and can be run again to update, change the settings or uninstall.
See [docs/installation.md](docs/installation.md).

## Documentation

- [Installation](docs/installation.md)
- [Operations](docs/operations.md): databases, backups, several servers and known limits
- [Compose file](docs/compose.md): describe an app's services from its repository
- [Glossary](docs/glossary.md): the harbor names used in the panel and what each one is
- [API](docs/api.md): tokens, scopes and common requests
- [Development](docs/development.md)

## License

[MIT](LICENSE)
