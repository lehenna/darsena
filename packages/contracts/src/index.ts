import { msg, type Message } from '@deploy/core/message';
import { z } from 'zod';

export { msg, render, type Message, type Param } from '@deploy/core/message';

// The CSP forbids eval; without this zod probes for it and the browser logs a violation.
z.config({ jitless: true });

/** Texts of our own validation rules; interfaces translate them by their English text. */
export const ISSUES = {
  required: 'Required',
  appId: 'Invalid App ID',
  login: 'Invalid GitHub user',
  slug: 'Use lowercase letters, numbers and hyphens (max. 20)',
  repoPath: 'Invalid relative path',
  image: 'Image without a tag, e.g. ghcr.io/org/app',
  tagTemplate: 'Must include {tag} or {commit}',
  tag: 'Invalid tag',
  absolutePath: 'Invalid absolute path',
  repo: 'Use the organization/repository format',
  workflow: 'Choose workflow files from .github/workflows',
  domain: 'Invalid domain',
  volumeName: 'Invalid volume name',
  server: 'Invalid server',
  environments: 'Choose at least one environment',
  variable: 'Invalid variable name',
  url: 'Invalid URL',
  time: 'Time as HH:MM',
  appName: 'Invalid app name',
  folder: 'Invalid folder',
  date: 'Invalid date',
  stage: 'Invalid stage name',
  hostname: 'Invalid host name',
  passphrase: 'At least 12 characters',
  user: 'User: lowercase letters, numbers and _',
  database: 'Invalid database name',
  blobgateUrl: 'Enter the address of the Blobgate panel, with http:// or https://',
  blobgateToken: 'It is a management token: it starts with bga_',
} as const;

/** Why a value was rejected, as "field: reason" with the reason ready to translate. */
export function describeIssue(issue: z.core.$ZodIssue): Message {
  return msg('{field}: {reason}', { field: issue.path.join('.'), reason: reasonOf(issue) });
}

function reasonOf(issue: z.core.$ZodIssue): Message {
  if ((Object.values(ISSUES) as string[]).includes(issue.message)) return msg(issue.message, {});
  if (issue.code === 'too_small') {
    const min = String(issue.minimum);
    if (issue.origin === 'string') return msg('At least {min} characters', { min });
    return issue.origin === 'array' ? msg('At least {min} items', { min }) : msg('The minimum is {min}', { min });
  }
  if (issue.code === 'too_big') {
    const max = String(issue.maximum);
    if (issue.origin === 'string') return msg('At most {max} characters', { max });
    return issue.origin === 'array' ? msg('At most {max} items', { max }) : msg('The maximum is {max}', { max });
  }
  return msg('Invalid value', {});
}

export const roleSchema = z.enum(['viewer', 'deployer', 'admin', 'super_admin']);
const text = z.string().trim().min(1, ISSUES.required).max(200);
const optionalText = z.string().trim().max(500).optional().transform((value) => value || undefined);

export const githubAppSchema = z.object({
  org: text,
  appId: z.coerce.number().int().positive(ISSUES.appId),
  clientId: text,
  clientSecret: text,
  privateKey: z.string().trim().min(1, ISSUES.required).max(10_000),
  webhookSecret: optionalText,
});
export const setupSchema = githubAppSchema.extend({
  token: text,
  registryUser: optionalText,
  registryToken: optionalText,
});
export const registrySchema = z.object({
  name: z.string().trim().min(1, ISSUES.required).max(60), user: text, token: optionalText, isDefault: z.boolean().default(false),
});
export const registryAssignSchema = z.object({ registryId: z.string().max(64).optional() });

export const claimSchema = z.object({ token: text });
const appIds = z.array(z.string().max(64)).max(500);
export const addMemberSchema = z.object({
  login: z.string().trim().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, ISSUES.login),
  role: roleSchema,
  apps: appIds.default([]),
});
export const updateMemberSchema = z.object({ role: roleSchema.optional(), active: z.boolean().optional(), apps: appIds.optional() });

