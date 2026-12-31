import type {
  ApiToken, BlobgateAccess,
  App, Component, ComponentConfig, Deployment, Domain, Environment, EnvironmentDef, EnvVar, GitHubApp, GitHubIdentity, Job,
  JobRun, AuditEntry, Link, ClusterNode, CertificateInfo, PanelBackup, LocalImage, Project, RegistryAuth, Release, Repo, ServiceSpec, ServiceStatus, User,
} from './domain.ts';

export interface CatalogStore {
  environments(): EnvironmentDef[];
  saveEnvironment(environment: EnvironmentDef): void;
  deleteEnvironment(id: string): void;

  grants(userId: string): string[];
  setGrants(userId: string, appIds: string[]): void;

  projects(): Project[];
  project(id: string): Project | undefined;
  insertProject(project: Project): void;
  deleteProject(id: string): void;

  apps(projectId: string): App[];
  app(id: string): App | undefined;
  insertApp(app: App): void;
  deleteApp(id: string): void;

  components(appId: string): Component[];
  component(id: string): Component | undefined;
  insertComponent(component: Component): void;
  updateComponent(component: Component): void;

  config(componentId: string, environment: Environment): ComponentConfig;
  saveConfig(componentId: string, environment: Environment, config: ComponentConfig): void;
  domainOwner(domain: string): { componentId: string; environment: Environment } | undefined;

  envVars(componentId: string, environment: Environment): EnvVar[];
  putEnvVar(componentId: string, environment: Environment, variable: EnvVar): void;
  deleteEnvVar(componentId: string, environment: Environment, key: string): void;

  domains(): Domain[];
  saveDomain(domain: Domain): void;
  deleteDomain(id: string): void;
  configuredHosts(): { host: string; environment: Environment }[];

  deployments(appId: string, environment: Environment, limit: number): Deployment[];
  deployment(id: string): Deployment | undefined;
  insertDeployment(deployment: Deployment): void;
  saveDeployment(deployment: Deployment): void;
  deploymentLog(id: string): string;
  setDeploymentLog(id: string, log: string): void;

  jobs(filter?: { componentId: string; environment: Environment }): Job[];
  job(id: string): Job | undefined;
  saveJob(job: Job): void;
  deleteJob(id: string): void;
  jobRuns(jobId: string, limit: number): JobRun[];
  saveJobRun(run: JobRun): void;
  expiredRuns(now: string): JobRun[];

  links(): Link[];
  saveLink(link: Link): void;
  deleteLink(id: string): void;

  /** Lo que quedó a medias si el panel se reinició. */
  failInterrupted(at: string): void;
}

export interface Orchestrator {
  ensureNetwork(name: string): Promise<void>;
  apply(spec: ServiceSpec, auth?: RegistryAuth): Promise<void>;
  /** Si el volumen existe y qué servicios con réplicas lo montan. */
  volume(name: string, node?: string): Promise<{ exists: boolean; users: string[] }>;
  nodes(): Promise<ClusterNode[]>;
  setAvailability(id: string, availability: 'active' | 'drain'): Promise<void>;
  removeNode(id: string): Promise<void>;
  joinToken(): Promise<{ token: string; address: string }>;
  /** Fija el servicio a ese servidor, o lo deja libre. No hace nada si ya está así. */
  place(name: string, node?: string): Promise<void>;
  /** Borra en los demás servidores las imágenes sin uso de esos repositorios. */
  sweep(repositories: string[]): Promise<void>;
  status(name: string, deploymentId: string): Promise<ServiceStatus>;
  restart(name: string): Promise<void>;
  /** Las últimas "lines" líneas, o las escritas desde "since" (ISO). */
  logs(name: string, range: { lines?: number; since?: string }): Promise<string>;
  /** Detiene los servicios que creó el panel con esa etiqueta. Los volúmenes se conservan. */
  removeServices(label: { app: string } | { environment: string }): Promise<void>;
  images(): Promise<LocalImage[]>;
  /** Referencias de imagen que usa cualquier servicio o contenedor en marcha. */
  usedImages(): Promise<string[]>;
  removeImage(id: string): Promise<boolean>;
  pruneContainers(finishedBefore: Date): Promise<number>;
}

export interface Registry {
  /** Digest de `imagen:etiqueta`, o undefined si no está publicada. */
  digest(image: string, tag: string, auth?: RegistryAuth): Promise<string | undefined>;
}

export interface BuildRequest {
  image: string;
  tag: string;
  repo: string;
  ref: string;
  gitToken: string;
  dockerfile: string;
  context: string;
  args: Record<string, string>;
  auth: RegistryAuth;
  onLog: (text: string) => void;
}
export interface Builder {
  /** Construye y publica sin dejar imagen ni caché en el servidor. */
  build(request: BuildRequest): Promise<void>;
}

