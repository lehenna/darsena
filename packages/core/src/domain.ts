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

export interface GitHubIdentity {
  id: number;
  login: string;
  name?: string;
  avatarUrl?: string;
}

/** Identificador de un entorno; los entornos se crean en el panel. */
export type Environment = string;
export interface EnvironmentDef {
  id: string;
  slug: string;
  name: string;
  /** Exige escribir "proyecto/app" antes de desplegar, reiniciar o borrar. */
  requiresConfirm: boolean;
  /** Rol mínimo para desplegar, reiniciar o ejecutar tareas. */
  deployRole: 'deployer' | 'admin';
  /** Solo se despliega un commit con todas sus comprobaciones de GitHub en verde. */
  requireChecks: boolean;
}

/** read: ver; deploy: además, desplegar y ejecutar; full: lo que pueda su dueño. */
export type ApiScope = 'read' | 'deploy' | 'full';
export interface ApiToken { id: string; userId: string; name: string; scope: ApiScope; createdAt: string; expiresAt?: string; lastUsedAt?: string }

/** Cómo administra el panel un Blobgate: su dirección y un token de gestión. */
export interface BlobgateAccess { url: string; token: string }

export interface Project { id: string; slug: string; name: string }
export interface App { id: string; projectId: string; slug: string; repo: string }
/** release: imagen publicada por cada release. build: la construye el panel. fixed: etiqueta fija (bases de datos). */
export type Source = 'release' | 'build' | 'fixed';
export type UpdateOrder = 'start-first' | 'stop-first';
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
  /** Ruta persistente dentro del contenedor; el panel nunca borra ese volumen. */
  volumePath?: string;
  /** Sustituye el comando de la imagen, p. ej. "bun run dist/main.js". */
  command?: string;
  healthcheck?: Healthcheck;
  /** Segundos de margen para apagarse. */
  stopGraceSeconds?: number;
  /** Entra en proxy_net aunque no tenga dominio, p. ej. para hablar con Blobgate. */
  sharedNetwork?: boolean;
  /** Archivos de configuración montados como Docker config. */
  files?: ConfigFile[];
}
export interface Healthcheck { command: string; intervalSeconds: number; startSeconds: number }
export interface ConfigFile { path: string; content: string }
export interface ComponentConfig {
  domain?: string;
  /** Otros nombres que sirven lo mismo, p. ej. www. */
  aliases: string[];
  /** Volumen de Docker que ya existe y que se reutiliza con sus datos. */
  volumeName?: string;
  replicas: number;
  revision: number;
  tailnetOnly: boolean;
  /** Servidor elegido; sin elegir, Swarm decide. */
  node?: string;
  /** Si ese servidor cae, arrancar en otro. No aplica a los que tienen datos. */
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
  /** Donde corre el panel. */
  local: boolean;
}
/** build: se pasa como --build-arg al construir y no llega al contenedor. */
export interface EnvVar { key: string; value: string; secret: boolean; build: boolean; updatedAt: string }
export interface Repo { fullName: string; private: boolean }

/** "http": Let's Encrypt por HTTP (dominio público). "custom": certificado y clave que sube el usuario. */
export type TlsMode = 'http' | 'custom';
export interface CertificatePair { certificate: string; privateKey: string }
export interface CertificateInfo { names: string[]; expiresAt: string }
export interface Domain { id: string; name: string; environments: Environment[]; tls: TlsMode; custom?: CertificatePair & CertificateInfo }

/** Un comodín cubre un solo nivel: *.a.com vale para x.a.com, no para y.x.a.com. */
export const covers = (names: string[], host: string) =>
  names.some((name) => name === host || (name.startsWith('*.') && host.slice(host.indexOf('.') + 1) === name.slice(2)));
export interface Release { tag: string; name: string; publishedAt: string; prerelease: boolean }
export interface RegistryAuth { username: string; password: string }

/** Lo que el panel pide al orquestador, sin detalles de Docker ni de Traefik. */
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
  /** Redes de servicios compartidos, además de la del proyecto. */
  networks?: { name: string; alias?: string }[];
  labels: Record<string, string>;
}
export interface ServiceStatus {
  exists: boolean;
  desired: number;
  running: number;
  /** Réplicas en marcha que ya son del despliegue consultado. */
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
  message?: string;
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
/** Destino en Blobgate. El token solo tiene que valer para esa app. */
export interface S3Target { url: string; app: string; token: string; prefix: string }
export type BackupPreset = 'postgres' | 'mysql' | 'mariadb' | 'mongodb' | 'redis' | 'custom';
export type JobTask =
  | { type: 'backup'; preset: BackupPreset; command?: string; restoreCommand?: string; s3: S3Target; retention: Retention }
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
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

/** Copia cifrada del propio panel (base de datos y clave maestra). */
export interface PanelBackup {
  s3: S3Target;
  passphrase: string;
  /** Hora UTC, HH:MM. */
  time: string;
  nextRunAt: string;
  copies: string[];
  last?: { at: string; ok: boolean; log: string };
}
export interface AuditEntry { at: string; login?: string; action: string; target: string }

/** Parte una línea de comando respetando comillas. No interpreta variables ni tuberías. */
export function splitCommand(line: string): string[] {
  return [...line.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'|([^\s"']+)/g)]
    .map((m) => m[1]?.replace(/\\(["\\])/g, '$1') ?? m[2] ?? m[3]!);
}

/** "Este componente usa aquel servicio". Sin cuenta propia usa la principal del servicio. */
export interface Link {
  id: string;
  componentId: string;
  environment: Environment;
  serviceAppId: string;
  variable: string;
  account?: { user: string; password: string; database: string };
}
