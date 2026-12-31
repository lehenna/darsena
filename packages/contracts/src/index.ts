import { z } from 'zod';

// La CSP prohíbe eval; sin esto zod lo sondea y el navegador registra una infracción.
z.config({ jitless: true });

export const roleSchema = z.enum(['viewer', 'deployer', 'admin', 'super_admin']);
const text = z.string().trim().min(1, 'Obligatorio').max(200);
const optionalText = z.string().trim().max(500).optional().transform((value) => value || undefined);

export const setupSchema = z.object({
  token: text,
  org: text,
  appId: z.coerce.number().int().positive('App ID no válido'),
  clientId: text,
  clientSecret: text,
  privateKey: z.string().trim().min(1, 'Obligatorio').max(10_000),
  webhookSecret: optionalText,
  registryUser: optionalText,
  registryToken: optionalText,
});
export const registrySchema = z.object({ user: text, token: text });

export const claimSchema = z.object({ token: text });
const appIds = z.array(z.string().max(64)).max(500);
export const addMemberSchema = z.object({
  login: z.string().trim().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, 'Usuario de GitHub no válido'),
  role: roleSchema,
  apps: appIds.default([]),
});
export const updateMemberSchema = z.object({ role: roleSchema.optional(), active: z.boolean().optional(), apps: appIds.optional() });

const slug = z.string().trim().regex(/^[a-z0-9](?:[a-z0-9-]{0,18}[a-z0-9])?$/, 'Usa minúsculas, números y guiones (máx. 20)');
export const environmentSlugSchema = slug;
export const environmentSchema = z.object({
  slug,
  name: z.string().trim().min(1, 'Obligatorio').max(40),
  requiresConfirm: z.boolean(),
  deployRole: z.enum(['deployer', 'admin']),
  requireChecks: z.boolean().default(false),
});
export const projectSchema = z.object({ slug, name: z.string().trim().min(1, 'Obligatorio').max(60) });

/** Rutas dentro del repositorio: relativas y sin salirse de él. */
const repoPath = z.string().trim().max(200).regex(/^(?![-/])(?!.*\.\.)[\w./-]+$/, 'Ruta relativa no válida');
export const componentSchema = z.object({
  name: slug,
  image: z.string().trim().max(200).regex(/^[a-z0-9._-]+(?::\d+)?(?:\/[a-z0-9._-]+)*$/, 'Imagen sin etiqueta, p. ej. ghcr.io/org/app'),
  internalPort: z.coerce.number().int().min(1).max(65535).optional(),
  source: z.enum(['release', 'build', 'fixed']).default('release'),
  tagTemplate: z.string().trim().max(80).regex(/^[\w.-]*\{(?:tag|commit)\}[\w.-]*$/, 'Debe incluir {tag} o {commit}').default('{tag}'),
  fixedTag: z.string().trim().max(128).regex(/^\w[\w.-]*$/, 'Etiqueta no válida').optional(),
  dockerfile: repoPath.default('Dockerfile'),
  context: repoPath.default('.'),
  updateOrder: z.enum(['start-first', 'stop-first']).default('start-first'),
  volumePath: z.string().trim().max(200).regex(/^\/(?!.*\.\.)[\w./-]+$/, 'Ruta absoluta no válida').optional(),
  command: z.string().trim().max(1000).optional().transform((v) => v || undefined),
  healthcheck: z.object({
    command: z.string().trim().min(1, 'Obligatorio').max(1000),
    intervalSeconds: z.coerce.number().int().min(1).max(3600).default(10),
    startSeconds: z.coerce.number().int().min(0).max(3600).default(20),
  }).optional(),
  stopGraceSeconds: z.coerce.number().int().min(0).max(900).optional(),
  sharedNetwork: z.boolean().default(false),
  files: z.array(z.object({
    path: z.string().trim().max(200).regex(/^\/(?!.*\.\.)[\w./-]+$/, 'Ruta absoluta no válida'),
    content: z.string().min(1, 'Obligatorio').max(32_768),
  })).max(5).default([]),
});
export const appSchema = z.object({
  slug,
  repo: z.string().trim().max(140).regex(/^[\w.-]+\/[\w.-]+$/, 'Formato organización/repositorio'),
  components: z.array(componentSchema).min(1).max(20),
});
const hostname = z.string().trim().toLowerCase().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, 'Dominio no válido');
export const configSchema = z.object({
  domain: hostname.optional(),
  aliases: z.array(hostname).max(10).default([]),
  volumeName: z.string().trim().max(120).regex(/^[A-Za-z0-9][\w.-]*$/, 'Nombre de volumen no válido').optional(),
  replicas: z.coerce.number().int().min(0).max(20),
  tailnetOnly: z.boolean().default(false),
  node: z.string().trim().max(253).regex(/^[A-Za-z0-9][\w.-]*$/, 'Servidor no válido').optional(),
  failover: z.boolean().default(true),
});
export const availabilitySchema = z.object({ availability: z.enum(['active', 'drain']) });
export const domainSchema = z.object({
  name: hostname,
  environments: z.array(slug).min(1, 'Elige al menos un entorno').transform((list) => [...new Set(list)]),
  tls: z.enum(['http', 'custom']),
  certificate: z.string().trim().max(20_000).optional(),
  privateKey: z.string().trim().max(10_000).optional(),
});
export const deploySchema = z.object({
  releaseTag: z.string().trim().max(128).regex(/^\w[\w./+-]*$/, 'Etiqueta no válida').optional(),
  confirm: z.string().max(100).optional(),
});
export const confirmSchema = z.object({ confirm: z.string().max(100).optional() });
export const restartSchema = confirmSchema.extend({ componentId: z.string().min(1).max(64) });
const envKey = z.string().trim().max(128).regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Nombre de variable no válido');
export const envPatchSchema = z.object({
  revision: z.number().int().min(0),
  set: z.array(z.object({ key: envKey, value: z.string().max(32_768).optional(), secret: z.boolean(), build: z.boolean().default(false) })).max(300).default([]),
  remove: z.array(envKey).max(300).default([]),
});

