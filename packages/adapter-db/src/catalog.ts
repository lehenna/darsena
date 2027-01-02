import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { msg, type App, type CatalogStore, type Component, type Deployment, type EnvironmentDef, type EnvVar, type Job, type JobRun, type Message, type Project , type Domain } from '@deploy/core';

export interface Box {
  seal(plain: string, context: string): Uint8Array;
  open(sealed: Uint8Array, context: string): string;
}
type Row = Record<string, SQLOutputValue>;
type Value = string | number | null | Uint8Array;

const optional = (value: SQLOutputValue) => (value === null ? undefined : String(value));
/** Messages are stored as JSON; the ones written before 1.2.0 are plain text. */
function toMessage(value: SQLOutputValue): Message | undefined {
  const text = optional(value);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as Message;
  } catch {
    return text;
  }
}
const toProject = (r: Row): Project => ({ id: String(r.id), slug: String(r.slug), name: String(r.name) });
const toApp = (r: Row): App => ({ id: String(r.id), projectId: String(r.project_id), slug: String(r.slug), repo: String(r.repo), composeFile: optional(r.compose_file), ciWorkflows: JSON.parse(String(r.ci_workflows)) as string[] });
const toComponent = (r: Row): Component => ({ ...JSON.parse(String(r.spec)), id: String(r.id), appId: String(r.app_id), name: String(r.name) });
const toEnvironment = (r: Row): EnvironmentDef => ({
  id: String(r.id), slug: String(r.slug), name: String(r.name), requiresConfirm: r.requires_confirm === 1,
  deployRole: r.deploy_role === 'admin' ? 'admin' : 'deployer', requireChecks: r.require_checks === 1,
});
const toRun = (r: Row): JobRun => ({
  id: String(r.id), jobId: String(r.job_id), status: String(r.status) as JobRun['status'], startedAt: String(r.started_at),
  finishedAt: optional(r.finished_at), log: String(r.log), objectPath: optional(r.object_path),
  bytes: r.bytes === null ? undefined : Number(r.bytes), expiresAt: optional(r.expires_at), deletedAt: optional(r.deleted_at),
});

