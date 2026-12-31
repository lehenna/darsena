import { confirmAction, requireComponent, requireEnvironment, requireRole } from './access.ts';
import { registryAuth } from './deploy.ts';
import {
  DomainError, milliseconds, type BackupPreset, type Environment, type Job, type JobRun, type JobTask, type Schedule, type User,
} from './domain.ts';
import type { Deps } from './ports.ts';

/** El comando escribe la copia en $BACKUP_FILE; $HOST es el nombre del servicio en la red. */
const PRESETS: Record<Exclude<BackupPreset, 'custom'>, { command: string; restore?: string; extension: string }> = {
  // Cada app tiene su base: la copia lleva las cuentas y todas las bases, no solo la principal.
  postgres: {
    command: [
      'set -e; export PGPASSWORD="$POSTGRES_PASSWORD"; U="${POSTGRES_USER:-postgres}"; d=$(mktemp -d)',
      'pg_dumpall -h "$HOST" -U "$U" --globals-only -f "$d/globals.sql"',
      'list=$(psql -h "$HOST" -U "$U" -d postgres -tAc "select datname from pg_database where not datistemplate")',
      'echo "$list" | while IFS= read -r db; do pg_dump -h "$HOST" -U "$U" -Fc -f "$d/$db.dump" "$db"; done',
      'tar cf "$BACKUP_FILE" -C "$d" .',
    ].join('\n'),
    restore: [
      'set -e; export PGPASSWORD="$POSTGRES_PASSWORD"; U="${POSTGRES_USER:-postgres}"; d=$(mktemp -d); tar xf "$BACKUP_FILE" -C "$d"',
      'q() { psql -v ON_ERROR_STOP=1 -h "$HOST" -U "$U" -d postgres -tAc "$1"; }',
      // Solo se recrean las cuentas que faltan: las que existen conservan su contraseña actual.
      'for r in $(sed -n "s/^CREATE ROLE \\(.*\\);$/\\1/p" "$d/globals.sql"); do',
      '  q "select 1 from pg_roles where rolname=\'$r\'" | grep -q 1 || grep -E "^(CREATE|ALTER) ROLE $r[ ;]" "$d/globals.sql" | psql -v ON_ERROR_STOP=1 -h "$HOST" -U "$U" -d postgres',
      'done',
      'for f in "$d"/*.dump; do',
      '  db=$(basename "$f" .dump)',
      '  if q "select 1 from pg_database where datname=\'$db\'" | grep -q 1; then',
      '    pg_restore -h "$HOST" -U "$U" -d "$db" --clean --if-exists --exit-on-error --single-transaction "$f"',
      '  else',
      '    pg_restore -h "$HOST" -U "$U" -d postgres --create --exit-on-error "$f"',
      '  fi',
      'done',
    ].join('\n'),
    extension: 'tar',
  },
  mysql: { command: 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -h "$HOST" -u root --single-transaction --all-databases > "$BACKUP_FILE"', restore: 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -h "$HOST" -u root < "$BACKUP_FILE"', extension: 'sql' },
  mariadb: { command: 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb-dump -h "$HOST" -u root --single-transaction --all-databases > "$BACKUP_FILE"', restore: 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" mariadb -h "$HOST" -u root < "$BACKUP_FILE"', extension: 'sql' },
  mongodb: {
    command: 'mongodump --host "$HOST" -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --gzip --archive="$BACKUP_FILE"',
    restore: 'mongorestore --host "$HOST" -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --gzip --drop --nsExclude="admin.*" --archive="$BACKUP_FILE"',
    extension: 'archive.gz',
  },
  redis: { command: 'redis-cli -h "$HOST" ${REDIS_PASSWORD:+-a "$REDIS_PASSWORD"} --rdb "$BACKUP_FILE"', extension: 'rdb' },
};

