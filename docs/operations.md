# Operations

## Databases and services

Create them with **Add**. In an app, **Connections → Connect** creates its own user and database, joins it to that
service's network and gives it the connection variable on the next deploy. "Main account" is for data that already
existed. Deploy the service first. Disconnecting never deletes data.

## Blobgate

Blobgate 0.3.0 or later can be administered from the panel. In Blobgate create a management token (*My account → Create
token → Manage*) and save it in the Blobgate service, under **Connections**. From then on, connecting an app asks for a
bucket, creates the app's own space and token, and passes `BLOBGATE_APP` and `BLOBGATE_TOKEN` on the next deploy.
Disconnecting removes that access; the files stay.

Blobgate keeps its data in SQLite unless you connect it to a PostgreSQL service, with the variable
`BLOBGATE_DATABASE_URL`. Existing data does not move by itself: follow Blobgate's
[database guide](https://github.com/lehenna/blobgate/blob/main/docs/database.md) first.

## What a deployment restarts

Only the components whose image or configuration changed. A backup job with *Also before each deployment* runs first, and
a deployment does not go on without it. A rollback runs neither backups nor pre-deploy commands.

To move existing data in, create the database, deploy it and use **Tasks and backups → Load a backup file**: a
`pg_dump` (plain or custom format), `mysqldump` or `mongodump` archive, up to 128 MB. It goes into the service's own
database, so connect the app with **Main account** to see it.

## Builds

Each build is limited to 4 GB and half of the processors; change it with `BUILD_MEMORY` and `BUILD_CPUS` in the panel's
service. Layers are cached in the registry under the `buildcache` tag.

## Resources

**Resources** lists volumes, networks and images of the server where the panel runs, with who uses each one. Only what
nobody uses or reserves can be deleted. Deleting a volume needs the super administrator, and typing its name.

## Backups

Database backups go to S3 through [Blobgate](https://github.com/lehenna/blobgate). PostgreSQL, MySQL, MariaDB and MongoDB
copies include every app's database. Try a restore in a test environment: an untested backup is not a backup.

The panel can back itself up under *Settings*. To restore it:

```sh
PANEL_BACKUP_PASSPHRASE=... node apps/server/src/cli.ts restore-backup <file.enc> <empty-folder>
```

## Several servers

One panel manages the cluster; other servers only join the Swarm (*Servers → Add server*).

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