export function catalogStore(db: DatabaseSync, box: Box): CatalogStore {
  const all = (sql: string, ...args: (string | number)[]) => db.prepare(sql).all(...args);
  const one = (sql: string, ...args: string[]) => db.prepare(sql).get(...args);
  const run = (sql: string, ...args: Value[]) => void db.prepare(sql).run(...args);
  /** Inserts or updates by primary key, without deleting the row (it triggers no cascades). */
  const upsert = (table: string, keys: string[], row: Record<string, Value>) => {
    const columns = Object.keys(row);
    const updates = columns.filter((c) => !keys.includes(c)).map((c) => `${c} = excluded.${c}`);
    run(
      `INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')}) ON CONFLICT (${keys}) DO ${updates.length ? `UPDATE SET ${updates}` : 'NOTHING'}`,
      ...Object.values(row),
    );
  };
  /** Variables of a component or shared by an app: same shape, each in its table. */
  const variables = (table: 'env_vars' | 'shared_vars', owner: 'component_id' | 'app_id') => {
    const context = (id: string, environment: string, key: string) => `${table}:value:${id}:${environment}:${key}`;
    return {
      list: (id: string, environment: string) =>
        all(`SELECT * FROM ${table} WHERE ${owner} = ? AND environment = ? ORDER BY key`, id, environment).map((row) => ({
          key: String(row.key),
          value: box.open(row.value_enc as Uint8Array, context(id, environment, String(row.key))),
          secret: row.is_secret === 1,
          build: row.is_build === 1,
          updatedAt: String(row.updated_at),
        })),
      put: (id: string, environment: string, v: EnvVar) => upsert(table, [owner, 'environment', 'key'], {
        [owner]: id, environment, key: v.key, value_enc: box.seal(v.value, context(id, environment, v.key)),
        is_secret: Number(v.secret), is_build: Number(v.build), updated_at: v.updatedAt,
      }),
      remove: (id: string, environment: string, key: string) => run(`DELETE FROM ${table} WHERE ${owner} = ? AND environment = ? AND key = ?`, id, environment, key),
    };
  };
  const own = variables('env_vars', 'component_id');
  const shared = variables('shared_vars', 'app_id');

  const toDeployment = (r: Row): Deployment => ({
    id: String(r.id), appId: String(r.app_id), environment: String(r.environment), releaseTag: String(r.release_tag),
    services: JSON.parse(box.open(r.spec_enc as Uint8Array, `deployments:spec:${r.id}`)),
    envRevisions: JSON.parse(String(r.env_revisions)),
    status: String(r.status) as Deployment['status'],
    message: toMessage(r.message), rollbackOf: optional(r.rollback_of),
    createdBy: String(r.created_by), createdAt: String(r.created_at), finishedAt: optional(r.finished_at),
  });
  const saveDeployment = (d: Deployment) => upsert('deployments', ['id'], {
    id: d.id, app_id: d.appId, environment: d.environment, release_tag: d.releaseTag,
    spec_enc: box.seal(JSON.stringify(d.services), `deployments:spec:${d.id}`), env_revisions: JSON.stringify(d.envRevisions),
    status: d.status, message: d.message ? JSON.stringify(d.message) : null, rollback_of: d.rollbackOf ?? null, created_by: d.createdBy,
    created_at: d.createdAt, finished_at: d.finishedAt ?? null,
  });
  const toJob = (r: Row): Job => ({
    id: String(r.id), componentId: String(r.component_id), environment: String(r.environment), name: String(r.name),
    schedule: JSON.parse(String(r.schedule)), task: JSON.parse(box.open(r.task_enc as Uint8Array, `jobs:task:${r.id}`)),
    enabled: r.enabled === 1, nextRunAt: String(r.next_run_at),
  });
  const componentRow = ({ id, appId, name, ...spec }: Component) => ({ id, app_id: appId, name, spec: JSON.stringify(spec) });

  return {
    environments: () => all('SELECT * FROM environments ORDER BY rowid').map(toEnvironment),
    saveEnvironment: (e) => upsert('environments', ['id'], { id: e.id, slug: e.slug, name: e.name, requires_confirm: Number(e.requiresConfirm), deploy_role: e.deployRole, require_checks: Number(e.requireChecks) }),
    deleteEnvironment: (id) => run('DELETE FROM environments WHERE id = ?', id),

    grants: (userId) => all('SELECT app_id FROM app_grants WHERE user_id = ?', userId).map((r) => String(r.app_id)),
    setGrants(userId, appIds) {
      run('DELETE FROM app_grants WHERE user_id = ?', userId);
      for (const appId of appIds) run('INSERT INTO app_grants VALUES (?, ?)', userId, appId);
    },

    links: () => all('SELECT * FROM links ORDER BY rowid').map((r) => ({
      id: String(r.id), componentId: String(r.component_id), environment: String(r.environment), serviceAppId: String(r.service_app_id), variable: String(r.variable),
      account: r.account_enc ? JSON.parse(box.open(r.account_enc as Uint8Array, `links:account:${r.id}`)) : undefined,
    })),
    saveLink: (l) => upsert('links', ['id'], {
      id: l.id, component_id: l.componentId, environment: l.environment, service_app_id: l.serviceAppId, variable: l.variable,
      account_enc: l.account ? box.seal(JSON.stringify(l.account), `links:account:${l.id}`) : null,
    }),
    deleteLink: (id) => run('DELETE FROM links WHERE id = ?', id),

    projects: () => all('SELECT * FROM projects ORDER BY name').map(toProject),
    project: (id) => {
      const row = one('SELECT * FROM projects WHERE id = ?', id);
      return row && toProject(row);
    },
    insertProject: (p) => run('INSERT INTO projects (id, slug, name) VALUES (?, ?, ?)', p.id, p.slug, p.name),
    deleteProject: (id) => run('DELETE FROM projects WHERE id = ?', id),

    apps: (projectId) => all('SELECT * FROM apps WHERE project_id = ? ORDER BY slug', projectId).map(toApp),
    app: (id) => {
      const row = one('SELECT * FROM apps WHERE id = ?', id);
      return row && toApp(row);
    },
    insertApp: (a) => run('INSERT INTO apps (id, project_id, slug, repo, compose_file, ci_workflows) VALUES (?, ?, ?, ?, ?, ?)', a.id, a.projectId, a.slug, a.repo, a.composeFile ?? null, JSON.stringify(a.ciWorkflows)),
    setCiWorkflows: (appId, workflows) => run('UPDATE apps SET ci_workflows = ? WHERE id = ?', JSON.stringify(workflows), appId),
    deleteApp: (id) => run('DELETE FROM apps WHERE id = ?', id),

    components: (appId) => all('SELECT * FROM components WHERE app_id = ? ORDER BY name', appId).map(toComponent),
    component: (id) => {
      const row = one('SELECT * FROM components WHERE id = ?', id);
      return row && toComponent(row);
    },
    insertComponent: (c) => upsert('components', ['id'], componentRow(c)),
    updateComponent: (c) => upsert('components', ['id'], componentRow(c)),

    config(componentId, environment) {
      const row = one('SELECT * FROM component_config WHERE component_id = ? AND environment = ?', componentId, environment);
      return row
        ? { domain: optional(row.domain), aliases: JSON.parse(String(row.aliases)) as string[], volumeName: optional(row.volume_name), replicas: Number(row.replicas), revision: Number(row.revision), tailnetOnly: row.tailnet_only === 1, node: optional(row.node), failover: row.failover === 1 }
        : { domain: undefined, aliases: [], volumeName: undefined, replicas: 1, revision: 0, tailnetOnly: false, node: undefined, failover: true };
    },
    saveConfig: (componentId, environment, c) => upsert('component_config', ['component_id', 'environment'], {
      component_id: componentId, environment, domain: c.domain ?? null, replicas: c.replicas, revision: c.revision, tailnet_only: Number(c.tailnetOnly),
      aliases: JSON.stringify(c.aliases), volume_name: c.volumeName ?? null, node: c.node ?? null, failover: Number(c.failover),
    }),
    domainOwner(domain) {
      const row = one('SELECT component_id, environment FROM component_config WHERE domain = ? OR EXISTS (SELECT 1 FROM json_each(aliases) WHERE value = ?)', domain, domain);
      return row && { componentId: String(row.component_id), environment: String(row.environment) };
    },

    envVars: own.list,
    putEnvVar: own.put,
    deleteEnvVar: own.remove,
    sharedVars: shared.list,
    putSharedVar: shared.put,
    deleteSharedVar: shared.remove,

    domains: () => all('SELECT * FROM domains ORDER BY name').map((r) => ({
      id: String(r.id), name: String(r.name), environments: JSON.parse(String(r.environments)), tls: r.tls as Domain['tls'],
      dns: r.dns_enc ? JSON.parse(box.open(r.dns_enc as Uint8Array, `domains:dns:${r.id}`)) : undefined,
      custom: r.custom_enc ? JSON.parse(box.open(r.custom_enc as Uint8Array, `domains:custom:${r.id}`)) : undefined,
    })),
    saveDomain: (d) => upsert('domains', ['id'], {
      id: d.id, name: d.name, environments: JSON.stringify(d.environments), tls: d.tls,
      custom_enc: d.custom ? box.seal(JSON.stringify(d.custom), `domains:custom:${d.id}`) : null,
      dns_enc: d.dns ? box.seal(JSON.stringify(d.dns), `domains:dns:${d.id}`) : null,
    }),
    deleteDomain: (id) => run('DELETE FROM domains WHERE id = ?', id),
    configuredHosts: () => all(`SELECT domain, environment FROM component_config WHERE domain IS NOT NULL
      UNION ALL SELECT j.value, c.environment FROM component_config c, json_each(c.aliases) j`)
      .map((r) => ({ host: String(r.domain), environment: String(r.environment) })),

    deployments: (appId, environment, limit) =>
      all('SELECT * FROM deployments WHERE app_id = ? AND environment = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', appId, environment, limit).map(toDeployment),
    deployment: (id) => {
      const row = one('SELECT * FROM deployments WHERE id = ?', id);
      return row && toDeployment(row);
    },
    insertDeployment: saveDeployment,
    saveDeployment,
    deploymentLog: (id) => String(one('SELECT log FROM deployments WHERE id = ?', id)?.log ?? ''),
    setDeploymentLog: (id, log) => run('UPDATE deployments SET log = ? WHERE id = ?', log, id),

    jobs: (filter) => (filter
      ? all('SELECT * FROM jobs WHERE component_id = ? AND environment = ? ORDER BY name', filter.componentId, filter.environment)
      : all('SELECT * FROM jobs')).map(toJob),
    job: (id) => {
      const row = one('SELECT * FROM jobs WHERE id = ?', id);
      return row && toJob(row);
    },
    saveJob: (j) => upsert('jobs', ['id'], {
      id: j.id, component_id: j.componentId, environment: j.environment, name: j.name, schedule: JSON.stringify(j.schedule),
      task_enc: box.seal(JSON.stringify(j.task), `jobs:task:${j.id}`), enabled: Number(j.enabled), next_run_at: j.nextRunAt,
    }),
    deleteJob: (id) => run('DELETE FROM jobs WHERE id = ?', id),
    jobRuns: (jobId, limit) => all('SELECT * FROM job_runs WHERE job_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?', jobId, limit).map(toRun),
    saveJobRun: (r) => upsert('job_runs', ['id'], {
      id: r.id, job_id: r.jobId, status: r.status, started_at: r.startedAt, finished_at: r.finishedAt ?? null, log: r.log,
      object_path: r.objectPath ?? null, bytes: r.bytes ?? null, expires_at: r.expiresAt ?? null, deleted_at: r.deletedAt ?? null,
    }),
    expiredRuns: (now) => all('SELECT * FROM job_runs WHERE expires_at <= ? AND deleted_at IS NULL AND object_path IS NOT NULL ORDER BY started_at', now).map(toRun),

    failInterrupted(at) {
      const message = JSON.stringify(msg('The panel restarted during the build.'));
      run("UPDATE deployments SET status = 'failed', finished_at = ?, message = ? WHERE status = 'building'", at, message);
      run("UPDATE job_runs SET status = 'failed', finished_at = ?, log = 'The panel restarted.' WHERE status = 'running'", at);
    },
  };
}