const duration = { amount: z.coerce.number().int().min(1).max(100_000), unit: z.enum(['minutes', 'hours', 'days']) };
const command = z.string().trim().min(1, 'Obligatorio').max(2000);
const webUrl = z.string().trim().max(500).regex(/^https?:\/\/[^\s]+$/, 'URL no válida');
export const jobSchema = z.object({
  name: z.string().trim().min(1, 'Obligatorio').max(60),
  enabled: z.boolean().default(true),
  schedule: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('every'), ...duration }),
    z.object({ kind: z.literal('daily'), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora HH:MM') }),
  ]),
  task: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('backup'),
      preset: z.enum(['postgres', 'mysql', 'mariadb', 'mongodb', 'redis', 'custom']),
      command: command.optional(),
      restoreCommand: command.optional(),
      s3: z.object({
        url: webUrl,
        app: z.string().trim().min(1, 'Obligatorio').max(100).regex(/^[\w.-]+$/, 'Nombre de app no válido'),
        token: z.string().trim().max(500).optional(),
        prefix: z.string().trim().max(200).regex(/^(?!.*\.\.)[\w./-]*$/, 'Carpeta no válida').default(''),
      }),
      retention: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('forever') }),
        z.object({ kind: z.literal('for'), ...duration }),
        z.object({ kind: z.literal('until'), date: z.iso.date('Fecha no válida') }),
      ]),
    }),
    z.object({ type: z.literal('command'), command }),
    z.object({ type: z.literal('http'), method: z.enum(['GET', 'POST']), url: webUrl }),
  ]),
});

export const panelBackupSchema = z.object({
  url: webUrl,
  app: z.string().trim().min(1, 'Obligatorio').max(100).regex(/^[\w.-]+$/, 'Nombre de app no válido'),
  prefix: z.string().trim().max(200).regex(/^(?!.*\.\.)[\w./-]*$/, 'Carpeta no válida').default(''),
  token: z.string().trim().max(500).optional(),
  passphrase: z.string().min(12, 'Al menos 12 caracteres').max(200).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora HH:MM'),
});

