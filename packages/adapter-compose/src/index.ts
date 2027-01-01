import { posix } from 'node:path';
import { parse } from 'yaml';
import { componentSchema, describeIssue, render } from '@deploy/contracts';
import { DomainError, SERVICES, type ComposeComponent, type Deps, type Requirement } from '@deploy/core';

/*
 * A subset of the Compose format, plus "x-darsena" for what Compose cannot say. Domains,
 * variables with secrets and volumes with data are decided in the panel.
 */
type Entry = Record<string, any>;

const invalid = (service: string, reason: string) => new DomainError('invalid_config', 'Compose service "{service}": {reason}', { service, reason });

/** "1m30s" → 90. */
function seconds(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') return value;
  const units: Record<string, number> = { h: 3600, m: 60, s: 1, ms: 0.001 };
  const parts = [...String(value).matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)];
  return parts.length ? Math.round(parts.reduce((sum, [, amount, unit]) => sum + Number(amount) * units[unit!]!, 0)) : undefined;
}

/** Compose writes "$$" for a literal "$". */
const literal = (value: string) => value.replaceAll('$$', '$');

const quote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `"${word.replace(/["\\]/g, '\\$&')}"`);
const commandLine = (command: unknown) => {
  if (Array.isArray(command)) return command.map((word) => quote(literal(String(word)))).join(' ');
  return command === undefined ? undefined : literal(String(command));
};

function healthcheck(value: Entry | undefined) {
  if (!value?.test || value.disable) return undefined;
  const test = value.test as string | string[];
  const command = (() => {
    if (typeof test === 'string') return literal(test);
    const [kind, ...rest] = test;
    if (kind === 'CMD-SHELL') return literal(rest.join(' '));
    return kind === 'CMD' ? commandLine(rest)! : undefined;
  })();
  return command ? { command, intervalSeconds: seconds(value.interval), startSeconds: seconds(value.start_period) } : undefined;
}

/** Only what is written as is: "${VAR}" is for whoever runs Compose; the panel has its own variables. */
function constants(value: unknown): Record<string, string> | undefined {
  if (!value) return undefined;
  const pairs: [string, unknown][] = Array.isArray(value)
    ? value.map((line) => {
      const at = String(line).indexOf('=');
      return at < 0 ? [String(line), null] : [String(line).slice(0, at), String(line).slice(at + 1)];
    })
    : Object.entries(value as Entry);
  const found = pairs.filter(([, v]) => v !== null && v !== undefined && !/(?<!\$)\$(?!\$)/.test(String(v).replaceAll('$$', '')));
  return found.length ? Object.fromEntries(found.map(([k, v]) => [k, literal(String(v))])) : undefined;
}

const containerPort = (entry: unknown) => {
  if (entry === undefined) return undefined;
  const target = typeof entry === 'object' ? (entry as Entry).target : String(entry).split('/')[0]!.split(':').at(-1);
  return Number(target) || undefined;
};

/** Folders of the computer, as used for development, are left out: nothing of the server is ever mounted. */
function volumesOf(service: string, volumes: unknown[] = []) {
  const mounts = volumes.map((volume) => {
    const [source, target] = typeof volume === 'string' ? volume.split(':') : [(volume as Entry).source, (volume as Entry).target];
    return { source: String(source), target: target as string | undefined };
  });
  const named = mounts.filter((m) => m.target && !/^[./~$]/.test(m.source));
  if (named.length > 1) throw invalid(service, 'a single volume is allowed');
  return { path: named[0]?.target, ignored: mounts.filter((m) => !named.includes(m)).map((m) => `${service}: ${m.source}`) };
}

const DATABASES: Record<string, Requirement['kind']> = { postgres: 'postgres', mysql: 'mysql', mariadb: 'mariadb', mongo: 'mongodb', redis: 'redis' };

/** An official database image is not run as part of the app: a service of the panel takes its place. */
function database(name: string, service: Entry) {
  if (service.build || !service.image) return undefined;
  const [image, tag = ''] = String(service.image).split(/:(?=[^/]*$)/);
  const kind = DATABASES[image!.replace(/^(docker\.io\/)?(library\/)?/, '')];
  return kind && { name, kind, tag, service: name.toLowerCase().replaceAll('_', '-') };
}
type Database = NonNullable<ReturnType<typeof database>>;

function variablesOf(value: unknown): [string, string][] {
  if (!value) return [];
  if (!Array.isArray(value)) return Object.entries(value as Entry).map(([k, v]) => [k, String(v ?? '')]);
  return value.map((line) => {
    const [key, ...rest] = String(line).split('=');
    return [key!, rest.join('=')];
  });
}

/** "@db:5432" or "//db/": the address of a service of the file. */
const pointsAt = (value: string, { name }: Database) => new RegExp(`(?:@|//)${name.replace(/\./g, '\\.')}(?=[:/?,}]|$)`).test(value);

/** Which variables of a service have to receive the connection to that database. */
function variablesFor(service: Entry, db: Database) {
  const variables = variablesOf(service.environment);
  const pointing = variables.filter(([, value]) => pointsAt(value, db)).map(([key]) => key);
  if (pointing.length) return pointing;
  const usual = SERVICES[db.kind].connection.variable;
  const written = variables.find(([key]) => key === usual)?.[1];
  // A literal address elsewhere: that one is not this database.
  if (written && !written.includes('$')) return [];
  const depends = Array.isArray(service.depends_on) ? service.depends_on : Object.keys(service.depends_on ?? {});
  return written !== undefined || depends.includes(db.name) ? [usual] : [];
}

