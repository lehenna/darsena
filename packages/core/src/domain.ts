import { msg, render, type Message, type Param } from './message.ts';

export const ROLES = ['viewer', 'deployer', 'admin', 'super_admin'] as const;
export type Role = (typeof ROLES)[number];
export const atLeast = (role: Role, minimum: Role) => ROLES.indexOf(role) >= ROLES.indexOf(minimum);

export interface User {
  id: string;
  githubId: number;
  login: string;
  name?: string;
  avatarUrl?: string;
  role: Role;
  active: boolean;
  createdAt: string;
}

export interface GitHubAppSecrets {
  clientSecret: string;
  privateKey: string;
  webhookSecret?: string;
  registryToken?: string;
}
export interface GitHubAppPublic {
  org: string;
  appId: number;
  clientId: string;
  registryUser?: string;
}
export type GitHubApp = GitHubAppPublic & GitHubAppSecrets;
/** A named GHCR credential: which images it reaches is decided by the token itself. */
export interface RegistryToken { id: string; name: string; user: string; token: string; isDefault: boolean }

export interface GitHubIdentity {
  id: number;
  login: string;
  name?: string;
  avatarUrl?: string;
}

/** An environment's identifier; environments are created in the panel. */
export type Environment = string;
export interface EnvironmentDef {
  id: string;
  slug: string;
  name: string;
  /** Requires typing "project/app" before deploying, restarting or deleting. */
  requiresConfirm: boolean;
  /** Minimum role to deploy, restart or run jobs. */
  deployRole: 'deployer' | 'admin';
  /** Only a commit with every GitHub check passing is deployed. */
  requireChecks: boolean;
}

/** read: look; deploy: also deploy and run; full: whatever its owner can do. */
export type ApiScope = 'read' | 'deploy' | 'full';
export interface ApiToken { id: string; userId: string; name: string; scope: ApiScope; createdAt: string; expiresAt?: string; lastUsedAt?: string }

/** How the panel administers a Blobgate: its address and a management token. */
export interface BlobgateAccess { url: string; token: string }

export interface Project { id: string; slug: string; name: string }
export interface App {
  id: string;
  projectId: string;
  slug: string;
  repo: string;
  /** Compose file of the repository that defines the components; each deploy reads it again. */
  composeFile?: string;
  /** Workflow files that make up its CI. Empty: everything a push or pull request runs. */
  ciWorkflows: string[];
}
export interface Workflow { name: string; path: string }
/** release: image published by each release. build: built by the panel. fixed: fixed tag (databases). */
export type Source = 'release' | 'build' | 'fixed';
export type UpdateOrder = 'start-first' | 'stop-first';
export interface Requirement {
  service: string;
  kind: 'postgres' | 'mysql' | 'mariadb' | 'mongodb' | 'redis';
  /** Image tag written in the compose file, to pick the version when creating the service. */
  tag: string;
  /** Variable the component reads the connection from. */
  variable: string;
}
export interface Component {
  id: string;
  appId: string;
  name: string;
  image: string;
  internalPort?: number;
  source: Source;
  tagTemplate: string;
  fixedTag?: string;
  dockerfile: string;
  context: string;
  updateOrder: UpdateOrder;
  /** Persistent path inside the container; the panel never deletes that volume. */
  volumePath?: string;
  /** Replaces the image's command, e.g. "bun run dist/main.js". */
  command?: string;
  healthcheck?: Healthcheck;
  /** Seconds it gets to shut down. */
  stopGraceSeconds?: number;
  /** Joins proxy_net even without a domain, e.g. to talk to Blobgate. */
  sharedNetwork?: boolean;
  /** Configuration files mounted as Docker configs. */
  files?: ConfigFile[];
  /** Stage of the Dockerfile to build. */
  target?: string;
  /** Build arguments written in the repository; build variables override them. */
  buildArgs?: Record<string, string>;
  /** Variables written in the repository; the panel's variables override them. */
  defaults?: Record<string, string>;
  /** Host name inside the container; accepts Swarm templates such as {{.Task.Slot}}. */
  hostname?: string;
  /** Runs once, with the new image, before the component is updated. */
  releaseCommand?: string;
  /** A JSON file with a "version": a built image only changes when that version does. */
  versionFile?: string;
  /** Build secrets the compose file names differently from the variable that holds them. */
  buildSecrets?: Record<string, string>;
  /** Databases its compose file declares: each one is met by connecting a service of the panel. */
  requires?: Requirement[];
}
export interface Healthcheck { command: string; intervalSeconds: number; startSeconds: number }
export interface ConfigFile { path: string; content: string }
export interface ComponentConfig {
  domain?: string;
  /** Other names that serve the same, e.g. www. */
  aliases: string[];
  /** Existing Docker volume, reused with its data. */
  volumeName?: string;
  replicas: number;
  revision: number;
  tailnetOnly: boolean;
  /** Chosen server; when unset, Swarm decides. */
  node?: string;
  /** If that server goes down, start on another. Does not apply to those with data. */
  failover: boolean;
}
export interface ClusterNode {
  id: string;
  hostname: string;
  address: string;
  manager: boolean;
  ready: boolean;
  availability: 'active' | 'pause' | 'drain';
  cpus: number;
  memoryBytes: number;
  /** Where the panel runs. */
  local: boolean;
}
/** build: passed as --build-arg when building; it never reaches the container. */
export interface EnvVar { key: string; value: string; secret: boolean; build: boolean; updatedAt: string }
export interface Repo { fullName: string; private: boolean }

/**
 * "http": Let's Encrypt over HTTP (public domain). "custom": certificate and key uploaded by the user.
 * "dns": Let's Encrypt proving control of the zone, which also works for private domains.
 */