export type Role = z.infer<typeof roleSchema>;
export type Environment = string;
export interface EnvironmentDef { id: string; slug: string; name: string; requiresConfirm: boolean; deployRole: 'deployer' | 'admin'; requireChecks: boolean }
export interface PanelBackupView {
  configured: boolean; url?: string; app?: string; prefix?: string; time?: string; nextRunAt?: string;
  last?: { at: string; ok: boolean; log: string };
}
export const apiTokenSchema = z.object({
  name: z.string().trim().min(1, 'Obligatorio').max(100),
  scope: z.enum(['read', 'deploy', 'full']),
  days: z.coerce.number().int().min(0).max(3650),
});
export type ApiScope = z.infer<typeof apiTokenSchema>['scope'];
export interface ApiToken { id: string; name: string; scope: ApiScope; createdAt: string; expiresAt?: string; lastUsedAt?: string }

export interface AuditEntry { at: string; login?: string; action: string; target: string }
export interface Domain { id: string; name: string; environments: string[]; tls: 'http' | 'custom'; certificate?: { names: string[]; expiresAt: string } }
export interface Project { id: string; slug: string; name: string }
export interface AppSummary { id: string; slug: string; repo: string }
export interface AppRef { id: string; name: string }
export interface ProjectDetail extends Project { apps: AppSummary[] }
export type ComponentInput = z.input<typeof componentSchema>;
export interface ComponentDetail {
  id: string; name: string; image: string; internalPort?: number; source: 'release' | 'build' | 'fixed'; tagTemplate: string;
  fixedTag?: string; dockerfile: string; context: string; updateOrder: 'start-first' | 'stop-first'; volumePath?: string;
  command?: string; healthcheck?: { command: string; intervalSeconds: number; startSeconds: number }; stopGraceSeconds?: number;
  sharedNetwork?: boolean; files?: { path: string; content: string }[];
  environments: Record<string, { domain?: string; aliases: string[]; volumeName?: string; replicas: number; revision: number; tailnetOnly: boolean; node?: string; failover: boolean }>;
}
export interface AppDetail extends AppSummary { project: Project; components: ComponentDetail[] }
export interface EnvVariable { key: string; secret: boolean; build: boolean; value?: string; updatedAt: string }
export interface EnvList { revision: number; variables: EnvVariable[] }
export interface Repo { fullName: string; private: boolean }

export interface Release { tag: string; name: string; publishedAt: string; prerelease: boolean }
export type DeploymentStatus = 'building' | 'running' | 'succeeded' | 'failed' | 'rolled_back';
export interface DeploymentSummary {
  id: string; releaseTag: string; status: DeploymentStatus; message?: string; rollbackOf?: string;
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
export interface RegistrySettings { user?: string; hasToken: boolean }
export interface SetupStatus { initialized: boolean; hasOwner: boolean; callbackUrl: string }
export interface ApiError { error: { code: string; message: string } }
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
  volumeName: z.string().trim().max(120).regex(/^[A-Za-z0-9][\w.-]*$/, 'Nombre de volumen no válido').optional(),
  user: z.string().trim().max(32).regex(/^[a-z_][a-z0-9_]*$/, 'Usuario: minúsculas, números y _').optional(),
  database: z.string().trim().max(63).regex(/^[A-Za-z_]\w*$/, 'Nombre de base no válido').optional(),
  password: optionalField(200),
  masterKey: optionalField(200),
  publicUrl: optionalField(200),
});
export const connectSchema = z.object({
  componentId: z.string().max(64),
  serviceAppId: z.string().max(64),
  account: z.enum(['own', 'admin']).default('own'),
  environment: slug,
  variable: z.string().trim().max(64).regex(/^[A-Z_][A-Z0-9_]*$/, 'Nombre de variable no válido').optional(),
  bucketId: z.coerce.number().int().positive().optional(),
});
export const resourceKindSchema = z.enum(['volumes', 'networks', 'images']);
export type ResourceKind = z.infer<typeof resourceKindSchema>;
export const resourceNameSchema = z.object({ name: z.string().trim().min(1, 'Obligatorio').max(63) });
export interface Resource { id: string; name: string; users: string[]; keptBy?: string }
export type Resources = Record<ResourceKind, Resource[]>;
export const blobgateAccessSchema = z.object({
  url: z.string().trim().max(300).regex(/^https?:\/\/[^\s?#]+$/, 'Escribe la dirección del panel de Blobgate, con http:// o https://'),
  token: z.string().trim().regex(/^bga_[\w-]{20,200}$/, 'Es un token de gestión: empieza por bga_'),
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
export interface RepoHints { dockerfile: boolean; port?: number; databases: string[] }