const slug = z.string().trim().regex(/^[a-z0-9](?:[a-z0-9-]{0,18}[a-z0-9])?$/, ISSUES.slug);
export const environmentSlugSchema = slug;
export const environmentSchema = z.object({
  slug,
  name: z.string().trim().min(1, ISSUES.required).max(40),
  requiresConfirm: z.boolean(),
  deployRole: z.enum(['deployer', 'admin']),
  requireChecks: z.boolean().default(false),
});
export const projectSchema = z.object({ slug, name: z.string().trim().min(1, ISSUES.required).max(60) });

/** Paths inside the repository: relative and never leaving it. */
const repoPath = z.string().trim().max(200).regex(/^(?![-/])(?!.*\.\.)[\w./-]+$/, ISSUES.repoPath);
export const componentSchema = z.object({
  name: slug,
  image: z.string().trim().max(200).regex(/^[a-z0-9._-]+(?::\d+)?(?:\/[a-z0-9._-]+)*$/, ISSUES.image),
  internalPort: z.coerce.number().int().min(1).max(65535).optional(),
  source: z.enum(['release', 'build', 'fixed']).default('release'),
  tagTemplate: z.string().trim().max(80).regex(/^[\w.-]*\{(?:tag|commit)\}[\w.-]*$/, ISSUES.tagTemplate).default('{tag}'),
  fixedTag: z.string().trim().max(128).regex(/^\w[\w.-]*$/, ISSUES.tag).optional(),
  dockerfile: repoPath.default('Dockerfile'),
  context: repoPath.default('.'),
  updateOrder: z.enum(['start-first', 'stop-first']).default('start-first'),
  volumePath: z.string().trim().max(200).regex(/^\/(?!.*\.\.)[\w./-]+$/, ISSUES.absolutePath).optional(),
  command: z.string().trim().max(1000).optional().transform((v) => v || undefined),
  healthcheck: z.object({
    command: z.string().trim().min(1, ISSUES.required).max(1000),
    intervalSeconds: z.coerce.number().int().min(1).max(3600).default(10),
    startSeconds: z.coerce.number().int().min(0).max(3600).default(20),
  }).optional(),
  stopGraceSeconds: z.coerce.number().int().min(0).max(900).optional(),
  sharedNetwork: z.boolean().default(false),
  files: z.array(z.object({
    path: z.string().trim().max(200).regex(/^\/(?!.*\.\.)[\w./-]+$/, ISSUES.absolutePath),
    content: z.string().min(1, ISSUES.required).max(32_768),
  })).max(5).default([]),
  target: z.string().trim().max(60).regex(/^\w[\w.-]*$/, ISSUES.stage).optional(),
  buildArgs: z.record(z.string().regex(/^[A-Za-z_]\w*$/, ISSUES.variable), z.string().max(4000)).optional(),
  defaults: z.record(z.string().regex(/^[A-Za-z_]\w*$/, ISSUES.variable), z.string().max(4000)).optional(),
  hostname: z.string().trim().max(63).regex(/^(?:[A-Za-z0-9-]|\{\{\.(?:Task\.Slot|Service\.Name|Node\.Hostname)\}\})+$/, ISSUES.hostname).optional().or(z.literal('').transform(() => undefined)),
  releaseCommand: z.string().trim().max(1000).optional().transform((v) => v || undefined),
  versionFile: repoPath.optional(),
  buildSecrets: z.record(z.string().regex(/^[A-Za-z_][\w.-]*$/, ISSUES.variable), z.string().regex(/^[A-Za-z_]\w*$/, ISSUES.variable)).optional(),
  requires: z.array(z.object({
    service: slug, kind: z.enum(['postgres', 'mysql', 'mariadb', 'mongodb', 'redis']), tag: z.string().max(100),
    variable: z.string().regex(/^[A-Za-z_]\w*$/, ISSUES.variable),
  })).max(8).optional(),
});
export const requirementSchema = z.object({ account: z.enum(['own', 'admin']).default('own'), confirm: z.string().optional() });
export const composeAppSchema = z.object({
  slug,
  repo: z.string().trim().max(140).regex(/^[\w.-]+\/[\w.-]+$/, ISSUES.repo),
  composeFile: repoPath,
});
export const appSchema = z.object({
  slug,
  repo: z.string().trim().max(140).regex(/^[\w.-]+\/[\w.-]+$/, ISSUES.repo),
  components: z.array(componentSchema).min(1).max(20),
});
/** Empty: automatic CI. */
export const ciSchema = z.object({
  workflows: z.array(z.string().max(200).regex(/^\.github\/workflows\/[^/@]+\.ya?ml$/, ISSUES.workflow)).max(20)
    .transform((list) => [...new Set(list)]),
});
const hostname = z.string().trim().toLowerCase().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, ISSUES.domain);
export const configSchema = z.object({
  domain: hostname.optional(),
  aliases: z.array(hostname).max(10).default([]),
  volumeName: z.string().trim().max(120).regex(/^[A-Za-z0-9][\w.-]*$/, ISSUES.volumeName).optional(),
  replicas: z.coerce.number().int().min(0).max(20),
  tailnetOnly: z.boolean().default(false),
  node: z.string().trim().max(253).regex(/^[A-Za-z0-9][\w.-]*$/, ISSUES.server).optional(),
  failover: z.boolean().default(true),
});
export const availabilitySchema = z.object({ availability: z.enum(['active', 'drain']) });
export const domainSchema = z.object({
  name: hostname,
  environments: z.array(slug).min(1, ISSUES.environments).transform((list) => [...new Set(list)]),
  tls: z.enum(['http', 'custom', 'dns']),
  dnsToken: z.string().trim().max(200).optional().transform((v) => v || undefined),
  certificate: z.string().trim().max(20_000).optional(),
  privateKey: z.string().trim().max(10_000).optional(),
});
export const deploySchema = z.object({
  releaseTag: z.string().trim().max(128).regex(/^\w[\w./+-]*$/, ISSUES.tag).optional(),
  confirm: z.string().max(100).optional(),
});
export const confirmSchema = z.object({ confirm: z.string().max(100).optional() });
export const restartSchema = confirmSchema.extend({ componentId: z.string().min(1).max(64) });
const envKey = z.string().trim().max(128).regex(/^[A-Za-z_][A-Za-z0-9_]*$/, ISSUES.variable);
export const envPatchSchema = z.object({
  revision: z.number().int().min(0),
  set: z.array(z.object({ key: envKey, value: z.string().max(32_768).optional(), secret: z.boolean(), build: z.boolean().default(false) })).max(300).default([]),
  remove: z.array(envKey).max(300).default([]),
});