/** What each built or run service needs of each database. */
function requirements(apps: [string, Entry][], databases: Database[]) {
  const needs = new Map<string, Requirement[]>(apps.map(([name]) => [name, []]));
  for (const db of databases) {
    const add = (name: string, variable: string) => needs.get(name)!.push({ service: db.service, kind: db.kind, tag: db.tag, variable });
    const users = apps.map(([name, service]) => ({ name, variables: variablesFor(service, db) })).filter((u) => u.variables.length);
    for (const { name, variables } of users) for (const variable of variables) add(name, variable);
    // Nothing says who uses it (e.g. an env file does): whatever is built does.
    if (!users.length) for (const [name, service] of apps) if (service.build) add(name, SERVICES[db.kind].connection.variable);
  }
  return needs;
}

/** "build.secrets" names them; the top-level "secrets" says which variable holds each one. */
function buildSecrets(build: Entry | undefined, declared: Entry = {}) {
  const found = ((build?.secrets ?? []) as (string | Entry)[]).map((entry) => {
    const { source, target } = typeof entry === 'string' ? { source: entry, target: undefined } : entry;
    return [String(target ?? source), String(declared[source]?.environment ?? source)];
  });
  return found.length ? Object.fromEntries(found) : undefined;
}

export const composeReader = (): Deps['compose'] => (text, repo, path) => {
  let document: Entry;
  try {
    document = parse(text, { merge: true, maxAliasCount: 200 }) ?? {};
  } catch (error) {
    throw new DomainError('invalid_config', '{path} is not valid YAML: {reason}', { path, reason: (error as Error).message.split('\n')[0]! });
  }
  const folder = posix.dirname(path);
  const inRepo = (relative: string) => posix.join(folder, relative);
  const services = Object.entries((document.services ?? {}) as Record<string, Entry>)
    // Services behind a profile are for other uses, such as local development.
    .filter(([, service]) => !service.profiles?.length && !service['x-darsena']?.ignore);
  if (!services.length) throw new DomainError('invalid_config', '{path} has no services to deploy.', { path });

  const databases = services.flatMap(([name, service]) => database(name, service) ?? []);
  const apps = services.filter(([name, service]) => !database(name, service));
  if (!apps.length) throw new DomainError('invalid_config', '{path} has no services to deploy.', { path });
  const needs = requirements(apps, databases);

  return apps.map(([name, service]): ComposeComponent => {
    const extra: Entry = service['x-darsena'] ?? {};
    const build: Entry | undefined = typeof service.build === 'string' ? { context: service.build } : service.build;
    if (!build && !service.image) throw invalid(name, 'it needs "build" or "image"');
    const context = build ? inRepo(build.context ?? '.') : '.';
    const [image, tag] = String(service.image ?? '').split(/:(?=[^/]*$)/);
    const source = build
      ? {
        source: 'build',
        image: image || `ghcr.io/${repo.toLowerCase()}-${(build.target ?? name).toLowerCase()}`,
        // Relative to the context, as Compose does.
        dockerfile: build.dockerfile ?? 'Dockerfile',
        context,
        target: build.target,
        buildArgs: constants(build.args),
        buildSecrets: buildSecrets(build, document.secrets),
        versionFile: extra.version_file && inRepo(extra.version_file),
      }
      : { source: 'fixed', image, fixedTag: tag ?? 'latest' };
    const mounts = ((service.configs ?? []) as (string | Entry)[]).map((entry) => {
      const config = typeof entry === 'string' ? { source: entry } : entry;
      const file = document.configs?.[config.source]?.file;
      if (!file) throw invalid(name, `the config "${config.source}" needs a "file" of the repository`);
      return { path: config.target ?? `/${config.source}`, source: inRepo(file) };
    });

    const volumes = volumesOf(name, service.volumes);
    // The address of a database comes from its connection, not from the file.
    const environment = variablesOf(service.environment).filter(([, value]) => !databases.some((db) => pointsAt(value, db)));
    const component = componentSchema.safeParse({
      ...source,
      name,
      internalPort: extra.port ?? containerPort(service.expose?.[0] ?? service.ports?.[0]),
      command: commandLine(service.command),
      healthcheck: healthcheck(service.healthcheck),
      stopGraceSeconds: seconds(service.stop_grace_period),
      updateOrder: service.deploy?.update_config?.order,
      volumePath: volumes.path,
      requires: needs.get(name)!.length ? needs.get(name) : undefined,
      sharedNetwork: extra.shared_network,
      defaults: constants(Object.fromEntries(environment.filter(([key, value]) => value !== '' || !needs.get(name)!.some((r) => r.variable === key)))),
      hostname: service.hostname,
      releaseCommand: commandLine(extra.release_command),
    });
    if (!component.success) throw invalid(name, render(describeIssue(component.error.issues[0]!)));
    const replicas = Number(service.deploy?.replicas ?? 1);
    if (!Number.isInteger(replicas) || replicas < 0 || replicas > 20) throw invalid(name, 'replicas go from 0 to 20');
    return { component: component.data, replicas, files: mounts, ignored: volumes.ignored };
  });
};