export function nextRun(schedule: Schedule, from: Date): string {
  if (schedule.kind === 'every') return new Date(from.getTime() + milliseconds(schedule)).toISOString();
  const [hours, minutes] = schedule.time.split(':').map(Number);
  const next = new Date(from);
  next.setUTCHours(hours!, minutes!, 0, 0);
  if (next <= from) next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

const untilEnd = (date: string) => new Date(`${date}T23:59:59.999Z`);

export type JobInput = Pick<Job, 'name' | 'schedule' | 'enabled'> & {
  task: Exclude<JobTask, { type: 'backup' }> | (Omit<Extract<JobTask, { type: 'backup' }>, 's3'> & { s3: { url: string; app: string; token?: string; prefix: string } });
};

/** El token nunca vuelve a salir del servidor. */
function publicJob(deps: Deps, job: Job) {
  const task = job.task.type === 'backup' ? { ...job.task, s3: { url: job.task.s3.url, app: job.task.s3.app, prefix: job.task.s3.prefix } } : job.task;
  return { ...job, task, runs: deps.store.jobRuns(job.id, 10).map(({ jobId, ...run }) => run) };
}

export function listJobs(deps: Deps, actor: User, componentId: string, environment: Environment) {
  requireComponent(deps, actor, componentId, 'deployer');
  return deps.store.jobs({ componentId, environment }).map((job) => publicJob(deps, job));
}

export function saveJob(deps: Deps, actor: User, componentId: string, environment: Environment, input: JobInput, id?: string) {
  requireRole(actor, 'admin');
  const { store, tokens, now } = deps;
  return store.transaction(() => {
    requireComponent(deps, actor, componentId);
    requireEnvironment(deps, environment);
    const current = id ? store.job(id) : undefined;
    if (id && (!current || current.componentId !== componentId || current.environment !== environment)) {
      throw new DomainError('not_found', 'La tarea no existe.');
    }
    let task = input.task as JobTask;
    if (input.task.type === 'backup') {
      const previous = current?.task.type === 'backup' ? current.task.s3 : undefined;
      // El token guardado solo se reutiliza si el destino no cambia.
      const token = input.task.s3.token || (previous?.url === input.task.s3.url && previous.app === input.task.s3.app ? previous.token : undefined);
      if (!token) throw new DomainError('value_required', 'Escribe el token de Blobgate.');
      if (input.task.preset === 'custom' && !input.task.command) throw new DomainError('value_required', 'Escribe el comando del backup.');
      if (input.task.retention.kind === 'until' && untilEnd(input.task.retention.date) <= now()) {
        throw new DomainError('invalid_config', 'La fecha de vencimiento ya pasó.');
      }
      task = { ...input.task, s3: { ...input.task.s3, token } };
    }
    const job: Job = { id: id ?? tokens.id(), componentId, environment, name: input.name, schedule: input.schedule, task, enabled: input.enabled, nextRunAt: nextRun(input.schedule, now()) };
    store.saveJob(job);
    store.audit(now().toISOString(), actor.id, 'job.saved', `${job.name}:${environment}`);
    return publicJob(deps, job);
  });
}

function requireJob(deps: Deps, actor: User, id: string) {
  const job = deps.store.job(id);
  if (!job) throw new DomainError('not_found', 'La tarea no existe.');
  const { app } = requireComponent(deps, actor, job.componentId, 'deployer');
  return { job, app };
}

/** Las copias ya subidas se quedan en el almacenamiento. */
export function deleteJob(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'admin');
  const { job } = requireJob(deps, actor, id);
  deps.store.deleteJob(id);
  deps.store.audit(deps.now().toISOString(), actor.id, 'job.deleted', job.name);
}

export function runNow(deps: Deps, actor: User, id: string, confirm?: string) {
  const { job, app } = requireJob(deps, actor, id);
  requireRole(actor, requireEnvironment(deps, job.environment).deployRole);
  confirmAction(deps, app.id, job.environment, confirm);
  if (deps.store.jobRuns(id, 1)[0]?.status === 'running') throw new DomainError('conflict', 'La tarea ya se está ejecutando.');
  deps.store.audit(deps.now().toISOString(), actor.id, 'job.run', job.name);
  return { done: execute(deps, job) };
}

export const objectUrl = (s3: { url: string; app: string }, path: string) =>
  `${s3.url.replace(/\/+$/, '')}/v1/apps/${encodeURIComponent(s3.app)}/objects/${path.split('/').map(encodeURIComponent).join('/')}`;

/** Imagen, variables y red del servicio desplegado, para correr algo a su lado. */
function sidecar(deps: Deps, job: Job) {
  const appId = deps.store.component(job.componentId)!.appId;
  const service = deps.store.deployments(appId, job.environment, 20)
    .filter((d) => d.status === 'succeeded').flatMap((d) => d.services).find((s) => s.componentId === job.componentId);
  return service && {
    service,
    base: { image: service.image, env: { ...service.env, HOST: service.network.alias }, network: service.network.name, auth: registryAuth(deps) },
  };
}

const NOT_DEPLOYED = 'El componente no tiene un despliegue correcto en este entorno.';

/** Sustituye los datos actuales por los de una copia. Siempre pide confirmación escrita. */
export function restoreRun(deps: Deps, actor: User, jobId: string, runId: string, confirm?: string) {
  requireRole(actor, 'admin');
  const { job, app } = requireJob(deps, actor, jobId);
  const phrase = `${deps.store.project(app.projectId)!.slug}/${app.slug}`;
  if (confirm !== phrase) throw new DomainError('confirmation_required', `Escribe ${phrase} para confirmar.`);
  const source = deps.store.jobRuns(jobId, 100).find((r) => r.id === runId);
  if (job.task.type !== 'backup' || !source?.objectPath || source.deletedAt) throw new DomainError('not_found', 'Esa copia ya no existe.');
  const { preset, s3, restoreCommand } = job.task;
  const command = preset === 'custom' ? restoreCommand : PRESETS[preset].restore;
  if (!command) {
    throw new DomainError('invalid_config', preset === 'redis' ? 'Redis no se puede restaurar desde el panel.' : 'Define el comando de restauración en la tarea.');
  }
  if (running.has(jobId)) throw new DomainError('conflict', 'La tarea se está ejecutando.');
  deps.store.audit(deps.now().toISOString(), actor.id, 'backup.restore', `${job.name}:${source.objectPath}`);
  const path = source.objectPath;
  return {
    done: execute(deps, job, async () => {
      const target = sidecar(deps, job);
      if (!target) return { ok: false, log: NOT_DEPLOYED };
      const result = await deps.runner.restore({ ...target.base, command, download: { url: objectUrl(s3, path), token: s3.token } });
      return { ok: result.ok, log: `Restauración de ${path}\n${result.log}` };
    }),
  };
}

