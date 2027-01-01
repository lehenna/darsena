import { canSee } from './access.ts';
import { deploy, environmentState } from './deploy.ts';
import { DomainError, type DeploymentStatus, type Environment, type User } from './domain.ts';
import { describeLinks } from './links.ts';
import { msg, type Message } from './message.ts';
import { getProject, listProjects } from './catalog.ts';
import type { Deps } from './ports.ts';
import { serviceKind } from './services.ts';
import { requireEnvironment, requireRole } from './access.ts';

/** "ok" running · "degraded" replicas missing · "down" none · "progress" deploying · "failed" the last one failed. */
export type AppState = 'ok' | 'degraded' | 'down' | 'progress' | 'failed' | 'stopped' | 'none';

type BackupState = 'ok' | 'failed' | 'waiting' | 'missing';

function appState(latest: DeploymentStatus | undefined, running: number, desired: number): AppState {
  if (!latest) return 'none';
  if (latest === 'building' || latest === 'running') return 'progress';
  if (latest !== 'succeeded') return 'failed';
  if (desired === 0) return 'stopped';
  if (running >= desired) return 'ok';
  return running ? 'degraded' : 'down';
}

/** How the backup of some data stands, from its jobs and the last run of each. */
function backupState(jobs: number, last: { status: string }[]): BackupState {
  if (!jobs) return 'missing';
  if (last.some((run) => run.status === 'failed')) return 'failed';
  return last.some((run) => run.status === 'succeeded') ? 'ok' : 'waiting';
}

export async function overview(deps: Deps, actor: User, environment: Environment) {
  requireEnvironment(deps, environment);
  const links = describeLinks(deps, actor, environment);
  return Promise.all(listProjects(deps, actor).map(async (project) => ({
    id: project.id,
    slug: project.slug,
    name: project.name,
    apps: await Promise.all(getProject(deps, actor, project.id).apps.filter((a) => canSee(deps, actor, a.id)).map(async (app) => {
      const state = await environmentState(deps, actor, app.id, environment);
      const [latest] = state.deployments;
      const running = state.components.reduce((n, c) => n + c.running, 0);
      const desired = state.components.reduce((n, c) => n + c.desired, 0);
      const status = appState(latest?.status, running, desired);

      const components = deps.store.components(app.id);
      const configs = components.map((c) => deps.store.config(c.id, environment));
      const kind = serviceKind(app);
      // Backups only matter for what stores data.
      let backup: BackupState | undefined;
      if (components.some((c) => c.volumePath)) {
        const jobs = components.flatMap((c) => deps.store.jobs({ componentId: c.id, environment })).filter((j) => j.task.type === 'backup' && j.enabled);
        backup = backupState(jobs.length, jobs.flatMap((j) => deps.store.jobRuns(j.id, 1)));
      }
      return {
        id: app.id, slug: app.slug, kind, repo: app.repo, status, running, desired, backup,
        pending: state.components.some((c) => c.pending),
        release: state.liveRelease,
        created: !kind || deps.store.envVars(components[0]!.id, environment).length > 0,
        domains: configs.flatMap((c) => (c.domain ? [c.domain] : [])),
        node: configs.find((c) => c.node)?.node,
        uses: links.filter((l) => l.appId === app.id).map((l) => ({ appId: l.serviceAppId, name: l.service, kind: l.kind })),
        usedBy: [...new Set(links.filter((l) => l.serviceAppId === app.id).map((l) => l.app))],
      };
    })),
  })));
}

/** Deploys at once everything with pending changes in a project; services first. */
export async function deployPending(deps: Deps, actor: User, projectId: string, environment: Environment) {
  requireRole(actor, requireEnvironment(deps, environment).deployRole);
  if (requireEnvironment(deps, environment).requiresConfirm) {
    throw new DomainError('invalid_config', 'In a protected environment apps are deployed one by one, confirming each.');
  }
  const deployed: string[] = [];
  const skipped: { app: string; reason: Message }[] = [];
  const apps = getProject(deps, actor, projectId).apps.sort((a, b) => Number(!serviceKind(a)) - Number(!serviceKind(b)));
  for (const app of apps) {
    const components = deps.store.components(app.id);
    const state = await environmentState(deps, actor, app.id, environment);
    const fixed = components.every((c) => c.source === 'fixed');
    const fresh = !state.deployments.length;
    if (serviceKind(app) && !deps.store.envVars(components[0]!.id, environment).length) continue;
    if (!state.components.some((c) => c.pending) && !(fresh && fixed) && !(state.deployments.length && !state.liveRelease)) continue;
    if (!fixed && !state.liveRelease) {
      skipped.push({ app: app.slug, reason: msg('Choose a release and deploy it from the app the first time.') });
      continue;
    }
    try {
      await deploy(deps, actor, app.id, environment, fixed ? {} : { releaseTag: state.liveRelease! });
      deployed.push(app.slug);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      skipped.push({ app: app.slug, reason: error.detail });
    }
  }
  return { deployed, skipped };
}

/** The compose file a repository uses to describe its app to the panel. */
const COMPOSE_FILE = 'darsena.compose.yml';
const GENERIC = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'];

const DATABASES: [RegExp, string][] = [[/postgres/, 'postgres'], [/redis|valkey/, 'redis'], [/mongo/, 'mongodb'], [/mariadb/, 'mariadb'], [/mysql/, 'mysql']];

/** Looks at the repository to suggest port and databases instead of asking everything. */
export async function inspectRepo(deps: Deps, actor: User, repo: string) {
  requireRole(actor, 'admin');
  const { appId, privateKey } = deps.store.githubApp()!;
  const read = (path: string) => deps.github.file(appId, privateKey, repo, path);
  const [own, dockerfile, ...composes] = await Promise.all([COMPOSE_FILE, 'Dockerfile', ...GENERIC].map(read));
  // A generic compose file that builds something describes the app too.
  const generic = GENERIC.find((_, i) => /^\s+build:/m.test(composes[i] ?? ''));
  const images = composes.flatMap((text) => [...(text ?? '').matchAll(/^\s*image:\s*["']?([^\s"'#]+)/gm)].map((m) => m[1]!));
  const port = dockerfile?.match(/^\s*EXPOSE\s+(\d+)/m)?.[1];
  return {
    composeFile: own === undefined ? generic : COMPOSE_FILE,
    dockerfile: dockerfile !== undefined,
    port: port ? Number(port) : undefined,
    databases: [...new Set(images.flatMap((image) => DATABASES.filter(([pattern]) => pattern.test(image)).map(([, kind]) => kind)))],
  };
}