export type TlsMode = 'http' | 'custom' | 'dns';
/** Access to one domain's zone, and what happened the last time its certificate was asked for. */
export interface DnsAccess { token: string; triedAt?: string; error?: string }
export interface CertificatePair { certificate: string; privateKey: string }
export interface CertificateInfo { names: string[]; expiresAt: string }
export interface Domain { id: string; name: string; environments: Environment[]; tls: TlsMode; custom?: CertificatePair & CertificateInfo; dns?: DnsAccess }

/** A wildcard covers one level: *.a.com matches x.a.com, not y.x.a.com. */
export const covers = (names: string[], host: string) =>
  names.some((name) => name === host || (name.startsWith('*.') && host.slice(host.indexOf('.') + 1) === name.slice(2)));
export interface Release { tag: string; name: string; publishedAt: string; prerelease: boolean }
export interface RegistryAuth { username: string; password: string }

/** What the panel asks of the orchestrator, without Docker or Traefik details. */
export interface ServiceSpec {
  name: string;
  componentId: string;
  component: string;
  image: string;
  replicas: number;
  env: Record<string, string>;
  network: { name: string; alias: string; shortAlias?: string };
  port?: number;
  domain?: string;
  aliases?: string[];
  command?: string[];
  hostname?: string;
  releaseCommand?: string;
  healthcheck?: Healthcheck;
  stopGraceSeconds?: number;
  sharedNetwork?: boolean;
  files?: (ConfigFile & { name: string })[];
  certificate?: { mode: TlsMode; base: string };
  tailnetOnly: boolean;
  updateOrder: UpdateOrder;
  volume?: { name: string; path: string; external?: boolean };
  node?: string;
  failover?: boolean;
  /** Networks of shared services, besides the project's. */
  networks?: { name: string; alias?: string }[];
  labels: Record<string, string>;
}
export interface ServiceStatus {
  exists: boolean;
  desired: number;
  running: number;
  /** Running replicas that already belong to the deployment asked about. */
  current: number;
  failures: number;
  updateState?: string;
}
export interface LocalImage { id: string; repository: string; refs: string[] }

export type DeploymentStatus = 'building' | 'running' | 'succeeded' | 'failed' | 'rolled_back';
export interface Deployment {
  id: string;
  appId: string;
  environment: Environment;
  releaseTag: string;
  services: ServiceSpec[];
  envRevisions: Record<string, number>;
  status: DeploymentStatus;
  message?: Message;
  rollbackOf?: string;
  createdBy: string;
  createdAt: string;
  finishedAt?: string;
}

export type Unit = 'minutes' | 'hours' | 'days';
export interface Duration { amount: number; unit: Unit }
export const milliseconds = ({ amount, unit }: Duration) => amount * { minutes: 60_000, hours: 3_600_000, days: 86_400_000 }[unit];

export type Schedule = ({ kind: 'every' } & Duration) | { kind: 'daily'; time: string };
export type Retention = { kind: 'forever' } | ({ kind: 'for' } & Duration) | { kind: 'until'; date: string };
/** Destination in Blobgate. The token only needs to work for that app. */
export interface S3Target { url: string; app: string; token: string; prefix: string }
export type BackupPreset = 'postgres' | 'mysql' | 'mariadb' | 'mongodb' | 'redis' | 'custom';
export type JobTask =
  | { type: 'backup'; preset: BackupPreset; command?: string; restoreCommand?: string; s3: S3Target; retention: Retention; beforeDeploy?: boolean }
  | { type: 'command'; command: string }
  | { type: 'http'; method: 'GET' | 'POST'; url: string };
export interface Job {
  id: string;
  componentId: string;
  environment: Environment;
  name: string;
  schedule: Schedule;
  task: JobTask;
  enabled: boolean;
  nextRunAt: string;
}
export interface JobRun {
  id: string;
  jobId: string;
  status: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt?: string;
  log: string;
  objectPath?: string;
  bytes?: number;
  expiresAt?: string;
  deletedAt?: string;
}

export type ErrorCode =
  | 'invalid_token' | 'already_initialized' | 'not_initialized' | 'invalid_app'
  | 'not_allowed' | 'claim_required' | 'forbidden' | 'not_found' | 'conflict' | 'value_required' | 'github_error'
  | 'confirmation_required' | 'image_missing' | 'docker_error' | 'domain_not_allowed' | 'invalid_config' | 'blobgate_error';

export class DomainError extends Error {
  code: ErrorCode;
  /** The message with its values apart, so that interfaces can translate it. */
  detail: Message;
  constructor(code: ErrorCode, text: string, params?: Record<string, Param>) {
    const detail = params ? msg(text, params) : msg(text);
    super(render(detail));
    this.code = code;
    this.detail = detail;
  }
}

/** Encrypted copy of the panel itself (database and master key). */
export interface PanelBackup {
  s3: S3Target;
  passphrase: string;
  /** UTC time, HH:MM. */
  time: string;
  nextRunAt: string;
  copies: string[];
  last?: { at: string; ok: boolean; log: string };
}
export interface AuditEntry { at: string; login?: string; action: string; target: string }

/** Splits a command line honoring quotes. It does not interpret variables or pipes. */
export function splitCommand(line: string): string[] {
  return [...line.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'|([^\s"']+)/g)]
    .map((m) => m[1]?.replace(/\\(["\\])/g, '$1') ?? m[2] ?? m[3]!);
}

/** "This component uses that service". Without its own account it uses the service's main one. */
export interface Link {
  id: string;
  componentId: string;
  environment: Environment;
  serviceAppId: string;
  variable: string;
  account?: { user: string; password: string; database: string };
}