const duration = { amount: z.coerce.number().int().min(1).max(100_000), unit: z.enum(['minutes', 'hours', 'days']) };
const command = z.string().trim().min(1, ISSUES.required).max(2000);
const webUrl = z.string().trim().max(500).regex(/^https?:\/\/[^\s]+$/, ISSUES.url);
export const jobSchema = z.object({
  name: z.string().trim().min(1, ISSUES.required).max(60),
  enabled: z.boolean().default(true),
  schedule: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('every'), ...duration }),
    z.object({ kind: z.literal('daily'), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, ISSUES.time) }),
  ]),
  task: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('backup'),
      beforeDeploy: z.boolean().default(false),
      preset: z.enum(['postgres', 'mysql', 'mariadb', 'mongodb', 'redis', 'custom']),
      command: command.optional(),
      restoreCommand: command.optional(),
      s3: z.object({
        url: webUrl,
        app: z.string().trim().min(1, ISSUES.required).max(100).regex(/^[\w.-]+$/, ISSUES.appName),
        token: z.string().trim().max(500).optional(),
        prefix: z.string().trim().max(200).regex(/^(?!.*\.\.)[\w./-]*$/, ISSUES.folder).default(''),
      }),
      retention: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('forever') }),
        z.object({ kind: z.literal('for'), ...duration }),
        z.object({ kind: z.literal('until'), date: z.iso.date(ISSUES.date) }),
      ]),
    }),
    z.object({ type: z.literal('command'), command }),
    z.object({ type: z.literal('http'), method: z.enum(['GET', 'POST']), url: webUrl }),
  ]),
});

export const panelBackupSchema = z.object({
  url: webUrl,
  app: z.string().trim().min(1, ISSUES.required).max(100).regex(/^[\w.-]+$/, ISSUES.appName),
  prefix: z.string().trim().max(200).regex(/^(?!.*\.\.)[\w./-]*$/, ISSUES.folder).default(''),
  token: z.string().trim().max(500).optional(),
  passphrase: z.string().min(12, ISSUES.passphrase).max(200).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, ISSUES.time),
});

