import { requireApp, requireEnvironment, requireRole } from './access.ts';
import { patchEnv, createApp, type NewComponent } from './catalog.ts';
import { DomainError, type App, type BackupPreset, type Environment, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export type ServiceKind = 'postgres' | 'mysql' | 'mariadb' | 'mongodb' | 'redis' | 'blobgate';

interface Variable { key: string; value: string; secret: boolean }
interface Values { user: string; database: string; password: string; masterKey: string; publicUrl: string }

export interface Login { user: string; password: string; database: string }

interface Template {
  label: string;
  /** The first one is recommended. */
  versions: string[];
  component: (version: string) => Partial<NewComponent> & Pick<NewComponent, 'name' | 'image' | 'internalPort' | 'volumePath'>;
  variables: (values: Values) => Variable[];
  /** Variable the connected apps receive, and its value. */
  connection: { variable: string; url: (host: string, login: Login) => string };
  /** The main account, as it appears in the service's variables. */
  admin: (env: Record<string, string>) => Login;
  /** Creates or updates $NEW_USER with $NEW_PASSWORD and its $NEW_DB database. Without it all apps share the account. */
  provision?: string;
  backup?: BackupPreset;
  /** Loads $BACKUP_FILE, a dump made outside the panel, into the service's database. */
  import?: string;
}

/** Writes the dump to stdout whether or not it comes compressed. */
const PLAIN = 'if gzip -t "$BACKUP_FILE" 2>/dev/null; then gzip -dc "$BACKUP_FILE"; else cat "$BACKUP_FILE"; fi';

const plain = (key: string, value: string): Variable => ({ key, value, secret: false });
const secret = (key: string, value: string): Variable => ({ key, value, secret: true });
const login = (user: string, password: string) => `${encodeURIComponent(user)}:${encodeURIComponent(password)}`;
const health = (command: string) => ({ command, intervalSeconds: 10, startSeconds: 60 });

const sql = (prefix: 'MYSQL' | 'MARIADB', image: string, versions: string[], label: string, ping: string): Template => ({
  label,
  versions,
  component: () => ({ name: 'db', image, internalPort: 3306, volumePath: '/var/lib/mysql', healthcheck: health(`${ping} ping -h 127.0.0.1`), stopGraceSeconds: 60 }),
  variables: (v) => [secret(`${prefix}_ROOT_PASSWORD`, v.password), plain(`${prefix}_DATABASE`, v.database), plain(`${prefix}_USER`, v.user), secret(`${prefix}_PASSWORD`, v.password)],
  connection: { variable: 'DATABASE_URL', url: (host, a) => `mysql://${login(a.user, a.password)}@${host}:3306/${a.database}` },
  admin: (env) => ({ user: env[`${prefix}_USER`]!, password: env[`${prefix}_PASSWORD`]!, database: env[`${prefix}_DATABASE`]! }),
  provision: `MYSQL_PWD="$${prefix}_ROOT_PASSWORD" ${prefix === 'MYSQL' ? 'mysql' : 'mariadb'} -h "$HOST" -u root -e "CREATE DATABASE IF NOT EXISTS $NEW_DB; CREATE USER IF NOT EXISTS '$NEW_USER'@'%' IDENTIFIED BY '$NEW_PASSWORD'; ALTER USER '$NEW_USER'@'%' IDENTIFIED BY '$NEW_PASSWORD'; GRANT ALL ON $NEW_DB.* TO '$NEW_USER'@'%'"`,
  backup: prefix === 'MYSQL' ? 'mysql' : 'mariadb',
  import: `set -e; ${PLAIN} | MYSQL_PWD="$${prefix}_ROOT_PASSWORD" ${prefix === 'MYSQL' ? 'mysql' : 'mariadb'} -h "$HOST" -u root "$${prefix}_DATABASE"`,
});

export const SERVICES: Record<ServiceKind, Template> = {
  postgres: {
    label: 'PostgreSQL',
    versions: ['17-alpine', '18-alpine', '16-alpine'],
    // From 18 on the image keeps each version in a subfolder.
    component: (version) => ({
      name: 'db', image: 'postgres', internalPort: 5432, stopGraceSeconds: 60,
      volumePath: Number.parseInt(version) >= 18 ? '/var/lib/postgresql' : '/var/lib/postgresql/data',
      healthcheck: health('pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'),
    }),
    variables: (v) => [plain('POSTGRES_USER', v.user), plain('POSTGRES_DB', v.database), secret('POSTGRES_PASSWORD', v.password)],
    connection: { variable: 'DATABASE_URL', url: (host, a) => `postgres://${login(a.user, a.password)}@${host}:5432/${a.database}` },
    admin: (env) => ({ user: env.POSTGRES_USER!, password: env.POSTGRES_PASSWORD!, database: env.POSTGRES_DB! }),
    provision: [
      'set -e; export PGPASSWORD="$POSTGRES_PASSWORD"',
      'q() { psql -v ON_ERROR_STOP=1 -h "$HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$1"; }',
      `q "select 1 from pg_roles where rolname='$NEW_USER'" | grep -q 1 || q "create role $NEW_USER login"`,
      `q "alter role $NEW_USER password '$NEW_PASSWORD'"`,
      `q "select 1 from pg_database where datname='$NEW_DB'" | grep -q 1 || q "create database $NEW_DB owner $NEW_USER"`,
      // Without this any account could get into the others' databases.
      'q "revoke connect on database $NEW_DB from public"; q "revoke connect on database \\"$POSTGRES_DB\\" from public"',
    ].join('\n'),
    backup: 'postgres',
    // One transaction each: on an error, e.g. a database that already has tables, nothing changes.
    import: [
      'set -e; export PGPASSWORD="$POSTGRES_PASSWORD"; O="-h $HOST -U $POSTGRES_USER -d $POSTGRES_DB"',
      'if [ "$(head -c 5 "$BACKUP_FILE")" = PGDMP ]; then pg_restore $O --no-owner --no-privileges --exit-on-error --single-transaction "$BACKUP_FILE"; exit; fi',
      `${PLAIN} | psql $O -v ON_ERROR_STOP=1 --single-transaction -q`,
    ].join('\n'),
  },
  mysql: sql('MYSQL', 'mysql', ['8.4', '9'], 'MySQL', 'mysqladmin'),
  mariadb: sql('MARIADB', 'mariadb', ['11.8', '11.4'], 'MariaDB', 'mariadb-admin'),
  mongodb: {
    label: 'MongoDB',
    versions: ['8', '7'],
    component: () => ({ name: 'db', image: 'mongo', internalPort: 27017, volumePath: '/data/db', healthcheck: health('mongosh --quiet --eval "db.adminCommand(\'ping\').ok"'), stopGraceSeconds: 60 }),
    variables: (v) => [plain('MONGO_INITDB_ROOT_USERNAME', v.user), secret('MONGO_INITDB_ROOT_PASSWORD', v.password)],
    connection: { variable: 'MONGODB_URL', url: (host, a) => `mongodb://${login(a.user, a.password)}@${host}:27017/${a.database}?authSource=${a.database || 'admin'}` },
    admin: (env) => ({ user: env.MONGO_INITDB_ROOT_USERNAME!, password: env.MONGO_INITDB_ROOT_PASSWORD!, database: '' }),
    provision: `mongosh --host "$HOST" -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --quiet --eval 'const d = db.getSiblingDB(process.env.NEW_DB); const u = process.env.NEW_USER, p = process.env.NEW_PASSWORD; if (d.getUser(u)) d.updateUser(u, { pwd: p }); else d.createUser({ user: u, pwd: p, roles: ["readWrite", "dbAdmin"] });'`,
    backup: 'mongodb',
    import: 'mongorestore --host "$HOST" -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --gzip --archive="$BACKUP_FILE"',
  },
  redis: {
    label: 'Redis',
    versions: ['7-alpine', '8-alpine'],
    component: () => ({
      name: 'cache', image: 'redis', internalPort: 6379, volumePath: '/data',
      // Each app's account is saved in the volume to survive a restart.
      command: `sh -c 'f=/data/users.acl; touch $f; sed -i "/^user default /d" $f; echo "user default on >$REDIS_PASSWORD ~* &* +@all" >> $f; chown redis $f; exec docker-entrypoint.sh redis-server --appendonly yes --maxmemory-policy noeviction --aclfile $f'`,
      healthcheck: health('redis-cli --no-auth-warning -a "$REDIS_PASSWORD" ping | grep -q PONG'),
    }),
    variables: (v) => [secret('REDIS_PASSWORD', v.password)],
    connection: { variable: 'REDIS_URL', url: (host, a) => `redis://${login(a.user, a.password)}@${host}:6379` },
    admin: (env) => ({ user: 'default', password: env.REDIS_PASSWORD!, database: '' }),
    provision: [
      'set -e; r() { [ "$(redis-cli --no-auth-warning -h "$HOST" -a "$REDIS_PASSWORD" "$@")" = OK ]; }',
      'r ACL SETUSER "$NEW_USER" on resetpass ">$NEW_PASSWORD" "~*" "&*" +@all -@dangerous +info',
      'r ACL SAVE',
    ].join('\n'),
    backup: 'redis',
  },
  // Its files live in the S3 bucket; here only its SQLite database, which allows a single replica.
  blobgate: {
    label: 'Blobgate',
    // Administering it from the panel needs 0.3.0.
    versions: ['0.3.0', '0.2.0'],
    component: () => ({ name: 'app', image: 'ghcr.io/lehenna/blobgate', internalPort: 2562, volumePath: '/data', sharedNetwork: true, stopGraceSeconds: 30 }),
    variables: (v) => [
      secret('BLOBGATE_MASTER_KEY', v.masterKey), secret('BLOBGATE_ADMIN_PASSWORD', v.password),
      ...(v.publicUrl ? [plain('BLOBGATE_PUBLIC_URL', v.publicUrl)] : []),
    ],
    connection: { variable: 'BLOBGATE_API', url: (host) => `http://${host}:2563` },
    admin: () => ({ user: '', password: '', database: '' }),
  },
};

const PREFIX = 'service:';
export const serviceKind = (app: App) => (app.repo.startsWith(PREFIX) ? (app.repo.slice(PREFIX.length) as ServiceKind) : undefined);

export interface NewService {
  kind: ServiceKind;
  slug: string;
  version: string;
  environment: Environment;
  node?: string;
  /** Volume with existing data; the credentials it already has must be given. */
  volumeName?: string;
  user?: string;
  database?: string;
  password?: string;
  masterKey?: string;
  publicUrl?: string;
}

/** Creates the preconfigured app, or adds another environment's data to the existing one. */
export function createService(deps: Deps, actor: User, projectId: string, input: NewService): App {
  requireRole(actor, 'admin');
  requireEnvironment(deps, input.environment);
  const template = SERVICES[input.kind];
  if (!template.versions.includes(input.version)) throw new DomainError('invalid_config', 'That version is not in the catalog.');
  if (input.volumeName && !input.password) throw new DomainError('value_required', 'To reuse data, enter the password it already has.');
  if (input.kind === 'blobgate' && (input.masterKey?.length ?? 0) < 32) throw new DomainError('value_required', "Blobgate's master key has at least 32 characters.");
  if (input.kind === 'blobgate' && (input.password?.length ?? 32) < 12) throw new DomainError('invalid_config', "Blobgate's password has at least 12 characters.");

  const component: NewComponent = {
    source: 'fixed', fixedTag: input.version, tagTemplate: '{tag}', dockerfile: 'Dockerfile', context: '.', updateOrder: 'stop-first',
    ...template.component(input.version),
  };
  const existing = deps.store.apps(projectId).find((a) => a.slug === input.slug);
  if (existing) {
    const current = deps.store.components(existing.id)[0];
    if (serviceKind(existing) !== input.kind || current?.fixedTag !== input.version) throw new DomainError('conflict', 'An app with that identifier already exists.');
    if (deps.store.envVars(current.id, input.environment).length) throw new DomainError('conflict', 'That service already exists in this environment.');
  }
  const app = existing ?? createApp(deps, actor, projectId, { slug: input.slug, repo: `${PREFIX}${input.kind}`, components: [component] });
  const { id } = deps.store.components(app.id)[0]!;

  const variables = template.variables({
    user: input.user || (input.kind === 'mongodb' ? 'admin' : 'app'),
    database: input.database || input.slug.replaceAll('-', '_'),
    password: input.password || deps.tokens.random(),
    masterKey: input.masterKey ?? '',
    publicUrl: input.publicUrl ?? '',
  });
  deps.store.saveConfig(id, input.environment, {
    ...deps.store.config(id, input.environment), node: input.node, volumeName: input.volumeName, replicas: 1, failover: false,
  });
  patchEnv(deps, actor, id, input.environment, { revision: deps.store.config(id, input.environment).revision, set: variables.map((v) => ({ ...v, build: false })), remove: [] });
  return app;
}