export interface TaskRequest {
  image: string;
  env: Record<string, string>;
  network: string;
  command: string;
  auth?: RegistryAuth;
}
export interface TaskResult { ok: boolean; log: string }
/** Contenedores de un solo uso; no queda nada al terminar. */
export interface Runner {
  command(request: TaskRequest): Promise<TaskResult>;
  backup(request: TaskRequest & { upload: { url: string; token: string } }): Promise<TaskResult & { bytes?: number }>;
  restore(request: TaskRequest & { download: { url: string; token: string } }): Promise<TaskResult>;
  upload(url: string, token: string, data: Uint8Array): Promise<TaskResult>;
  http(request: { method: string; url: string }): Promise<TaskResult>;
  removeObject(url: string, token: string): Promise<TaskResult>;
}

export interface Store extends CatalogStore {
  /** Todo lo que haga `work` se confirma junto o no se confirma. */
  transaction<T>(work: () => T): T;
  isInitialized(): boolean;
  saveInstallation(app: GitHubApp): void;
  githubApp(): GitHubApp | undefined;
  saveRegistry(user: string, token: string): void;
  reset(): void;

  bootstrapHash(): string | undefined;
  setBootstrapHash(hash: string | undefined): void;

  countUsers(): number;
  users(): User[];
  userById(id: string): User | undefined;
  userByGithubId(githubId: number): User | undefined;
  insertUser(user: User, addedBy?: string): void;
  updateUser(user: User): void;
  deleteUser(id: string): void;

  insertSession(tokenHash: string, userId: string, expiresAt: string): void;
  sessionUser(tokenHash: string, now: string): User | undefined;
  deleteSession(tokenHash: string): void;
  deleteUserSessions(userId: string): void;

  insertApiToken(token: ApiToken, tokenHash: string): void;
  apiTokens(userId: string): ApiToken[];
  apiTokenByHash(tokenHash: string): ApiToken | undefined;
  touchApiToken(id: string, at: string): void;
  deleteApiToken(id: string): void;

  audit(at: string, userId: string | undefined, action: string, target: string): void;
  auditLog(limit: number): AuditEntry[];

  /** Valores sueltos que se guardan cifrados; con undefined se borran. */
  secretSetting(key: string): string | undefined;
  saveSecretSetting(key: string, value: string | undefined): void;

  panelBackup(): PanelBackup | undefined;
  savePanelBackup(backup: PanelBackup): void;
}

export interface Tokens {
  random(): string;
  id(): string;
  hash(token: string): string;
  equals(a: string, b: string): boolean;
}

export interface GitHubGateway {
  /** Comprueba App ID y clave privada contra GitHub. */
  describeApp(appId: number, privateKey: string): Promise<{ owner: string; clientId: string }>;
  authorizeUrl(input: { clientId: string; redirectUri: string; state: string; challenge: string }): string;
  identify(input: { clientId: string; clientSecret: string; code: string; verifier: string; redirectUri: string }): Promise<GitHubIdentity>;
  userByLogin(login: string): Promise<GitHubIdentity | undefined>;
  /** Repositorios de todas las cuentas donde está instalada la App. */
  repos(appId: number, privateKey: string): Promise<Repo[]>;
  releases(appId: number, privateKey: string, repo: string): Promise<Release[]>;
  /** Texto de un archivo de la rama principal, o nada si no está. */
  file(appId: number, privateKey: string, repo: string, path: string): Promise<string | undefined>;
  commitOf(appId: number, privateKey: string, repo: string, ref: string): Promise<string>;
  /** Token temporal para leer el repositorio. */
  cloneToken(appId: number, privateKey: string, repo: string): Promise<string>;
  /** Estado de las comprobaciones (CI) de un commit. */
  checks(appId: number, privateKey: string, repo: string, sha: string): Promise<{ ok: boolean; detail: string }>;
}

export interface Certificates {
  /** Lanza invalid_config si no son PEM válidos, no casan o el certificado caducó. */
  inspect(certificate: string, privateKey: string, now: Date): CertificateInfo;
  /** Deja en disco, para el proxy, exactamente estos certificados. */
  publish(certificates: { name: string; certificate: string; privateKey: string }[]): void;
}

export interface BlobgateGateway {
  /** Lanza blobgate_error si no responde o rechaza la petición. "path" empieza tras /api. */
  call<T = unknown>(access: BlobgateAccess, method: string, path: string, body?: object): Promise<T>;
}

/** Volúmenes y redes de Docker, con quién los usa. */
export interface Resources {
  volumes(): Promise<{ name: string; users: string[] }[]>;
  createVolume(name: string): Promise<void>;
  /** false si Docker no lo permite porque está en uso. */
  removeVolume(name: string): Promise<boolean>;
  networks(): Promise<{ id: string; name: string; users: string[] }[]>;
  createNetwork(name: string): Promise<void>;
  removeNetwork(id: string): Promise<boolean>;
}

export interface Deps {
  resources: Resources;
  blobgate: BlobgateGateway;
  certificates: Certificates;
  store: Store;
  tokens: Tokens;
  github: GitHubGateway;
  registry: Registry;
  docker: Orchestrator;
  builder: Builder;
  runner: Runner;
  /** Base de datos y clave maestra, cifradas con la frase. */
  panelSnapshot: (passphrase: string) => Uint8Array;
  now: () => Date;
}