export type Role = z.infer<typeof roleSchema>;
export type Environment = string;
export interface EnvironmentDef { id: string; slug: string; name: string; requiresConfirm: boolean; deployRole: 'deployer' | 'admin'; requireChecks: boolean }
export interface PanelBackupView {
  configured: boolean; url?: string; app?: string; prefix?: string; time?: string; nextRunAt?: string;
  last?: { at: string; ok: boolean; log: string };
}
export const apiTokenSchema = z.object({
  name: z.string().trim().min(1, ISSUES.required).max(100),
  scope: z.enum(['read', 'deploy', 'full']),
  days: z.coerce.number().int().min(0).max(3650),
});
export type ApiScope = z.infer<typeof apiTokenSchema>['scope'];
export interface ApiToken { id: string; name: string; scope: ApiScope; createdAt: string; expiresAt?: string; lastUsedAt?: string }

export interface AuditEntry { at: string; login?: string; action: string; target: string }
export interface Domain { id: string; name: string; environments: string[]; tls: 'http' | 'custom' | 'dns'; certificate?: { names: string[]; expiresAt: string }; certificateError?: string }
export interface Project { id: string; slug: string; name: string }
export interface AppSummary { id: string; slug: string; repo: string; composeFile?: string; ciWorkflows: string[] }
export interface Workflow { name: string; path: string }
export interface AppRef { id: string; name: string }
export interface ProjectDetail extends Project { apps: AppSummary[] }
export type ComponentInput = z.input<typeof componentSchema>;
export interface ComponentDetail {
  id: string; name: string; image: string; internalPort?: number; source: 'release' | 'build' | 'fixed'; tagTemplate: string;
  fixedTag?: string; dockerfile: string; context: string; updateOrder: 'start-first' | 'stop-first'; volumePath?: string;
  command?: string; healthcheck?: { command: string; intervalSeconds: number; startSeconds: number }; stopGraceSeconds?: number;
  sharedNetwork?: boolean; files?: { path: string; content: string }[];
  target?: string; buildArgs?: Record<string, string>; defaults?: Record<string, string>; hostname?: string; releaseCommand?: string; versionFile?: string; buildSecrets?: Record<string, string>;
  environments: Record<string, { domain?: string; aliases: string[]; volumeName?: string; replicas: number; revision: number; tailnetOnly: boolean; node?: string; failover: boolean }>;
}
export interface AppDetail extends AppSummary { project: Project; components: ComponentDetail[] }
export interface EnvVariable { key: string; secret: boolean; build: boolean; value?: string; updatedAt: string }
export interface EnvList { revision: number; variables: EnvVariable[] }
export interface Repo { fullName: string; private: boolean }

export interface Release { tag: string; name: string; publishedAt: string; prerelease: boolean }
export type DeploymentStatus = 'building' | 'running' | 'succeeded' | 'failed' | 'rolled_back';
export interface DeploymentSummary {
  id: string; releaseTag: string; status: DeploymentStatus; message?: Message; rollbackOf?: string;
  createdBy: string; createdAt: string; finishedAt?: string; images: string[];
}
export interface EnvironmentState {
  liveRelease?: string;
  components: { componentId: string; running: number; desired: number; pending: boolean }[];
  deployments: DeploymentSummary[];
}

export type Schedule = Extract<z.output<typeof jobSchema>, unknown>['schedule'];
export type JobInput = z.input<typeof jobSchema>;
export type JobTaskView = z.output<typeof jobSchema>['task'];
export interface JobRun {
  id: string; status: 'running' | 'succeeded' | 'failed'; startedAt: string; finishedAt?: string; log: string;
  objectPath?: string; bytes?: number; expiresAt?: string; deletedAt?: string;
}
export interface Job { id: string; name: string; enabled: boolean; nextRunAt: string; schedule: Schedule; task: JobTaskView; runs: JobRun[] }

