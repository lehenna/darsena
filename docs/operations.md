# Operations

## Databases and services

Create them with **Añadir**. In an app, **Conexiones → Conectar** creates its own user and database, joins it to that
service's network and gives it the connection variable on the next deploy. "Cuenta principal" is for data that already
existed. Deploy the service first. Disconnecting never deletes data.

## Backups

Database backups go to S3 through [Blobgate](https://github.com/lehenna/blobgate). PostgreSQL, MySQL, MariaDB and MongoDB
copies include every app's database. Try a restore in a test environment: an untested backup is not a backup.

The panel can back itself up under *Ajustes*. To restore it:

```sh
PANEL_BACKUP_PASSPHRASE=... node apps/server/src/cli.ts restore-backup <file.enc> <empty-folder>
```

## Several servers

One panel manages the cluster; other servers only join the Swarm (*Servidores → Añadir servidor*).

- The panel and Traefik stay on the node labeled `darsena.panel=true`.
- What has a volume stays on its server.
- Allow between nodes, over Tailscale: 2377/tcp, 7946/tcp and udp, 4789/udp.
- `proxy_net` needs MTU 1230 over Tailscale: `--opt com.docker.network.driver.mtu=1230`.

## Moving a service with data

Back it up, stop the old one (`docker service scale <service>=0`), create the new one with the same volume name, and check
it before removing the old stack.

## Known limits

- One database instance: no replicas or incremental backups yet.
- The panel itself runs once; it has no automatic failover.
- Redis keys are shared between apps, even with one user each.
- Redis is backed up but not restored from the panel.
- Restoring MongoDB into an empty instance requires reconnecting each app.
- Blobgate's image has no shell, so panel backup jobs do not apply to it.