type Outcome = Partial<JobRun> & { ok: boolean; log: string };

async function perform(deps: Deps, job: Job, run: JobRun): Promise<Outcome> {
  const { runner, now } = deps;
  if (job.task.type === 'http') return runner.http(job.task);

  const target = sidecar(deps, job);
  if (!target) return { ok: false, log: NOT_DEPLOYED };
  const { service, base } = target;
  if (job.task.type === 'command') return runner.command({ ...base, command: job.task.command });

  const { preset, s3, retention } = job.task;
  const { command, extension } = preset === 'custom' ? { command: job.task.command!, extension: 'bak' } : PRESETS[preset];
  const stamp = run.startedAt.replace(/[-:]/g, '').slice(0, 15);
  const path = [s3.prefix.replace(/^\/+|\/+$/g, ''), service.name, `${stamp}-${run.id.slice(0, 6)}.${extension}`].filter(Boolean).join('/');
  const result = await runner.backup({ ...base, command, upload: { url: objectUrl(s3, path), token: s3.token } });
  if (!result.ok) return result;
  return { ...result, objectPath: path, expiresAt: expiryOf(retention, now()) };
}

type Retention = Extract<JobTask, { type: 'backup' }>['retention'];

function expiryOf(retention: Retention, now: Date) {
  if (retention.kind === 'for') return new Date(now.getTime() + milliseconds(retention)).toISOString();
  return retention.kind === 'until' ? untilEnd(retention.date).toISOString() : undefined;
}

const running = new Set<string>();
/** De una en una: un volcado puede pesar en CPU y disco. */
let queue: Promise<unknown> = Promise.resolve();

function execute(deps: Deps, job: Job, work: (run: JobRun) => Promise<Outcome> = (run) => perform(deps, job, run)): Promise<unknown> {
  if (running.has(job.id)) return Promise.resolve();
  running.add(job.id);
  const run: JobRun = { id: deps.tokens.id(), jobId: job.id, status: 'running', startedAt: deps.now().toISOString(), log: '' };
  deps.store.saveJobRun(run);
  return (queue = queue.then(async () => {
    try {
      const { ok, log, ...result } = await work(run);
      const secret = job.task.type === 'backup' ? job.task.s3.token : undefined;
      deps.store.saveJobRun({ ...run, ...result, status: ok ? 'succeeded' : 'failed', log: (secret ? log.replaceAll(secret, '***') : log).slice(-8000), finishedAt: deps.now().toISOString() });
    } catch (error) {
      deps.store.saveJobRun({ ...run, status: 'failed', log: error instanceof Error ? error.message : 'Error', finishedAt: deps.now().toISOString() });
    } finally {
      running.delete(job.id);
    }
  }).catch((error) => console.error(error)));
}

/** Borra del almacenamiento las copias vencidas. */
async function expire(deps: Deps) {
  const { store, runner, now } = deps;
  for (const run of store.expiredRuns(now().toISOString())) {
    const job = store.job(run.jobId);
    if (job?.task.type !== 'backup' || !run.objectPath) continue;
    // Con retención por duración se conserva siempre la última copia buena.
    if (job.task.retention.kind === 'for' && store.jobRuns(job.id, 100).find((r) => r.status === 'succeeded' && r.objectPath && !r.deletedAt)?.id === run.id) continue;
    const result = await runner.removeObject(objectUrl(job.task.s3, run.objectPath), job.task.s3.token);
    if (result.ok) store.saveJobRun({ ...run, deletedAt: now().toISOString() });
    else console.error(`No se pudo borrar ${run.objectPath}: ${result.log}`);
  }
}

/** Lanza lo que toca y limpia lo vencido. Lo llama el servidor cada medio minuto. */
export async function tick(deps: Deps) {
  const { store, now } = deps;
  const at = now();
  const started: Promise<unknown>[] = [];
  for (const job of store.jobs()) {
    if (!job.enabled || Date.parse(job.nextRunAt) > at.getTime()) continue;
    const expired = job.task.type === 'backup' && job.task.retention.kind === 'until' && untilEnd(job.task.retention.date) <= at;
    store.saveJob({ ...job, enabled: !expired, nextRunAt: nextRun(job.schedule, at) });
    if (!expired) started.push(execute(deps, job));
  }
  await Promise.all(started);
  await expire(deps);
}