export interface Member { id: string; login: string; name?: string; avatarUrl?: string; role: Role; active: boolean; createdAt: string; apps?: string[] }
export interface RegistryInfo { id: string; name: string; user: string; isDefault: boolean }
export type RegistryEntry = RegistryInfo & { usedBy: string[] };
export interface RegistryChoice { assigned?: string; inherited?: RegistryInfo; options: RegistryInfo[] }
export interface GitHubAppSettings { org: string; appId: number; clientId: string }
export interface SetupStatus { initialized: boolean; hasOwner: boolean; callbackUrl: string; denied?: Message }
export interface ApiError { error: { code: string; message: string; detail?: Message } }
export interface ClusterNode {
  id: string; hostname: string; address: string; manager: boolean; ready: boolean;
  availability: 'active' | 'pause' | 'drain'; cpus: number; memoryBytes: number; local: boolean;
}
const optionalField = (max: number) => z.string().max(max).optional().transform((v) => v || undefined);
export const serviceSchema = z.object({
  kind: z.enum(['postgres', 'mysql', 'mariadb', 'mongodb', 'redis', 'blobgate']),
  slug,
  version: z.string().max(40),
  environment: slug,
  node: optionalField(253),
  volumeName: z.string().trim().max(120).regex(/^[A-Za-z0-9][\w.-]*$/, ISSUES.volumeName).optional(),
  user: z.string().trim().max(32).regex(/^[a-z_][a-z0-9_]*$/, ISSUES.user).optional(),
  database: z.string().trim().max(63).regex(/^[A-Za-z_]\w*$/, ISSUES.database).optional(),
  password: optionalField(200),
  masterKey: optionalField(200),
  publicUrl: optionalField(200),
});
export const connectSchema = z.object({
  componentId: z.string().max(64),
  serviceAppId: z.string().max(64),
  account: z.enum(['own', 'admin']).default('own'),
  environment: slug,
  variable: z.string().trim().max(64).regex(/^[A-Z_][A-Z0-9_]*$/, ISSUES.variable).optional(),
  bucketId: z.coerce.number().int().positive().optional(),
});
export const resourceKindSchema = z.enum(['volumes', 'networks', 'images']);
export type ResourceKind = z.infer<typeof resourceKindSchema>;
export const resourceNameSchema = z.object({ name: z.string().trim().min(1, ISSUES.required).max(63) });
export interface Resource { id: string; name: string; users: string[]; inUse?: boolean; keptBy?: Message }
export type Resources = Record<ResourceKind, Resource[]>;
export const blobgateAccessSchema = z.object({
  url: z.string().trim().max(300).regex(/^https?:\/\/[^\s?#]+$/, ISSUES.blobgateUrl),
  token: z.string().trim().regex(/^bga_[\w-]{20,200}$/, ISSUES.blobgateToken),
});
export interface BlobgateSummary {
  configured: boolean; url?: string;
  buckets: { id: number; name: string }[];
  spaces: { slug: string; name: string; active: boolean }[];
}
export type AppState = 'ok' | 'degraded' | 'down' | 'progress' | 'failed' | 'stopped' | 'none';
export interface AppCard {
  id: string; slug: string; kind?: string; repo: string; status: AppState; running: number; desired: number;
  backup?: 'ok' | 'failed' | 'waiting' | 'missing'; pending: boolean; release?: string; created: boolean;
  domains: string[]; node?: string; uses: { appId: string; name: string; kind: string }[]; usedBy: string[];
}
export interface ProjectCard { id: string; slug: string; name: string; apps: AppCard[] }
export interface Connection {
  id: string; variable: string; own: boolean; componentId: string; component: string; appId: string; app: string;
  serviceAppId: string; service: string; kind: string;
}
export interface Connections {
  uses: Connection[]; usedBy: Connection[];
  available: { appId: string; name: string; kind: string; label: string; variable: string; ownAccount: boolean }[];
}
export interface RepoHints { dockerfile: boolean; port?: number; databases: string[]; composeFile?: string }
export interface ImportResult { ok: boolean; log: string }
export interface RequirementStatus {
  service: string; kind: string; label: string; version: string; components: string[]; projectId: string;
  status: 'ready' | 'available' | 'missing';
  /** Version of the existing service when its major differs from the repository's. */
  otherVersion?: string;
}
